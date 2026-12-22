// Tryb rozliczenia przez Useme: czyste funkcje bez DOM i sieci.
// W przeglądarce zwykły <script> (globalThis.USEME), w testach node ładowany przez vm.
// Decyzje zapisane tutaj to zasady obsługi w aplikacji, nie deklaracje Useme.
// Reguły platformy do weryfikacji: https://help.useme.com/regulamin-serwisu-useme
(function (root) {
  "use strict";
  const RATE = 23; // robocza stawka VAT dla krajowej usługi; kwoty porównujesz z Useme przed zatwierdzeniem
  const RULES_URL = "https://help.useme.com/regulamin-serwisu-useme";

  // Kwoty w groszach. Wyliczana strona zaokrąglana do pełnego grosza (od połowy w górę), VAT = brutto - netto.
  // Podstawa jest zawsze jawna: bez niej nic nie liczymy, a zapisanej kwoty nigdy nie przeliczamy na inną podstawę.
  function vat(amount, basis, rate = RATE) {
    if (!Number.isInteger(amount) || amount <= 0) return null;
    if (basis === "netto") { const gross = Math.round(amount * (100 + rate) / 100); return { net: amount, vat: gross - amount, gross, basis, rate }; }
    if (basis === "brutto") { const net = Math.round(amount * 100 / (100 + rate)); return { net, vat: amount - net, gross: amount, basis, rate }; }
    return null;
  }

  function money(c) {
    const neg = c < 0; c = Math.abs(c);
    const zl = Math.floor(c / 100), gr = c % 100;
    return (neg ? "-" : "") + zl.toLocaleString("pl-PL") + (gr ? "," + String(gr).padStart(2, "0") : "") + " zł";
  }
  const M = label => "⟦" + label + "⟧"; // brakująca wartość: w podglądzie „[uzupełnij: …]”
  const str = x => String(x == null ? "" : x).trim();
  const digits = s => str(s).replace(/\D/g, "");
  function nipOk(s) {
    const d = digits(s); if (d.length !== 10) return false;
    const w = [6, 5, 7, 2, 3, 4, 5, 6, 7]; let sum = 0; for (let i = 0; i < 9; i++) sum += w[i] * +d[i];
    return sum % 11 === +d[9];
  }
  const mailOk = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str(s));

  // Odwołania do własnej umowy. Znany zwrot zamieniamy, reszty nie usuwamy po cichu: idzie do sprawdzenia.
  const KNOWN = [
    [/zgodnie z listą komponentów w Załączniku nr 1/gi, "zgodnie z poniższą listą uzgodnionych komponentów"],
    [/\s*\(Załącznik nr 1\)/gi, ""],
  ];
  const SUSPECT = /§|Załącznik|\bumow[aąeyi]\w*/i;
  function cleanRefs(text) {
    let t = String(text || "");
    for (const [re, to] of KNOWN) t = t.replace(re, to);
    return { text: t, suspect: SUSPECT.test(t) };
  }

  // Sprzeczności między zaznaczonym zakresem a komponentami. Każda wymaga rozstrzygnięcia przed finalizacją.
  function collisions(scope, comp) {
    const on = (list, id) => list.some(x => x.id === id && x.on);
    const out = [];
    if (on(scope, "s3") && !on(comp, "K3")) out.push("W zakresie jest tabela rozmiarów i rekomendacja kroju, ale komponent K3 nie jest zaznaczony.");
    if (!on(scope, "s3") && on(comp, "K3")) out.push("Komponent K3 (tabela rozmiarów) jest zaznaczony, ale pozycja zakresu o rozmiarówce jest odznaczona.");
    if (on(scope, "s4") && !on(comp, "K4") && !on(comp, "K13")) out.push("W zakresie jest sekcja opinii, ale nie zaznaczono komponentu K4 ani K13.");
    if (!on(scope, "s4") && (on(comp, "K4") || on(comp, "K13"))) out.push("Komponent opinii (K4 albo K13) jest zaznaczony, ale pozycja zakresu o opiniach jest odznaczona.");
    if (on(scope, "s2") && !comp.some(x => x.on)) out.push("Zakres obejmuje uzgodnione komponenty, ale żaden komponent nie jest zaznaczony.");
    return out;
  }

  // Notatka w sekcji „Zasady Useme” jest rozstrzygnięta tylko z treścią, źródłem i datą; sam status nie wystarcza.
  function resolved(row, exception) {
    if (str(exception)) return true;
    if (!row || !["ok", "na"].includes(row.st)) return false;
    return !!(str(row.txt) && str(row.src) && row.date);
  }

  // ---------- gwarancja terminowości (warunki zapisane przy zleceniu) ----------
  // Czego brakuje do obietnicy, którą można pokazać klientowi. Lista [pole, opis].
  function guaranteeMissing(f) {
    const m = [];
    if (!(parseInt(f.kDelay) > 0)) m.push(["kDelay", "kwota za dzień opóźnienia"]);
    if (!["brutto", "netto"].includes(f.kGuarBasis)) m.push(["kGuarBasis", "czy kwota należna klientowi jest brutto czy netto"]);
    if (!["robocze", "kalendarzowe"].includes(f.kGuarDay)) m.push(["kGuarDay", "rodzaj dnia (roboczy czy kalendarzowy)"]);
    if (f.kGuarCap === "limit") { if (!(parseInt(f.kGuarCapAmt) > 0)) m.push(["kGuarCapAmt", "kwota limitu"]); }
    else if (f.kGuarCap !== "none") m.push(["kGuarCap", "limit albo świadomy brak limitu"]);
    if (!str(f.kGuarHow)) m.push(["kGuarHow", "sposób i termin rekompensaty"]);
    return m;
  }
  // Tekst dla klienta. Braki zostają widoczne jako znaczniki: obiecanego warunku nie pomijamy po cichu.
  function guaranteeText(f) {
    const amt = parseInt(f.kDelay) > 0 ? money(parseInt(f.kDelay) * 100) : M("kwota za dzień opóźnienia");
    const basis = ["brutto", "netto"].includes(f.kGuarBasis) ? " " + f.kGuarBasis : " " + M("brutto czy netto");
    const day = f.kGuarDay === "robocze" ? "dzień roboczy" : f.kGuarDay === "kalendarzowe" ? "dzień kalendarzowy" : "dzień " + M("roboczy czy kalendarzowy");
    const cap = f.kGuarCap === "limit" ? "łącznie nie więcej niż " + (parseInt(f.kGuarCapAmt) > 0 ? money(parseInt(f.kGuarCapAmt) * 100) : M("kwota limitu"))
      : f.kGuarCap === "none" ? "bez górnego limitu" : M("limit albo brak limitu");
    const how = str(f.kGuarHow).replace(/[\s.]+$/, "") || M("sposób i termin rekompensaty");
    return `${amt}${basis} za każdy ${day} opóźnienia z mojej winy, ${cap}. Rekompensata: ${how}.`;
  }

  // ---------- licencja (wariant zapisany przy zleceniu) ----------
  // Cel właściciela: bezterminowe korzystanie i modyfikowanie bez abonamentu u wykonawcy, z zachowaniem jego biblioteki.
  // Standard Useme (do weryfikacji w regulaminie): niewyłączna, 15 lat. Aplikacja nie zamienia celu na standard sama.
  // withDocs: potwierdzenie zgodności z dokumentami Useme. Te dokumenty powstają z opisu, więc wymagane dopiero przed etapem „Zlecenie założone”.
  function licenseMissing(f, withDocs = true) {
    const m = [];
    if (!["std15", "other"].includes(f.kLicVar)) m.push(["kLicVar", "Nie zapisano uzgodnionego wariantu licencji (standard 15 lat albo inny, udokumentowany okres)."]);
    if (f.kLicVar === "other" && !str(f.kLicPeriod)) m.push(["kLicPeriod", "Inny wariant licencji: nie wpisano okresu."]);
    if (f.kLicVar === "other" && !str(f.kLicRef)) m.push(["kLicRef", "Inny okres niż standard wymaga odniesienia do udokumentowanego uzgodnienia stron. Sam opis zlecenia go nie potwierdza."]);
    if (withDocs && f.kLicDocs !== true) m.push(["kLicDocs", "Nie potwierdzono, że zapisany wariant licencji zgadza się z formularzem zlecenia w Useme."]);
    return m;
  }
  const LIB = "Wykonawca zachowuje prawo do ponownego wykorzystania własnej biblioteki komponentów. Elementy osób trzecich podlegają właściwym dla nich licencjom.";
  function licenseText(f) {
    if (str(f.xLic)) return str(f.xLic); // własna treść dla klienta, wpisana ręcznie przy zleceniu
    if (f.kLicVar === "std15") return "Licencja niewyłączna na 15 lat, zgodnie ze standardem Useme, na korzystanie z wdrożenia i jego modyfikowanie, bez abonamentu na rzecz wykonawcy. " + LIB;
    if (f.kLicVar === "other") return `Licencja niewyłączna na okres: ${str(f.kLicPeriod) || M("okres licencji")}, na korzystanie z wdrożenia i jego modyfikowanie, bez abonamentu na rzecz wykonawcy. ` + LIB;
    return M("wariant licencji, sekcja 3");
  }

  function guaranteeShort(f) {
    return guaranteeText(f).replace(" za każdy ", " za ").replace(", łącznie nie więcej niż ", ", maks. łącznie ").replace(". Rekompensata: ", "; rekompensata: ");
  }
  // Licencja do opisu w Useme: te same warunki co licenseText, krótsze sformułowanie. Własna treść (xLic) idzie bez zmian.
  function licenseShort(f) {
    if (str(f.xLic)) return str(f.xLic);
    const tail = ", na korzystanie i modyfikowanie wdrożenia bez abonamentu u wykonawcy. Wykonawca może ponownie użyć swoich komponentów, elementy osób trzecich mają własne licencje.";
    if (f.kLicVar === "std15") return "niewyłączna, 15 lat (standard Useme)" + tail;
    if (f.kLicVar === "other") return `niewyłączna, okres: ${str(f.kLicPeriod) || M("okres licencji")}` + tail;
    return M("wariant licencji, sekcja 3");
  }

  // ---------- dostęp i dane do rozliczenia ----------
  const ACCESS = "do panelu sklepu";
  // Biblioteka instrukcji: tylko kroki sprawdzone z oficjalną pomocą platformy i zatwierdzone przez właściciela apki.
  // Nowa platforma = nowy wpis z adresem źródła i datą sprawdzenia. Bez wpisu apka ostrzega, a mail nie podaje żadnych kroków.
  const GUIDES = {
    shoper: {
      name: "Shoper", checked: "21.12.2026", panelTested: false,
      url: "https://www.shoper.pl/learn/artykul/jak-dodac-konto-administratora-sklepu",
      steps: o => `1. Zaloguj się do panelu administracyjnego sklepu.
2. Przejdź do Ustawienia → Ogólne → Administratorzy sklepu.
3. Kliknij „Dodaj administratora”.
4. Uzupełnij dane:
   • Imię i nazwisko: ${o.name || M("Twoje imię i nazwisko, sekcja 1")}
   • Login: ${o.login || M("Twój login do paneli, sekcja 0")}
   • E-mail: ${o.invite || M("Twój e-mail do konta w panelu, sekcja 0")}
   • Rola: web developer / grafik
5. Wybierz grupę z uprawnieniami potrzebnymi do edycji wyglądu sklepu, ustaw silne hasło i zapisz konto.
6. Po utworzeniu konta prześlij mi login oraz tymczasowe hasło. Zmienię je przy pierwszym logowaniu.`,
    },
  };
  const guideFor = plat => { const k = str(plat).toLowerCase(); return Object.prototype.hasOwnProperty.call(GUIDES, k) ? GUIDES[k] : null; };
  // Prośba o osobne konto: treść zależy od platformy klienta.
  function accessText(o) {
    const lead = `Do rozpoczęcia prac potrzebuję dostępu ${ACCESS}.`, g = guideFor(o.plat);
    if (g) return `${lead} Tutaj znajdziesz instrukcję utworzenia dla mnie osobnego konta:\n\n${g.steps(o)}\n\nOficjalna instrukcja ze zrzutami ekranu:\n${g.url}`;
    const mail = o.invite || M("Twój e-mail do konta w panelu, sekcja 0");
    return `${lead} Utwórz proszę dla mnie osobne konto na adres ${mail}.${o.accessLink ? " Tutaj znajdziesz instrukcję:\n" + o.accessLink + "\n\n" : " "}Nie wysyłaj mi swojego loginu ani hasła.`;
  }
  // Umowa zawarta: osobny etap albo zabezpieczona płatność, bo Useme zabezpiecza wpłatę tylko do zaakceptowanego zlecenia.
  const signed = chk => !!(chk.u_contract || chk.u_secured);
  const ACCESS_CTA = "Daj mi znać, gdy konto będzie gotowe.";
  // „Nadanie dostępu”: wysyłany po zawarciu umowy, przed płatnością albo po niej. o.secured = etap „Płatność zabezpieczona”.
  // Zasada terminu jest w obu wersjach ta sama (startOf): późniejszy z dwóch warunków.
  const accessMessage = o => {
    const lead = o.secured ? "Useme potwierdziło zabezpieczenie płatności." : "Dzięki za akceptację umowy w Useme.";
    const term = o.secured ? `Termin realizacji (${o.days} dni roboczych) liczę od otrzymania dostępu.`
      : `Prace rozpocznę, gdy dostęp będzie działał, a Useme potwierdzi zabezpieczenie płatności. Termin realizacji (${o.days} dni roboczych) liczę od spełnienia obu tych warunków.`;
    return `${o.hello}\n\n${lead} ${accessText(o)}\n\n${term}\n\n${ACCESS_CTA}\n\n${o.sign}`;
  };
  // Start prac i termin: późniejsza z dwóch dat, tylko gdy oba etapy są zaznaczone i obie daty wpisane.
  const startOf = (f, chk) => chk.u_secured && chk.u_access && f.eStart && f.eAccess ? (f.eStart > f.eAccess ? f.eStart : f.eAccess) : "";
  // Na czym stoi zlecenie przed startem. Domyślnie: umowa, dostęp, płatność, prace; wcześniejsza płatność to ten sam przebieg w innej kolejności.
  function stage(f, chk) {
    const d = parseInt(f.dDays) > 0 ? ` (${parseInt(f.dDays)} dni roboczych)` : "";
    if (!signed(chk)) return { key: "contract", ok: false, text: `Kolejność: potwierdzenie warunków, umowa w Useme, dostęp do sklepu, zabezpieczona płatność, start prac. Termin${d} ruszy, gdy dostęp będzie sprawdzony, a płatność zabezpieczona.` };
    if (!chk.u_access) return { key: "access", ok: false, short: "Czekasz na dostęp do sklepu:", todo: "wyślij mail „Nadanie dostępu”.", text: chk.u_secured
      ? "Płatność zabezpieczona, brakuje dostępu do sklepu: wyślij mail „Nadanie dostępu”. Termin jeszcze nie biegnie."
      : "Umowa zawarta: wyślij mail „Nadanie dostępu”, nie czekaj na płatność. Do startu potrzebne są sprawdzony dostęp i zabezpieczona płatność, termin jeszcze nie biegnie." };
    if (!chk.u_secured) return { key: "pay", ok: false, short: "Czekasz na płatność:", todo: "nie zaczynaj prac, dopóki Useme jej nie zabezpieczy.", text: "Dostęp jest, brakuje zabezpieczonej płatności w Useme. Nie zaczynaj prac, termin jeszcze nie biegnie." };
    return startOf(f, chk) ? { key: "start", ok: true, text: "Oba warunki startu spełnione. Przygotuj mail „Rozpoczęcie prac”." }
      : { key: "dates", ok: true, text: "Dostęp jest, płatność zabezpieczona. Wpisz obie daty, a potem przygotuj mail „Rozpoczęcie prac”." };
  }
  // Dwa różne terminy: obiecany klientowi (dni robocze od późniejszego warunku) i data końca w Useme, której platforma sama nie przesuwa.
  // o: { promised, platform, lastStart (ostatni dzień na spełnienie warunków, żeby zdążyć przed datą z Useme), days, today }, daty RRRR-MM-DD albo "".
  const dmy = s => s.split("-").reverse().join(".");
  function terms(o) {
    if (!o.platform) return { state: "none", warn: false, msg: "" };
    if (!o.promised) return o.lastStart && o.today > o.lastStart
      ? { state: "late", warn: true, msg: `Termin w Useme (${dmy(o.platform)}) jest za krótki na ${o.days} dni roboczych: oba warunki startu musiały być spełnione do ${dmy(o.lastStart)}. Uzgodnij z klientem zmianę terminu w Useme.` }
      : { state: "wait", warn: false, msg: `Żeby zmieścić ${o.days} dni roboczych w terminie Useme (${dmy(o.platform)}), dostęp i zabezpieczona płatność są potrzebne najpóźniej ${dmy(o.lastStart)}.` };
    if (o.platform < o.promised) return { state: "earlier", warn: true, msg: `Termin w Useme (${dmy(o.platform)}) mija przed terminem obiecanym klientowi (${dmy(o.promised)}). Platforma nie przesunie go sama: oddaj pracę do ${dmy(o.platform)} albo uzgodnij z klientem zmianę terminu w Useme.` };
    if (o.platform > o.promised) return { state: "later", warn: true, msg: `Termin w Useme (${dmy(o.platform)}) jest późniejszy niż obiecany klientowi (${dmy(o.promised)}). Pilnuj daty obiecanej klientowi.` };
    return { state: "same", warn: false, msg: "Termin w Useme jest taki sam jak obiecany klientowi." };
  }
  // Dane, o które trzeba jeszcze poprosić. Brak NIP nie przesądza o statusie klienta; dane wpisane wprost w Useme nie są wymagane ponownie.
  function dataNeeded(f) {
    if (f.uDataInUseme === true) return [];
    const need = [], kind = f.cKind;
    if (kind === "firma_pl" || !kind) { if (!nipOk(f.cNip)) need.push(kind ? "NIP firmy" : "NIP firmy (albo informację, że zamawiasz jako osoba prywatna)"); }
    // osoba prywatna: pola wymagane w formularzu Useme (numer mieszkania i telefon są opcjonalne)
    else if (kind === "osoba") { if (!str(f.cName)) need.push("imię i nazwisko"); if (!str(f.cCountry)) need.push("kraj zamieszkania"); if (!str(f.cAddr)) need.push("adres (ulica, numer domu, kod pocztowy, miejscowość)"); }
    else if (kind === "firma_zagr") { if (!str(f.cName)) need.push("pełną nazwę firmy"); if (!str(f.cCountry)) need.push("kraj siedziby"); if (!str(f.cAddr)) need.push("adres firmy"); if (!str(f.cNip)) need.push("numer identyfikacji podatkowej (np. VAT UE)"); }
    return need;
  }
  const joinPl = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " i " + a[a.length - 1];
  // Krótka prośba do istniejącego wątku: tylko to, czego brakuje.
  function askMessage(o) {
    const need = dataNeeded(o.f);
    // Adres do rozliczenia: pytanie o potwierdzenie tego, z którego klient pisze, zamiast prośby o kolejny.
    const askMail = o.f.uDataInUseme !== true && !mailOk(o.f.cDocMail);
    const first = [];
    if (askMail) first.push(`Czy adres ${mailOk(o.f.cMail) ? str(o.f.cMail) : M("e-mail klienta, sekcja 2")} jest właściwym adresem do rozliczenia przez Useme?`);
    if (need.length) first.push(`Podeślij proszę ${askMail ? "również " : ""}${joinPl(need)}.`);
    if (!first.length) first.push(M("nic nie brakuje, ta wiadomość nie jest potrzebna"));
    return { need, body: `${o.hello}\n\n${first.join(" ")}\n\n${o.sign}` };
  }

  // CTA maila startowego: warunki i adres do rozliczenia w jednej odpowiedzi, bez osobnego maila. O dane pyta tylko, gdy ich brakuje.
  function startCta(f) {
    const need = dataNeeded(f), askMail = f.uDataInUseme !== true && !mailOk(f.cDocMail);
    return "Jeśli wszystko się zgadza, potwierdź proszę warunki współpracy" + (askMail ? " i daj znać, czy mogę użyć tego adresu e-mail do rozliczenia przez Useme." : " w odpowiedzi na tego maila.")
      + (need.length ? ` Podeślij mi proszę również ${joinPl(need)}, żebym mógł przygotować umowę.` : "");
  }

  // ---------- opis zlecenia do Useme ----------
  const bullets = a => a.map(x => "• " + x).join("\n");
  // Tytuł i opis zlecenia. Brakujące wartości przychodzą jako znaczniki ⟦…⟧ z formularza.
  function describe(o) {
    const flags = [];
    const fix = a => a.map(x => { const r = cleanRefs(x); if (r.suspect) flags.push(r.text); return r.text; });
    const scope = fix(o.scope), comp = o.comp ? fix(o.comp) : null;
    const title = o.title || "Przeprojektowanie i wdrożenie karty produktu - " + o.shop;
    const parts = [
      "Przedmiot zlecenia",
      `Przeprojektowanie i wdrożenie karty produktu w sklepie internetowym ${o.site}, działającym na platformie ${o.plat}.`,
      `Rezultatem zlecenia będzie indywidualnie zaprojektowana i wdrożona karta produktu wraz z uzgodnionymi elementami optymalizacji.\nKarty produktów objęte wdrożeniem: ${o.cards}.`,
      "Zakres prac\n" + bullets(scope),
    ];
    if (comp) parts.push("Uzgodnione komponenty\n" + bullets(comp));
    parts.push(
      "Poza zakresem zlecenia\n" + bullets(fix(o.out)),
      `Wynagrodzenie i płatność\nCena: ${o.price}. Płatność w całości za pośrednictwem Useme przed rozpoczęciem realizacji.`,
      `Termin realizacji\n${o.days} dni roboczych od spełnienia obu warunków: zabezpieczenia płatności przez Useme i otrzymania przez wykonawcę niezbędnych dostępów.`,
      "Gwarancje\n" + [o.guar, `Informacja o postępach prac co ${o.status} godzin.`, `${o.fix} dni poprawek od publikacji, w ramach uzgodnionego zakresu.`].filter(Boolean).join("\n"),
      `Dostępy\nZamawiający zapewnia wykonawcy osobny dostęp ${o.access || "do sklepu"}, w zakresie niezbędnym do realizacji zlecenia, bez przekazywania własnych haseł.`,
      "Oddanie\nPo publikacji wykonawca przekazuje w Useme raport z realizacji (data publikacji, adres, zakres, opis, zrzuty przed i po) oraz pliki wynikowe i kod wdrożenia, bez danych dostępowych i danych kupujących.",
      "Prawa autorskie\n" + o.license,
    );
    return { title, body: parts.join("\n\n"), flags };
  }

  // Opis do formularza Useme (limit znaków). Te same dane co w pełnej wersji: krótsze są tylko nagłówki i stałe formułki.
  // Uzgodnione treści (zakres, wyłączenia, cena, gwarancja, licencja) idą bez zmian. Nic nie jest ucinane: za długi tekst blokuje kopiowanie.
  const USEME_LIMIT = 2048;
  const countChars = t => [...String(t || "")].length;
  function describeShort(o) {
    const flags = [];
    const fix = a => a.map(x => { const r = cleanRefs(x); if (r.suspect) flags.push(r.text); return r.text; });
    const outs = fix(o.outShort || o.out).map(x => x.replace(/[.;\s]+$/, ""));
    const parts = [
      `Przedmiot: przeprojektowanie i wdrożenie karty produktu, sklep ${String(o.site).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")} (${o.plat}), karty: ${o.cards}. Rezultat: opublikowana, zoptymalizowana karta.`,
      "Zakres:\n" + bullets(fix(o.scopeShort || o.scope)),
      "Poza zakresem: " + outs.join("; ") + ".",
      `Cena: ${o.price}, w całości przez Useme przed startem prac.`,
      `Termin: ${o.days} dni roboczych od zabezpieczenia płatności w Useme i otrzymania dostępów.`,
      "Gwarancje: " + [o.guarShort || o.guar, `Status co ${o.status} h, poprawki ${o.fix} dni od publikacji w zakresie zlecenia.`].filter(Boolean).join(" "),
      `Dostępy: osobny dostęp ${o.access || "do sklepu"}, bez haseł Zamawiającego.`,
      "Oddanie: raport po publikacji (data, adres, zakres, opis, zrzuty przed i po), pliki i kod, bez danych dostępowych i kupujących.",
      (lic => /^licencj/i.test(lic) ? lic : "Licencja: " + lic)(o.licenseShort || o.license),
    ];
    return { body: parts.join("\n"), flags };
  }

  // ---------- przeszkody zależne od czynności ----------
  const ACTIONS = {
    ask: "Dane do rozliczenia", prop: "Propozycja rozliczenia", offer: "Mail startowy (oferta)", opis: "Opis do Useme",
    contract: "Gotowość do umowy w Useme", report: "Raport oddania", access: "Nadanie dostępu", start: "Rozpoczęcie prac", status: "Status prac", accept: "Projekt do akceptacji",
    handover: "Przekazanie do odbioru w Useme", final: "Publikacja i odbiór", paid: "Potwierdzenie wypłaty", cta: "CTA sprzedażowe",
  };
  const GROUPS = {
    ask: ["text"],
    prop: ["price", "growth", "text"],
    offer: ["contact", "price", "term", "scope", "guar", "agreeW", "growth", "text"],
    opis: ["price", "term", "scope", "cards", "guar", "licVar", "growth", "flags", "desc", "text"],
    contract: ["contact", "price", "term", "scope", "cards", "guar", "lic", "growth", "flags", "client", "docmail", "agree", "termForm"],
    access: ["contact", "term", "signed", "hasAccess", "termDate", "text"],
    start: ["access", "secured", "startDate", "termDate", "text"],
    status: ["text"], accept: ["text"],
    report: ["pub", "url", "report"],
    handover: ["pub", "url", "handlist", "termDate"],
    final: ["pub", "handed", "termDate", "text"],
    paid: ["paid", "accReminder", "text"],
    cta: [],
  };
  // pola sprawdzane w wypełnionym formularzu Useme, czyli już po skopiowaniu opisu
  const FORM_CHECKS = ["kLicDocs", "uTermMatch"];
  const HANDLIST = [
    ["uH1", "Raport zapisany jako PDF (data publikacji, adres, zakres, opis, zrzuty przed i po)."],
    ["uH2", "Pliki wynikowe i kod wdrożenia przygotowane do przekazania w Useme (sam PDF może nie wystarczyć)."],
    ["uH3", "Przekazywane pliki i kod sprawdzone: bez haseł, kluczy i tokenów."],
    ["uH4", "Bez danych kupujących i innych danych osobowych ze sklepu."],
    ["uH5", "Bez elementów innych projektów i klientów."],
  ];
  const GROWTH = /(zwiększ\p{L}*|podnies\p{L}*|podnosz\p{L}*|wzrost\p{L}*|więcej)\s+(\S+\s+){0,2}sprzeda/iu; // \p{L}: polskie litery
  const cTotal = v => { const n = parseFloat(str(v).replace(/\s/g, "").replace(",", ".")); return isFinite(n) ? Math.round(n * 100) : 0; };

  // S: { mode, test, f: pola formularza, chk: etapy, scope, comp (itemState), price, deadline (obiecany klientowi), lastStart, days, today, shots: {before, after} (liczba zrzutów), texts: {akcja: tekst}, flags, notes }
  // Zwraca [{lvl: "block"|"warn", field, label, why}], bez powtórzeń. W trybie bezpośrednim pusta lista (tam działa dotychczasowa kontrola).
  function obstacles(action, S) {
    if (!S || S.mode !== "useme") return [];
    const f = S.f || {}, chk = S.chk || {}, out = [], seen = new Set();
    const add = (lvl, field, label, why) => { const k = lvl + "|" + field + "|" + why; if (!seen.has(k)) { seen.add(k); out.push({ lvl, field, label, why }); } };
    const B = (fl, l, w) => add("block", fl, l, w), W = (fl, l, w) => add("warn", fl, l, w);
    const G = new Set(GROUPS[action] || []);
    const text = [S.texts && S.texts[action]].flat().filter(Boolean).join("\n");
    if (action !== "cta" && f.cTestRec === true)
      B("cTestRec", "Rekord testowy", "To zlecenie jest oznaczone jako rekord testowy. Wyłączenie trybu TEST nie robi z niego prawdziwego: dla prawdziwego klienta utwórz nowe zlecenie.");
    if (G.has("contact") && !mailOk(f.cMail)) B("cMail", "E-mail klienta", "Brak poprawnego e-maila klienta.");
    if (G.has("price")) {
      if (!S.price) B(cTotal(f.dTotal) > 0 ? "dBasis" : "dTotal", "Cena", cTotal(f.dTotal) > 0 ? "Wybierz, czy uzgodniona kwota jest netto czy brutto." : "Kwota zlecenia jest pusta albo niepoprawna.");
      else if (str(f.uUsemeGross) && cTotal(f.uUsemeGross) !== S.price.gross)
        B("uUsemeGross", "Cena w Useme", `Kwota brutto z Useme (${money(cTotal(f.uUsemeGross))}) różni się od wyliczonej (${money(S.price.gross)}).`);
    }
    if (G.has("term") && !(parseInt(f.dDays) > 0)) B("dDays", "Termin", "Brak terminu realizacji w dniach roboczych.");
    // „scope”: Useme bez komponentów (20.12.2026), więc nic tu nie wymaga ich zaznaczania
    if (G.has("cards") && !str(f.uCards)) B("uCards", "Karty produktów", "Nie określono, których kart produktów dotyczy wdrożenie.");
    if (G.has("flags")) (S.flags || []).forEach(x => B("scopeList", "Odwołanie do umowy", "W tekście zakresu jest odwołanie do własnej umowy: „" + String(x).slice(0, 90) + "”."));
    if (G.has("guar") && f.uGuarOn === true)
      guaranteeMissing(f).forEach(([fl, what]) => B(fl, "Gwarancja", "Gwarancja jest obiecana, ale nie ustalono: " + what + ". Prośba o dane działa, finalna oferta czeka."));
    // opis do Useme: wystarczy uzgodniony i uzupełniony wariant; zgodność z dokumentami dopiero przy etapie „Zlecenie założone”
    if (G.has("licVar")) licenseMissing(f, false).forEach(([fl, why]) => B(fl, "Licencja", why));
    if (G.has("lic")) licenseMissing(f).forEach(([fl, why]) => B(fl, "Licencja", why));
    if (G.has("growth") && GROWTH.test(text))
      B("dShort", "Obietnica sprzedaży", "Tekst obiecuje wzrost sprzedaży. Opisz optymalizację karty produktu bez takiej obietnicy (krótki zakres albo pozycje zakresu).");
    const agreed = !!(f.uAgreeDate && str(f.uAgreeRef));
    if (G.has("agree") && !agreed) B("uAgreeDate", "Zgoda na Useme", "Brak zapisanej zgody klienta na Useme, cenę i pełną wpłatę przed startem (data i gdzie jest zgoda)." + (f.uWas5050 === true ? " Wcześniej uzgodniono 50/50: potrzebna jawna zgoda na zmianę." : ""));
    if (G.has("agreeW") && !agreed) W("uAgreeDate", "Zgoda na Useme", "Zgoda klienta na Useme nie jest jeszcze zapisana. Mail może ją podsumować, ale umowa w Useme jej wymaga.");
    if (G.has("client") && f.uDataInUseme !== true) {
      const k = f.cKind;
      if (!k) B("cKind", "Rodzaj klienta", "Ustal, czy klient to firma z Polski, firma zagraniczna czy osoba prywatna. Brak NIP tego nie przesądza.");
      // polska firma: wystarczą NIP i e-mail; dane firmy Useme uzupełnia z NIP, a Ty je sprawdzasz w formularzu
      if (k === "firma_pl") {
        if (!str(f.cNip)) B("cNip", "NIP", "Firma z Polski: brak NIP. Poproś o niego mailem „Dane do rozliczenia”.");
        else if (!nipOk(f.cNip)) B("cNip", "NIP", "NIP ma błędną sumę kontrolną.");
        else W("cNip", "Dane firmy", "Po wpisaniu NIP w Useme sprawdź dane firmy, które platforma uzupełni automatycznie.");
      }
      // osoba prywatna: wymagane pola formularza Useme
      if (k === "osoba") {
        if (!str(f.cName)) B("cName", "Imię i nazwisko", "Osoba prywatna: brak imienia i nazwiska.");
        if (!str(f.cCountry)) B("cCountry", "Kraj", "Osoba prywatna: brak kraju zamieszkania.");
        if (!str(f.cAddr)) B("cAddr", "Adres", "Osoba prywatna: brak adresu (ulica, numer domu, kod pocztowy, miejscowość).");
        else if (!/\d/.test(f.cAddr) || !/\d{2}-\d{3}|\b\d{4,6}\b/.test(f.cAddr)) W("cAddr", "Adres", "Adres nie wygląda na pełny: Useme wymaga ulicy, numeru domu, kodu pocztowego i miejscowości.");
      }
      if (k === "firma_zagr") {
        if (!str(f.cCountry)) B("cCountry", "Kraj", "Firma zagraniczna: brak kraju siedziby.");
        if (!str(f.cName)) B("cName", "Nazwa firmy", "Firma zagraniczna: brak pełnej nazwy.");
        if (!str(f.cAddr)) B("cAddr", "Adres firmy", "Firma zagraniczna: brak adresu.");
        if (!str(f.cNip)) W("cNip", "Identyfikator podatkowy", "Firma zagraniczna: brak numeru identyfikacji podatkowej. Sprawdź, czego wymaga formularz Useme.");
      }
    }
    if (G.has("docmail") && f.uDataInUseme !== true && !mailOk(f.cDocMail))
      B("cDocMail", "E-mail do rozliczenia", "Klient nie potwierdził jeszcze adresu do rozliczenia przez Useme. Pyta o niego mail startowy. Gdy klient potwierdzi, kliknij „Klient potwierdził: ten sam co e-mail klienta” albo wpisz inny adres.");
    if (["offer", "access"].includes(action) && !chk.u_access && !guideFor(f.cPlat))
      W("cPlat", "Instrukcja dostępu", `Nie ma jeszcze sprawdzonej instrukcji dla platformy ${str(f.cPlat) || "(nie wpisano)"}. ${str(S.accessLink) ? "Mail „Nadanie dostępu” użyje linku z sekcji 0: sprawdź, czy dotyczy tej platformy." : "Mail „Nadanie dostępu” poprosi o konto bez podawania kroków."}${action === "offer" ? " Mail startowy zapowiada instrukcję, więc przygotuj ją, zanim umowa zostanie zawarta." : ""}`);
    if (G.has("hasAccess") && chk.u_access) W("chkList", "Dostęp", "Dostęp jest już oznaczony jako otrzymany, ten mail nie jest potrzebny.");
    if (G.has("termForm")) {
      if (f.uTermMatch === "diff") B("uTermMatch", "Termin w Useme", "Termin w formularzu Useme nie zgadza się z ofertą. Popraw formularz przed finalizacją.");
      else if (f.uTermMatch !== "ok") B("uTermMatch", "Termin w Useme", "Porównaj termin wpisany w formularzu Useme z terminem z oferty i zapisz wynik.");
    }
    if (G.has("signed")) {
      if (!signed(chk)) B("chkList", "Umowa", "Brak etapu: umowa zawarta w Useme. O dostęp prosisz po zawarciu umowy, płatność może przyjść później.");
      else if (!chk.u_contract) W("chkList", "Umowa", "Płatność jest zabezpieczona, a etap „Umowa zawarta” nie jest zaznaczony. Zaznacz go, żeby przebieg się zgadzał.");
    }
    if (G.has("access") && !chk.u_access) B("chkList", "Dostęp", "Brak etapu: dostęp do panelu sklepu otrzymany i sprawdzony. Poproś o niego mailem „Nadanie dostępu”.");
    if (G.has("secured") && !chk.u_secured) B("chkList", "Płatność", "Brak etapu: płatność zabezpieczona przez Useme.");
    if (G.has("startDate")) {
      if (!f.eAccess) B("eAccess", "Data dostępu", "Wpisz datę otrzymania działającego dostępu. Termin liczy się od późniejszej z obu dat.");
      if (!f.eStart) B("eStart", "Data zabezpieczenia", "Wpisz datę informacji Useme o zabezpieczeniu płatności.");
    }
    if (G.has("pub")) {
      if (!f.ePub) B("ePub", "Publikacja", "Brak daty publikacji.");
      else if (S.today && f.ePub > S.today) B("ePub", "Publikacja", "Data publikacji jest z przyszłości. Wpisz dzień, w którym zmiany faktycznie są w sklepie.");
    }
    if (G.has("url") && !/^https?:\/\/\S+\.\S+/.test(str(f.uLiveLink))) B("uLiveLink", "Adres wdrożenia", "Raport wymaga adresu URL wdrożenia w sklepie.");
    // raport PDF: komplet danych, które trafiają do dokumentu
    if (G.has("report")) {
      const sh = S.shots || {};
      if (!str(f.cBrand) && !str(f.cName)) B("cBrand", "Marka", "Raport nie ma nazwy sklepu ani klienta.");
      if (!str(f.cSite)) B("cSite", "Adres sklepu", "Raport nie ma adresu sklepu.");
      if (!str(f.uReportDesc)) B("uReportDesc", "Opis prac", "Raport nie ma opisu wykonanych prac.");
      if (!(sh.before > 0)) B("shotsBefore", "Zrzuty przed", "Raport nie ma zrzutów sprzed wdrożenia. Zrzuty nie są zapisywane, więc po odświeżeniu strony albo zmianie klienta dodaj je ponownie.");
      if (!(sh.after > 0)) B("shotsAfter", "Zrzuty po", "Raport nie ma zrzutów po wdrożeniu. Zrzuty nie są zapisywane, więc po odświeżeniu strony albo zmianie klienta dodaj je ponownie.");
      if (!str(f.uFiles)) B("uFiles", "Lista plików", "Raport nie ma listy przekazywanych plików.");
    }
    if (G.has("handlist")) HANDLIST.forEach(([id, label]) => { if (f[id] !== true) B(id, "Przekazanie", label); });
    if (G.has("handed") && !chk.u_handover) B("chkList", "Przekazanie w Useme", "Brak etapu: dzieło przekazane do odbioru w Useme.");
    if (G.has("termDate")) {
      const t = terms({ promised: S.deadline, platform: f.uPlatformDeadline, lastStart: S.lastStart, days: S.days, today: S.today });
      if (t.warn) W("uPlatformDeadline", "Termin w Useme", t.msg);
    }
    if (G.has("paid")) {
      if (!chk.u_paid) B("chkList", "Wypłata", "Brak etapu: wynagrodzenie otrzymane. Wypłaty nie oznacza się na podstawie upływu czasu.");
      if (!f.uPaidDate) B("uPaidDate", "Data wypłaty", "Brak daty rzeczywistej wypłaty.");
    }
    if (G.has("accReminder") && !resolved({ st: f.q_acc_st, txt: f.q_acc_txt, src: f.q_acc_src, date: f.q_acc_date }))
      W("q_acc_st", "Konto i wypłata", "Pierwsza wypłata z Useme nie jest potwierdzona. Przy rozliczeniu sprawdź w panelu dane do wypłaty.");
    if (G.has("desc") && S.desc) {
      if (S.desc.len > USEME_LIMIT) B("uDescEdit", "Limit znaków", `Opis ma ${S.desc.len} znaków, a formularz Useme przyjmuje ${USEME_LIMIT}. Skróć go ręcznie (sekcja 3, „Opis do formularza Useme”).`);
      if (S.desc.stale) W("uDescEdit", "Opis edytowany ręcznie", "Dane zlecenia zmieniły się po ręcznej edycji opisu. Sprawdź, czy edytowany opis nadal zgadza się z warunkami.");
    }
    if (G.has("text")) scanFinal(text, S).forEach(x => B(x[0], x[1], x[2]));
    return out;
  }
  // Treść finalna: bez pustych pól, znaku TEST, notatek wewnętrznych, zaliczek i załączników własnych dokumentów.
  function scanFinal(t, S) {
    const r = [];
    if (!t) return r;
    const miss = [...t.matchAll(/\[uzupełnij: ([^\]]+)\]|⟦([^⟧]+)⟧/g)].map(m => m[1] || m[2]);
    if (miss.length) r.push(["", "Puste pola", "W treści są pola do uzupełnienia: " + [...new Set(miss)].slice(0, 3).join("; ") + "."]);
    if (!S.test && /\bTEST\b/.test(t)) r.push(["cBrand", "Znak TEST", "W treści jest „TEST”. To wygląda na dane testowe."]);
    if (/zaliczk/i.test(t)) r.push(["", "Zaliczka", "W treści dla Useme jest mowa o zaliczce."]);
    if (/w załącznik|załącznik nr|\.pdf\b/i.test(t)) r.push(["", "Załączniki", "W treści dla Useme jest mowa o załącznikach albo PDF-ach z rozliczenia bezpośredniego."]);
    (S.notes || []).map(str).filter(n => n.length >= 12).forEach(n => { if (t.includes(n)) r.push(["", "Notatka wewnętrzna", "Do treści dla klienta trafiła notatka wewnętrzna: „" + n.slice(0, 60) + "”."]); });
    return r;
  }
  // Klucz podglądu do wysyłki: zmiana klienta, treści, wątku albo skrzynki go unieważnia.
  function sendKey(o) {
    return [o.client, o.account, o.thread || "", o.to, o.subject, o.body, o.files || 0].map(x => String(x == null ? "" : x)).join("\u0000");
  }

  root.USEME = { RATE, RULES_URL, vat, money, nipOk, mailOk, cleanRefs, collisions, resolved, guaranteeMissing, guaranteeText,
    licenseMissing, licenseText, licenseShort, guaranteeShort, ACCESS, GUIDES, guideFor, accessText, accessMessage, ACCESS_CTA, signed, stage, terms, startOf, dataNeeded, askMessage, startCta, describe, describeShort, USEME_LIMIT, countChars, ACTIONS, FORM_CHECKS, HANDLIST, obstacles, scanFinal, sendKey };
})(globalThis);
