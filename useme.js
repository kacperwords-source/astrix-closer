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

  // ---------- dni robocze (bez weekendów i polskich świąt ustawowych) ----------
  // Święta: 1.01, 6.01, Wielkanoc i poniedziałek wielkanocny, 1.05, 3.05, Zielone Świątki (niedziela), Boże Ciało,
  // 15.08, 1.11, 11.11, 24.12 (od 2025), 25.12, 26.12. Daty RRRR-MM-DD.
  const pISO = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const iso = dt => dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
      g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7,
      m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, mo - 1, da);
  }
  const HOL = {};
  function holidays(y) {
    if (HOL[y]) return HOL[y];
    const E = easter(y), rel = n => { const x = new Date(E); x.setDate(x.getDate() + n); return x; };
    const L = [[1, 1], [1, 6], [5, 1], [5, 3], [8, 15], [11, 1], [11, 11], [12, 25], [12, 26]].map(([m, d]) => new Date(y, m - 1, d));
    if (y >= 2025) L.push(new Date(y, 11, 24));
    L.push(E, rel(1), rel(49), rel(60));
    return HOL[y] = new Set(L.map(iso));
  }
  function isWorkday(dt) { const w = dt.getDay(); return w !== 0 && w !== 6 && !holidays(dt.getFullYear()).has(iso(dt)); }
  function addWorkdays(s, n) { const d = pISO(s); let c = 0; while (c < n) { d.setDate(d.getDate() + 1); if (isWorkday(d)) c++; } return iso(d); }
  // odwrotność addWorkdays: ostatni dzień startu, z którego n dni roboczych mieści się do podanej daty włącznie
  function lastStartFor(end, n) { const d = pISO(end); let c = 0; while (c < n) { if (isWorkday(d)) c++; d.setDate(d.getDate() - 1); } return iso(d); }
  // dni robocze po dniu a, do dnia b włącznie (0, gdy b nie jest późniejsze)
  function workdaysBetween(a, b) { if (!a || !b || b <= a) return 0; const d = pISO(a); let c = 0; while (iso(d) < b) { d.setDate(d.getDate() + 1); if (isWorkday(d)) c++; } return c; }

  // ---------- pakiety (ceny brutto) ----------
  // Zlecenie zapisuje pełną kopię punktów wybranego pakietu (ST.scope.pkg), więc późniejsza zmiana tej listy nie rusza zapisanych zleceń.
  const PKG_COMMON = "Krótkie teksty potrzebne do zmian i publikacja w sklepie.";
  const P_SPEED = "Prędkość: lżejsze zdjęcia i szybsze wczytywanie na telefonie, bez gwarancji wyniku testów ani czasu ładowania.";
  const P_CONV = "Konwersja: elementy ułatwiające zakup uzgodnione w planie, pomiar (Google Analytics 4 i/lub Microsoft Clarity).";
  const P_LOOK = "Wygląd: czytelniejszy układ, najważniejsze informacje na wierzchu.";
  const PACKAGES = {
    komplet: { name: "Komplet", price: 800, points: [P_SPEED, P_CONV, P_LOOK, PKG_COMMON] },
    sprzedaz: { name: "Sprzedaż", price: 550, points: [P_CONV, P_LOOK, PKG_COMMON] },
    tempo: { name: "Tempo", price: 300, points: ["Lżejsze zdjęcia, doczytywane dopiero przy przewijaniu.", "Usunięcie zbędnych skryptów, o ile pozwala na to platforma.", "Test Google przed i po, bez gwarancji konkretnego wyniku.", PKG_COMMON] },
    zakup: { name: "Zakup", price: 300, points: ["Przycisk „Do koszyka” zawsze pod ręką.", "Informacje o dostawie i zwrotach przy cenie.", "Pomiar, żeby było widać, co klienci robią na karcie.", PKG_COMMON] },
    wyglad: { name: "Wygląd", price: 250, points: ["Czytelniejszy układ na telefonie.", "Najważniejsze rzeczy na wierzchu.", "Spójne odstępy, czcionki i przyciski.", PKG_COMMON] },
  };
  const pkgOf = k => Object.prototype.hasOwnProperty.call(PACKAGES, str(k)) ? PACKAGES[str(k)] : null;
  // lista punktów do zapisania w zleceniu: id p1, p2, ... w kolejności pakietu
  const pkgItems = k => { const p = pkgOf(k); return p ? p.points.map((t, i) => ({ id: "p" + (i + 1), on: true, t })) : []; };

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
  // Dwa warianty. "pct" (od 31.12.2026): procent ceny za dzień roboczy, najwyżej cała cena, zwrot przelewem w 7 dni od odbioru.
  // "zl": kwota za dzień z własnymi zasadami; tak zostają zlecenia zapisane przed zmianą (brak kGuarMode = "zl", patrz fillMissing).
  const guarPct = f => f.kGuarMode !== "zl";
  const pctOf = f => parseInt(f.kGuarPct) > 0 ? parseInt(f.kGuarPct) : 0;
  function guaranteeMissing(f) {
    if (guarPct(f)) return pctOf(f) ? [] : [["kGuarPct", "procent ceny za dzień opóźnienia"]];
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
  const pctTxt = f => (pctOf(f) || M("procent ceny za dzień opóźnienia, sekcja 3")) + "%";
  // punkt w mailu startowym
  function guaranteeMail(f) {
    return guarPct(f) ? `za każdy dzień roboczy opóźnienia z mojej winy oddaję ${pctTxt(f)} ceny, maksymalnie całą cenę. Zwrot przelewam w ciągu 7 dni od odbioru.`
      : guaranteeText(f);
  }
  // linia w opisie do Useme
  function guaranteeOpis(f) {
    return guarPct(f) ? `Za każdy dzień roboczy opóźnienia z winy Wykonawcy: ${pctTxt(f)} ceny, najwyżej cała cena, przelewem w 7 dni od odbioru.`
      : "Za opóźnienie z winy Wykonawcy: " + guaranteeShort(f);
  }
  // Wyliczenie z dat, tylko informacja: opóźnienie z własnej winy potwierdza wykonawca. Czekanie na klienta (rundy: wysłany podgląd,
  // odpowiedź klienta) przesuwa termin o dni robocze od dnia po wysłaniu do odpowiedzi włącznie. Runda bez odpowiedzi liczy się do dziś
  // (najdalej do publikacji).
  // o: { deadline, rounds: [{s, r}], pub, today, gross (grosze), f (pola zlecenia) }
  function delayInfo(o) {
    const rounds = (o.rounds || []).filter(x => x && x.s).map(x => ({ s: x.s, r: x.r || "", open: !x.r, days: workdaysBetween(x.s, x.r || (o.pub && o.pub < o.today ? o.pub : o.today)) }));
    const wait = rounds.reduce((a, x) => a + x.days, 0);
    if (!o.deadline) return { rounds, wait, adjusted: "", late: 0, amount: 0 };
    const adjusted = addWorkdays(o.deadline, wait), end = o.pub || o.today, late = workdaysBetween(adjusted, end);
    const f = o.f || {}, gross = o.gross || 0;
    let amount = 0, capped = false;
    if (guarPct(f)) { const full = Math.round(gross * pctOf(f) * late / 100); amount = Math.min(full, gross); capped = full > gross; }
    else { const full = late * (parseInt(f.kDelay) || 0) * 100, cap = f.kGuarCap === "limit" && parseInt(f.kGuarCapAmt) > 0 ? parseInt(f.kGuarCapAmt) * 100 : Infinity; amount = Math.min(full, cap); capped = full > cap; }
    return { rounds, wait, adjusted, late, amount, capped, final: !!o.pub };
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
      steps: o => `1. Zalogujcie się do panelu administracyjnego.
2. Wejdźcie w Ustawienia → Ogólne → Administratorzy sklepu.
3. Kliknijcie „Dodaj administratora”.
4. Wpiszcie: ${o.name || M("Twoje imię i nazwisko, sekcja 1")}, login ${o.login || M("Twój login do paneli, sekcja 0")}, e-mail ${o.invite || M("Twój e-mail do konta w panelu, sekcja 0")}, rola web developer / grafik.
5. Wybierzcie grupę z uprawnieniami do edycji wyglądu i podpięcia analityki, ustawcie hasło tymczasowe i zapiszcie konto.
6. Po utworzeniu konta prześlijcie mi mailem login i tymczasowe hasło. Zmienię je przy pierwszym logowaniu.`,
    },
  };
  const guideFor = plat => { const k = str(plat).toLowerCase(); return Object.prototype.hasOwnProperty.call(GUIDES, k) ? GUIDES[k] : null; };
  // Prośba o osobne konto (forma „wy”): Shoper z krokami, inne platformy bez kroków, z opcjonalnym linkiem z sekcji 0.
  function accessText(o) {
    const g = guideFor(o.plat);
    if (g) return `Żeby zacząć, potrzebuję osobnego konta w panelu sklepu:\n\n${g.steps(o)}\n\nInstrukcja ze zrzutami ekranu:\n${g.url}`;
    const mail = o.invite || M("Twój e-mail do konta w panelu, sekcja 0");
    return `Żeby zacząć, potrzebuję osobnego konta w panelu sklepu na adres ${mail}. Nie wysyłajcie mi swojego loginu ani hasła.${o.accessLink ? "\n\nInstrukcja:\n" + o.accessLink : ""}`;
  }
  // Umowa zawarta: osobny etap albo zabezpieczona płatność, bo Useme zabezpiecza wpłatę tylko do zaakceptowanego zlecenia.
  const signed = chk => !!(chk.u_contract || chk.u_secured);
  const ACCESS_CTA = "Dacie znać, gdy konto będzie gotowe?";
  // „Nadanie dostępu”: wysyłany po zawarciu umowy, przed płatnością albo po niej. o.secured = etap „Płatność zabezpieczona”.
  // Zasada terminu jest w obu wersjach ta sama (startOf): późniejszy z dwóch warunków.
  const accessMessage = o => {
    const term = o.secured ? `Useme potwierdziło już zabezpieczenie kwoty, więc zaczynam, gdy dostęp działa. Od tego momentu liczę ${o.days} dni roboczych.`
      : `Zaczynam, gdy dostęp działa, a Useme potwierdzi zabezpieczenie kwoty. Od tego momentu liczę ${o.days} dni roboczych.`;
    return `${o.hello}\n\ndzięki za akceptację umowy w Useme. ${accessText(o)}\n\n${term}\n\n${ACCESS_CTA}\n\n${o.sign}`;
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
  // ---------- opis zlecenia do Useme (to jest umowa) ----------
  const bullets = a => a.map(x => "• " + x).join("\n");
  const bareUrl = u => str(u).replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
  // Prawa: standard 15 lat dosłownie, inny okres albo własna treść (xLic) podmieniają tylko tę linię.
  function licenseOpis(f) {
    if (str(f.xLic)) return "Prawa: " + str(f.xLic);
    const tail = " na korzystanie i modyfikowanie, bez abonamentu. Wykonawca może ponownie używać własnej biblioteki komponentów. Elementy osób trzecich na ich licencjach.";
    if (f.kLicVar === "std15") return "Prawa: licencja niewyłączna na 15 lat (standard Useme)" + tail;
    if (f.kLicVar === "other") return `Prawa: licencja niewyłączna na okres: ${str(f.kLicPeriod) || M("okres licencji")},` + tail;
    return "Prawa: " + M("wariant licencji, sekcja 3");
  }
  // o: { site, plat, pkg (nazwa albo znacznik), points, price ("800 zł" albo znacznik), days, acceptDays, status, fix, guar (linia albo ""), license }
  // Brakujące wartości przychodzą jako znaczniki ⟦…⟧. Nic nie jest ucinane: za długi tekst blokuje kopiowanie.
  function describePkg(o) {
    const flags = [];
    const points = o.points.map(x => { const r = cleanRefs(x); if (r.suspect) flags.push(r.text); return r.text; });
    const terms = [
      `Cena: ${o.price} brutto, w całości z góry przez Useme.`,
      `Termin: ${o.days} dni roboczych od zabezpieczenia kwoty w Useme i otrzymania dostępów (oba warunki).`,
      o.guar,
      `Na uwagi do podglądu Zamawiający ma ${o.acceptDays} dni robocze. Czas oczekiwania na uwagi i akceptację nie wlicza się do terminu.`,
      `Informacja o postępach co ${o.status} godzin. Poprawki w ramach zakresu przez ${o.fix} dni od publikacji.`,
      "Dostęp: osobne konto w panelu sklepu z potrzebnymi uprawnieniami, bez haseł Zamawiającego.",
      "Oddanie: po publikacji raport w Useme (data, adres, zakres, opis, zrzuty przed i po), pliki wynikowe i kod, bez danych dostępowych i danych kupujących.",
      o.license,
    ].filter(Boolean);
    const body = [
      `Przedmiot: zmiany na karcie produktu w sklepie ${bareUrl(o.site) || M("adres sklepu")} (${o.plat}), pakiet ${o.pkg}. Obejmują wspólny szablon kart dla wszystkich produktów, bez osobnej przeróbki każdej karty.`,
      "Zakres (w granicach możliwości platformy):\n" + bullets(points) + "\nElementy wymagające danych lub materiałów Zamawiającego wchodzą po ich dostarczeniu. Materiały muszą być prawdziwe i z prawem do użycia.",
      "Poza zakresem: inne podstrony, migracja i zmiana szablonu ponad zakres, SEO, zdjęcia, filmy, masowe opisy, treści niezwiązane ze zmianami, integracje (CRM, ERP, mailing, rezerwacje) bez osobnej wyceny, reklamy, utrzymanie po okresie poprawek, logika koszyka, checkoutu i płatności.",
      terms.join("\n"),
    ].join("\n\n");
    return { body, flags };
  }
  const USEME_LIMIT = 2048;
  const countChars = t => [...String(t || "")].length;

  // ---------- przeszkody zależne od czynności ----------
  const ACTIONS = {
    offer: "Mail startowy (oferta)", opis: "Opis do Useme",
    contract: "Gotowość do umowy w Useme", report: "Raport oddania", access: "Nadanie dostępu", start: "Rozpoczęcie prac", status: "Status prac", accept: "Projekt do akceptacji",
    handover: "Przekazanie do odbioru w Useme", final: "Publikacja i odbiór", paid: "Potwierdzenie rozliczenia",
  };
  const GROUPS = {
    offer: ["contact", "pkg", "price", "term", "scope", "guar", "agreeW", "growth", "text"],
    opis: ["pkg", "price", "term", "scope", "guar", "licVar", "growth", "flags", "desc", "text"],
    contract: ["contact", "pkg", "price", "term", "scope", "guar", "lic", "growth", "flags", "client", "agree", "termForm"],
    access: ["contact", "term", "signed", "hasAccess", "termDate", "text"],
    start: ["access", "secured", "startDate", "termDate", "text"],
    status: ["text"], accept: ["text"],
    report: ["pub", "url", "report"],
    handover: ["pub", "url", "handlist", "termDate"],
    final: ["pub", "handed", "termDate", "text"],
    paid: ["paid", "accReminder", "text"],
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
    if (f.cTestRec === true)
      B("cTestRec", "Rekord testowy", "To zlecenie jest oznaczone jako rekord testowy. Wyłączenie trybu TEST nie robi z niego prawdziwego: dla prawdziwego klienta utwórz nowe zlecenie.");
    if (G.has("contact") && !mailOk(f.cMail)) B("cMail", "E-mail klienta", "Brak poprawnego e-maila klienta.");
    if (G.has("price")) {
      if (!S.price) B(cTotal(f.dTotal) > 0 ? "dBasis" : "dTotal", "Cena", cTotal(f.dTotal) > 0 ? "Wybierz, czy uzgodniona kwota jest netto czy brutto." : "Kwota zlecenia jest pusta albo niepoprawna.");
      else if (str(f.uUsemeGross) && cTotal(f.uUsemeGross) !== S.price.gross)
        B("uUsemeGross", "Cena w Useme", `Kwota brutto z Useme (${money(cTotal(f.uUsemeGross))}) różni się od wyliczonej (${money(S.price.gross)}).`);
    }
    if (G.has("pkg")) {
      if (!pkgOf(f.dPkg)) B("dPkg", "Pakiet", "Nie wybrano pakietu. Pakiet ustawia cenę i zakres w mailach, opisie do Useme i raporcie.");
      else if (S.scopePkg !== f.dPkg) W("scopeList", "Zakres", `Zakres w zleceniu nie pochodzi z pakietu ${PACKAGES[f.dPkg].name}. Wybierz pakiet ponownie albo sprawdź punkty zakresu.`);
    }
    if (G.has("term") && !(parseInt(f.dDays) > 0)) B("dDays", "Termin", "Brak terminu realizacji w dniach roboczych.");
    // „scope”: Useme bez komponentów (20.12.2026), więc nic tu nie wymaga ich zaznaczania
    if (G.has("flags")) (S.flags || []).forEach(x => B("scopeList", "Odwołanie do umowy", "W tekście zakresu jest odwołanie do własnej umowy: „" + String(x).slice(0, 90) + "”."));
    if (G.has("guar") && f.uGuarOn === true)
      guaranteeMissing(f).forEach(([fl, what]) => B(fl, "Gwarancja", "Gwarancja jest obiecana, ale nie ustalono: " + what + "."));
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
        if (!str(f.cNip)) B("cNip", "NIP", "Firma z Polski: brak NIP. Uzupełnij go z regulaminu sklepu (dane sprzedawcy).");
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

  root.USEME = { RATE, RULES_URL, vat, money, nipOk, mailOk, cleanRefs, collisions, resolved, guaranteeMissing, guaranteeText, guaranteeMail, guaranteeOpis, delayInfo,
    holidays, isWorkday, addWorkdays, lastStartFor, workdaysBetween, PACKAGES, PKG_COMMON, pkgOf, pkgItems,
    licenseMissing, licenseText, licenseShort, licenseOpis, guaranteeShort, ACCESS, GUIDES, guideFor, accessText, accessMessage, ACCESS_CTA, signed, stage, terms, startOf, describePkg, bareUrl, USEME_LIMIT, countChars, ACTIONS, FORM_CHECKS, HANDLIST, obstacles, scanFinal, sendKey };
})(globalThis);
