// Tryb Useme: kwoty, opis zlecenia, sprzeczności zakresu. Czyste funkcje, bez sieci.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = vm.createContext({});
vm.runInContext(readFileSync(new URL("../useme.js", import.meta.url), "utf8"), ctx);
const U = ctx.USEME;

test("VAT: 1600 netto i 1600 brutto, grosze bez zmiany podstawy", () => {
  assert.deepEqual({ ...U.vat(160000, "netto") }, { net: 160000, vat: 36800, gross: 196800, basis: "netto", rate: 23 });
  assert.deepEqual({ ...U.vat(160000, "brutto") }, { net: 130081, vat: 29919, gross: 160000, basis: "brutto", rate: 23 });
  assert.equal(U.money(130081), "1300,81 zł");
  assert.equal(U.money(196800), "1968 zł");
  // suma zawsze się zgadza
  for (const a of [1, 99, 12345, 99999, 123457]) for (const b of ["netto", "brutto"]) { const r = U.vat(a, b); assert.equal(r.net + r.vat, r.gross); }
});

test("VAT: brak podstawy, zero, ujemne i ułamki nie dają kwoty", () => {
  assert.equal(U.vat(160000, ""), null);
  assert.equal(U.vat(0, "netto"), null);
  assert.equal(U.vat(-100, "brutto"), null);
  assert.equal(U.vat(10.5, "netto"), null);
});

test("odwołania do umowy: znany zwrot zamieniony, nietypowy do sprawdzenia", () => {
  const a = U.cleanRefs("Wdrożenie komponentów CRO, zgodnie z listą komponentów w Załączniku nr 1.");
  assert.equal(a.text, "Wdrożenie komponentów CRO, zgodnie z poniższą listą uzgodnionych komponentów.");
  assert.equal(a.suspect, false);
  assert.equal(U.cleanRefs("Zgodnie z §3 umowy klient dostarcza zdjęcia.").suspect, true);
  assert.equal(U.cleanRefs("Pasek darmowej dostawy").suspect, false);
});

test("sprzeczności zakresu i komponentów", () => {
  const s = (...on) => ["s1", "s2", "s3", "s4"].map(id => ({ id, on: on.includes(id) }));
  const k = (...on) => ["K1", "K3", "K4", "K13"].map(id => ({ id, on: on.includes(id) }));
  assert.equal(U.collisions(s("s1", "s2", "s3", "s4"), k("K1", "K3", "K4")).length, 0);
  assert.match(U.collisions(s("s2", "s3"), k("K1")).join(" "), /K3/);
  assert.match(U.collisions(s("s2"), k("K3")).join(" "), /rozmiarówce/);
  assert.match(U.collisions(s("s2", "s4"), k("K1")).join(" "), /opinii/);
  assert.match(U.collisions(s("s2"), k()).join(" "), /żaden komponent/);
});

test("ustalenia: rozstrzygnięte tylko z treścią, źródłem i datą albo wyjątkiem przy zleceniu", () => {
  assert.equal(U.resolved({ st: "open", txt: "x", src: "y", date: "2026-12-16" }), false);
  assert.equal(U.resolved({ st: "ok", txt: "15 lat", src: "", date: "2026-12-16" }), false);
  assert.equal(U.resolved({ st: "ok", txt: "15 lat", src: "konsultant Useme", date: "2026-12-16" }), true);
  assert.equal(U.resolved({ st: "na", txt: "nie dotyczy", src: "ustalenie", date: "2026-12-16" }), true);
  assert.equal(U.resolved({ st: "open" }, "Klient zgodził się na 10 lat, wątek 16.12"), true);
});

const OPIS = (extra = {}) => ({ site: "https://www.sklep-test.pl/", plat: "Shoper", pkg: "Komplet", points: U.PACKAGES.komplet.points, price: "800 zł",
  days: 10, acceptDays: 3, status: 48, fix: 14, guar: U.guaranteeOpis({ kGuarPct: "10" }), license: U.licenseOpis({ kLicVar: "std15" }), ...extra });
test("opis do Useme: szablon pakietu dosłownie, bez myślników i odwołań do umowy", () => {
  const r = U.describePkg(OPIS());
  assert.equal(r.body, `Przedmiot: zmiany na karcie produktu w sklepie sklep-test.pl (Shoper), pakiet Komplet. Obejmują wspólny szablon kart dla wszystkich produktów, bez osobnej przeróbki każdej karty.

Zakres (w granicach możliwości platformy):
• Prędkość: lżejsze zdjęcia i szybsze wczytywanie na telefonie, bez gwarancji wyniku testów ani czasu ładowania.
• Konwersja: elementy ułatwiające zakup uzgodnione w planie, pomiar (Google Analytics 4 i/lub Microsoft Clarity).
• Wygląd: czytelniejszy układ, najważniejsze informacje na wierzchu.
• Krótkie teksty potrzebne do zmian i publikacja w sklepie.
Elementy wymagające danych lub materiałów Zamawiającego wchodzą po ich dostarczeniu. Materiały muszą być prawdziwe i z prawem do użycia.

Poza zakresem: inne podstrony, migracja i zmiana szablonu ponad zakres, SEO, zdjęcia, filmy, masowe opisy, treści niezwiązane ze zmianami, integracje (CRM, ERP, mailing, rezerwacje) bez osobnej wyceny, reklamy, utrzymanie po okresie poprawek, logika koszyka, checkoutu i płatności.

Cena: 800 zł brutto, w całości z góry przez Useme.
Termin: 10 dni roboczych od zabezpieczenia kwoty w Useme i otrzymania dostępów (oba warunki).
Za każdy dzień roboczy opóźnienia z winy Wykonawcy: 10% ceny, najwyżej cała cena, przelewem w 7 dni od odbioru.
Na uwagi do podglądu Zamawiający ma 3 dni robocze. Czas oczekiwania na uwagi i akceptację nie wlicza się do terminu.
Informacja o postępach co 48 godzin. Poprawki w ramach zakresu przez 14 dni od publikacji.
Dostęp: osobne konto w panelu sklepu z potrzebnymi uprawnieniami, bez haseł Zamawiającego.
Oddanie: po publikacji raport w Useme (data, adres, zakres, opis, zrzuty przed i po), pliki wynikowe i kod, bez danych dostępowych i danych kupujących.
Prawa: licencja niewyłączna na 15 lat (standard Useme) na korzystanie i modyfikowanie, bez abonamentu. Wykonawca może ponownie używać własnej biblioteki komponentów. Elementy osób trzecich na ich licencjach.`);
  assert.deepEqual([...r.flags], []);
  // bez gwarancji w ofercie linia znika; nietypowe odwołanie do umowy trafia do sprawdzenia, nie jest usuwane
  assert.doesNotMatch(U.describePkg(OPIS({ guar: "" })).body, /opóźnienia/);
  const f = U.describePkg(OPIS({ points: ["Zgodnie z §2 umowy."] }));
  assert.equal(f.flags.length, 1);
  assert.match(f.body, /§2/);
  // licencja: inny okres i własna treść podmieniają tylko linię „Prawa”
  assert.match(U.licenseOpis({ kLicVar: "other", kLicPeriod: "bezterminowo" }), /^Prawa: licencja niewyłączna na okres: bezterminowo, na korzystanie i modyfikowanie, bez abonamentu\./);
  assert.equal(U.licenseOpis({ kLicVar: "std15", xLic: "Licencja wyłączna, 5 lat." }), "Prawa: Licencja wyłączna, 5 lat.");
  assert.match(U.licenseOpis({}), /⟦wariant licencji/);
  // stare warunki kwotowe zostają w swoim brzmieniu
  assert.equal(U.guaranteeOpis({ kGuarMode: "zl", kDelay: "100", kGuarBasis: "brutto", kGuarDay: "robocze", kGuarCap: "none", kGuarHow: "zwrot przelewem" }),
    "Za opóźnienie z winy Wykonawcy: 100 zł brutto za dzień roboczy opóźnienia z mojej winy, bez górnego limitu; rekompensata: zwrot przelewem.");
});

test("pakiety: ceny brutto, punkty ze wspólnym punktem na końcu, każdy opis mieści się w limicie", () => {
  const price = { komplet: 800, sprzedaz: 550, tempo: 300, zakup: 300, wyglad: 250 };
  assert.deepEqual(Object.keys(U.PACKAGES), Object.keys(price));
  for (const [k, p] of Object.entries(U.PACKAGES)) {
    assert.equal(p.price, price[k], k);
    assert.equal(p.points[p.points.length - 1], "Krótkie teksty potrzebne do zmian i publikacja w sklepie.");
    assert.deepEqual(Array.from(U.pkgItems(k), x => x.id), Array.from(p.points, (_, i) => "p" + (i + 1)));
    // adres sklepu 40 znaków, nowa linia liczona podwójnie: nadal w limicie
    const b = U.describePkg(OPIS({ site: "https://www." + "x".repeat(37) + ".pl", pkg: p.name, points: p.points, price: p.price + " zł" })).body;
    const n = U.countChars(b), nl = (b.match(/\n/g) || []).length;
    assert.ok(n + nl <= U.USEME_LIMIT, `${p.name}: ${n} + ${nl}`);
    assert.doesNotMatch(b, /[\u2013\u2014]|⟦|tabel\w* rozmiar|opini/i);
  }
  assert.equal(U.pkgOf("brak"), null);
  assert.deepEqual([...U.pkgItems("")], []);
  assert.equal(U.bareUrl("https://www.Sklep-test.pl/"), "Sklep-test.pl");
});
// ---------- przeszkody zależne od czynności (dane fikcyjne) ----------
const SCOPE = ["s1", "s2", "s3", "s4"].map(id => ({ id, on: ["s1", "s2"].includes(id) }));
const COMP = on => ["K1", "K2", "K3"].map(id => ({ id, on: on.includes(id) }));
// pełne zlecenie: polska firma, pakiet, gwarancja i licencja ustalone, zgoda, dostęp, termin porównany
// warunki kwotowe sprzed pakietów (zlecenia zapisane wcześniej)
const ZL = { kGuarMode: "zl", kDelay: "100", kGuarBasis: "brutto", kGuarDay: "robocze", kGuarCap: "limit", kGuarCapAmt: "500", kGuarHow: "zwrot przelewem w ciągu 7 dni od odbioru" };
const FULL = () => ({
  cKind: "firma_pl", cNip: "1234563218", cName: "Fikcyjna Firma Testowa", cAddr: "ul. Testowa 1, 00-001 Warszawa",
  cMail: "klient@przyklad-test.pl", dPkg: "komplet", dTotal: "800", dBasis: "brutto", dDays: "10", uGuarOn: true, kGuarMode: "pct", kGuarPct: "10",
  kLicVar: "std15", kLicDocs: true, uAgreeDate: "2026-12-17", uAgreeRef: "odpowiedź w wątku testowym", uTermMatch: "ok",
});
const S = (f, extra = {}) => ({ mode: "useme", test: false, f, chk: { u_access: "x" }, scope: SCOPE, comp: COMP(["K1", "K2"]), scopePkg: f.dPkg,
  price: U.vat(80000, f.dBasis), deadline: "", flags: [], texts: {}, notes: [], ...extra });
const REPORT = { cBrand: "Fikcja", cSite: "https://sklep-test.pl", uReportDesc: "Nowa karta produktu.", uFiles: "karta.css\nraport.pdf" };
const blocks = (a, s) => U.obstacles(a, s).filter(x => x.lvl === "block");
const fields = (a, s) => Array.from(blocks(a, s), x => x.field); // tablica z kontekstu testu, nie z vm

test("tryb bezpośredni: funkcja przeszkód nic nie zmienia (działa dotychczasowa kontrola)", () => {
  for (const a of Object.keys(U.ACTIONS)) assert.deepEqual([...U.obstacles(a, { ...S({}), mode: "direct" })], []);
});

test("pełne zlecenie Useme: oferta, opis i gotowość do umowy bez blokad", () => {
  for (const a of ["offer", "opis", "contract"]) assert.deepEqual(fields(a, S(FULL())), [], a);
  for (const a of ["offer", "opis", "contract"]) assert.deepEqual(fields(a, S({ ...FULL(), ...ZL })), [], "warunki kwotowe: " + a);
});

test("pakiet: brak blokuje ofertę, opis i umowę; zakres spoza pakietu ostrzega", () => {
  for (const a of ["offer", "opis", "contract"]) assert.ok(fields(a, S({ ...FULL(), dPkg: "" })).includes("dPkg"), a);
  assert.ok(!fields("access", S({ ...FULL(), dPkg: "" }, { chk: { u_contract: "x" } })).includes("dPkg"));
  const w = U.obstacles("offer", S(FULL(), { scopePkg: "" })).filter(x => x.field === "scopeList");
  assert.equal(w.length, 1); assert.equal(w[0].lvl, "warn");
});

test("brak NIP i otwarta licencja: prośba o dane działa, blokują gotowość firmy i obietnicę licencji", () => {
  const f = { ...FULL(), cNip: "", kLicVar: "", kLicDocs: false };
  assert.ok(fields("contract", S(f)).includes("cNip"));
  assert.match(blocks("contract", S(f)).find(x => x.field === "cNip").why, /z regulaminu sklepu/);
  assert.doesNotMatch(JSON.stringify([...U.obstacles("contract", S(f))]), /Dane do rozliczenia|cDocMail/);
  assert.ok(fields("contract", S(f)).includes("kLicVar"));
  assert.ok(fields("opis", S(f)).includes("kLicVar"), "opis zawiera licencję");
  assert.ok(!fields("opis", S(f)).includes("cNip"), "NIP nie blokuje samego opisu");
  assert.ok(!fields("offer", S(f)).includes("kLicVar") && !fields("offer", S(f)).includes("cNip"), "mail startowy nie obiecuje licencji");
  // brak NIP nie przesądza o statusie: nieustalony rodzaj klienta blokuje osobno, osoba prywatna nie potrzebuje NIP
  assert.ok(fields("contract", S({ ...f, cKind: "" })).includes("cKind"));
  assert.ok(!fields("contract", S({ ...FULL(), cKind: "osoba", cNip: "" })).includes("cNip"));
  // dane wpisane bezpośrednio w Useme nie są wymagane ponownie
  assert.ok(!fields("contract", S({ ...f, uDataInUseme: true })).includes("cNip"));
});

test("licencja: inny okres wymaga okresu i odniesienia do udokumentowanego uzgodnienia; sam status nie wystarcza", () => {
  assert.deepEqual(fields("opis", S({ ...FULL(), kLicVar: "other" })).sort(), ["kLicPeriod", "kLicRef"]);
  assert.deepEqual(fields("opis", S({ ...FULL(), kLicVar: "other", kLicPeriod: "bezterminowo", kLicRef: "mail klienta 17.12" })), []);
  assert.ok(!fields("opis", S({ ...FULL(), kLicDocs: false })).includes("kLicDocs"), "zgodność z formularzem Useme nie blokuje kopiowania opisu");
  assert.ok(fields("contract", S({ ...FULL(), kLicDocs: false })).includes("kLicDocs"), "ale blokuje etap „Zlecenie założone”");
  const t = U.licenseText({ kLicVar: "std15" }) + U.licenseText({ kLicVar: "other", kLicPeriod: "bezterminowo" });
  assert.match(t, /15 lat/); assert.match(t, /bezterminowo/); assert.match(t, /biblioteki/);
  assert.doesNotMatch(t, /nieodwołaln|platform\w* sklepu|bez dodatkowych opłat/i);
  assert.match(U.licenseText({}), /⟦/);
});

test("gwarancja: procent ceny (nowe) i kwota w zł (stare); braki blokują ofertę, nie prośbę o dostęp", () => {
  assert.deepEqual(fields("offer", S({ ...FULL(), kGuarPct: "" })), ["kGuarPct"]);
  assert.equal(U.guaranteeMail({ kGuarPct: "10" }), "za każdy dzień roboczy opóźnienia z mojej winy oddaję 10% ceny, maksymalnie całą cenę. Zwrot przelewam w ciągu 7 dni od odbioru.");
  assert.match(U.guaranteeMail({}), /oddaję ⟦procent ceny/);
  const f = { ...FULL(), ...ZL, kGuarBasis: "", kGuarDay: "", kGuarCap: "", kGuarHow: "" };
  assert.deepEqual(fields("offer", S(f)).sort(), ["kGuarBasis", "kGuarCap", "kGuarDay", "kGuarHow"]);
  assert.deepEqual(fields("access", S(f, { chk: { u_contract: "x" } })), []);
  assert.match(U.guaranteeText(f), /100 zł ⟦brutto czy netto⟧ za każdy dzień ⟦roboczy czy kalendarzowy⟧/);
  assert.equal(U.guaranteeText(ZL), "100 zł brutto za każdy dzień roboczy opóźnienia z mojej winy, łącznie nie więcej niż 500 zł. Rekompensata: zwrot przelewem w ciągu 7 dni od odbioru.");
  assert.equal(U.guaranteeMail(ZL), U.guaranteeText(ZL), "stare zlecenie zachowuje swoje brzmienie");
  assert.equal(U.guaranteeText({ ...ZL, kGuarCap: "none" }).includes("bez górnego limitu"), true);
  assert.deepEqual(fields("offer", S({ ...f, uGuarOn: false })), [], "bez gwarancji w ofercie nie ma czego ustalać");
});

test("dni robocze: weekendy i polskie święta (6.01, Wielkanoc, Boże Ciało, 24.12) pomijane", () => {
  const h = U.holidays(2027);
  for (const d of ["2027-01-01", "2027-01-06", "2027-03-28", "2027-03-29", "2027-05-01", "2027-05-03", "2027-05-16", "2027-05-27", "2027-08-15", "2027-11-01", "2027-11-11", "2027-12-24", "2027-12-25", "2027-12-26"])
    assert.ok(h.has(d), d);
  assert.equal(h.size, 14);
  assert.ok(!U.holidays(2024).has("2024-12-24"), "Wigilia wolna od 2025");
  assert.equal(U.addWorkdays("2027-01-04", 2), "2027-01-07", "pon 4.01 + 2 dni: wt 5.01, 6.01 święto, czw 7.01");
  assert.equal(U.addWorkdays("2027-01-05", 10), "2027-01-20");
  assert.equal(U.workdaysBetween("2027-01-05", "2027-01-08"), 2, "6.01 się nie liczy");
  assert.equal(U.workdaysBetween("2027-01-08", "2027-01-11"), 1, "weekend się nie liczy");
  assert.equal(U.workdaysBetween("2027-01-08", "2027-01-08"), 0);
  assert.equal(U.lastStartFor("2027-01-20", 10), "2027-01-06", "start w święto 6.01: liczenie od 7.01");
});

test("opóźnienie: tylko czekanie na klienta przesuwa termin, 10% ceny za dzień roboczy, najwyżej cała cena", () => {
  const f = { kGuarPct: "10" }, base = { deadline: "2027-01-20", today: "2027-01-25", gross: 80000, f };
  // dwie rundy: 2 + 1 dzień roboczy czekania, termin 20.01 przesuwa się na 25.01
  const r = U.delayInfo({ ...base, rounds: [{ s: "2027-01-12", r: "2027-01-14" }, { s: "2027-01-18", r: "2027-01-19" }], pub: "2027-01-27" });
  assert.deepEqual([r.wait, r.adjusted, r.late, r.amount], [3, "2027-01-25", 2, 16000]);
  assert.equal(U.delayInfo({ ...base, rounds: [], pub: "2027-01-20" }).late, 0);
  // limit: cała cena
  const cap = U.delayInfo({ ...base, rounds: [], pub: "2027-02-19" });
  assert.equal(cap.amount, 80000); assert.equal(cap.capped, true);
  // runda bez odpowiedzi liczy się do dziś; bez publikacji liczymy na dziś
  const open = U.delayInfo({ ...base, rounds: [{ s: "2027-01-21", r: "" }] });
  assert.deepEqual([open.wait, open.rounds[0].open, open.final], [2, true, false]);
  assert.equal(U.delayInfo({ ...base, rounds: [{ s: "2027-01-21", r: "" }], pub: "2027-01-22" }).wait, 1, "po publikacji czekanie już nie rośnie");
  // stare warunki kwotowe z limitem
  assert.equal(U.delayInfo({ ...base, f: ZL, rounds: [], pub: "2027-02-10" }).amount, 50000);
  assert.equal(U.delayInfo({ today: "2027-01-25", rounds: [{ s: "2027-01-12", r: "2027-01-14" }] }).adjusted, "");
});
test("kolejność etapów: zlecenie bez dostępu, start dopiero po płatności i dostępie, brak raportu nie blokuje oferty, brak wypłaty blokuje potwierdzenie", () => {
  const noAccess = S(FULL(), { chk: {} });
  assert.deepEqual(fields("contract", noAccess), [], "zlecenie w Useme nie czeka na dostęp");
  // start: oba etapy i obie daty; każdy brak osobno blokuje
  const both = { u_secured: "x", u_access: "x" }, dates = { eStart: "2026-12-18", eAccess: "2026-12-22" };
  const st = (chk, f = dates) => blocks("start", S({ ...FULL(), ...f }, { chk }));
  assert.equal(st(both).length, 0);
  assert.match(st({ u_access: "x" })[0].why, /płatność zabezpieczona/);
  assert.match(st({ u_secured: "x" })[0].why, /dostęp do panelu sklepu/);
  assert.equal(st({}).length, 2);
  assert.deepEqual(Array.from(st(both, {}), x => x.field), ["eAccess", "eStart"]);
  // mail z instrukcją dostępu: po zawarciu umowy, bez czekania na płatność
  assert.deepEqual(fields("access", noAccess), ["chkList"]);
  assert.match(blocks("access", noAccess)[0].why, /umowa zawarta/);
  assert.deepEqual(fields("access", S(FULL(), { chk: { u_contract: "x" } })), []);
  // wcześniejsza płatność: mail odblokowany, a brakujący etap umowy tylko przypomniany
  assert.deepEqual(fields("access", S(FULL(), { chk: { u_secured: "x" } })), []);
  // termin liczy się od późniejszej daty, w obu kolejnościach
  assert.equal(U.startOf(dates, both), "2026-12-22");
  assert.equal(U.startOf({ eStart: "2026-12-23", eAccess: "2026-12-22" }, both), "2026-12-23");
  for (const [f, c] of [[dates, { u_secured: "x" }], [dates, { u_access: "x" }], [{ eStart: "2026-12-18" }, both], [{ eAccess: "2026-12-18" }, both]]) assert.equal(U.startOf(f, c), "");
  assert.deepEqual(fields("offer", S(FULL())), [], "raport i checklista nie dotyczą maila startowego");
  assert.ok(fields("handover", S(FULL())).includes("uH1"));
  assert.deepEqual(fields("paid", S({ ...FULL() })).sort(), ["chkList", "uPaidDate"]);
  assert.deepEqual(fields("paid", S({ ...FULL(), uPaidDate: "2027-01-20" }, { chk: { u_paid: "x" } })), []);
  // termin w formularzu Useme: bez porównania albo niezgodny blokuje finalizację
  assert.ok(fields("contract", S({ ...FULL(), uTermMatch: "" })).includes("uTermMatch"));
  assert.match(blocks("contract", S({ ...FULL(), uTermMatch: "diff" })).find(x => x.field === "uTermMatch").why, /nie zgadza/);
});

test("treść finalna: bez TEST, pustych pól, notatek, zaliczek i PDF-ów; rekord testowy nie staje się produkcyjny", () => {
  const t = a => S(FULL(), { texts: { offer: a }, notes: ["notatka wewnętrzna o kliencie"] });
  assert.deepEqual(fields("offer", t("Temat: Butik, start prac\n\nHej,\n\nPakiet Komplet, 800 zł brutto:")), []);
  for (const bad of ["Temat: [TEST] Butik", "Termin [uzupełnij: data]", "zaliczka 800 zł", "W załączniku umowa.pdf", "Uwaga: notatka wewnętrzna o kliencie"])
    assert.ok(blocks("offer", t(bad)).length > 0, bad);
  // w trybie TEST znak TEST jest oczekiwany (blokady są wtedy ostrzeżeniem w aplikacji)
  assert.deepEqual(fields("offer", { ...t("Temat: [TEST] Butik"), test: true }), []);
  assert.ok(fields("offer", S({ ...FULL(), cTestRec: true })).includes("cTestRec"));
  assert.ok(fields("access", S({ ...FULL(), cTestRec: true })).includes("cTestRec"));
  assert.ok(blocks("offer", t("Wdrożenie elementów zwiększających sprzedaż.")).some(x => x.field === "dShort"));
});

test("przeszkody bez powtórzeń i z polem do poprawy", () => {
  const L = U.obstacles("contract", S({ cKind: "" }, { chk: {} }));
  const keys = L.map(x => x.lvl + x.field + x.why);
  assert.equal(new Set(keys).size, keys.length);
  for (const x of L) { assert.ok(["block", "warn"].includes(x.lvl)); assert.equal(typeof x.field, "string"); assert.ok(x.label && x.why); }
});

test("bez zakładek „Dane do rozliczenia”, „Propozycja Useme” i „CTA sprzedażowe”", () => {
  for (const a of ["ask", "prop", "cta"]) assert.equal(U.ACTIONS[a], undefined, a);
  for (const fn of ["askMessage", "startCta", "dataNeeded", "describe", "describeShort"]) assert.equal(U[fn], undefined, fn);
  assert.doesNotMatch(U.licenseText({ kLicVar: "std15" }) + U.guaranteeText(ZL) + U.guaranteeMail({ kGuarPct: "10" }), /[\u2013\u2014]/);
});
test("kwoty: ponowne otwarcie daje te same liczby, w tekście tylko brutto", () => {
  const a = U.vat(80000, "brutto"), b = U.vat(80000, "brutto");
  assert.deepEqual({ ...a }, { ...b });
  assert.equal(U.money(a.net), "650,41 zł");
  const r = U.describePkg(OPIS({ price: U.money(a.gross) }));
  assert.ok(r.body.includes("Cena: 800 zł brutto, w całości z góry przez Useme."));
  assert.doesNotMatch(r.body, /netto|21 dni|zwiększ\w* sprzeda/);
});
test("podgląd do wysyłki: zmiana klienta, wątku, skrzynki albo treści unieważnia go", () => {
  const base = { client: "c_a", account: "a@astrix-test.pl", thread: "t1", to: "k@x-test.pl", subject: "S", body: "B", files: 0 };
  const k = U.sendKey(base);
  for (const ch of [{ client: "c_b" }, { account: "b@astrix-test.pl" }, { thread: "t2" }, { body: "B2" }, { to: "z@x-test.pl" }, { files: 1 }])
    assert.notEqual(U.sendKey({ ...base, ...ch }), k, JSON.stringify(ch));
  assert.equal(U.sendKey({ ...base }), k);
});

test("dane do umowy: polska firma tylko NIP i e-mail, osoba prywatna wszystkie pola wymagane przez Useme", () => {
  const pl = { ...FULL(), cName: "", cAddr: "" };
  assert.deepEqual(fields("contract", S(pl)), [], "nazwę i adres firmy Useme uzupełnia z NIP");
  assert.ok(U.obstacles("contract", S(pl)).some(x => x.lvl === "warn" && /sprawdź dane firmy/.test(x.why)));
  const os = { ...FULL(), cKind: "osoba", cNip: "", cName: "", cAddr: "", cCountry: "" };
  assert.deepEqual(fields("contract", S(os)).sort(), ["cAddr", "cCountry", "cName"]);
  const ok = { ...os, cName: "Anna Fikcyjna", cCountry: "Polska", cAddr: "ul. Fikcyjna 1, 00-001 Warszawa" };
  assert.deepEqual(fields("contract", S(ok)), []);
  assert.ok(U.obstacles("contract", S({ ...ok, cAddr: "Warszawa" })).some(x => x.lvl === "warn" && x.field === "cAddr"));
});

test("rekompensata wpisana z kropką na końcu: w zdaniu jedna kropka", () => {
  const f = { kDelay: "100", kGuarBasis: "brutto", kGuarDay: "robocze", kGuarCap: "none", kGuarHow: "przelew w ciągu 7 dni od odbioru. " };
  const t = U.guaranteeText(f);
  assert.doesNotMatch(t, /\.\./);
  assert.match(t, /Rekompensata: przelew w ciągu 7 dni od odbioru\.$/);
});

test("raport w Useme: zakres bez odwołań do Załącznika nr 1", () => {
  const t = U.cleanRefs("Wdrożenie uzgodnionych komponentów dopasowanych do sklepu, zgodnie z listą komponentów w Załączniku nr 1.");
  assert.doesNotMatch(t.text, /Załącznik/);
  assert.equal(t.suspect, false);
});

test("Useme bez komponentów: brak zaznaczonych komponentów niczego nie blokuje", () => {
  const s = S(FULL(), { comp: COMP([]), scope: ["s1", "s3", "s4"].map(id => ({ id, on: true })) });
  for (const a of ["offer", "opis", "contract"]) assert.deepEqual(fields(a, s), [], a);
});

test("bez błędnego koła: opis bez potwierdzeń z formularza Useme, etap „Zlecenie założone” z nimi, raport bez listy przekazania", () => {
  const f = { ...FULL(), kLicDocs: false, uTermMatch: "" };
  assert.deepEqual(fields("opis", S(f)), [], "sam wariant licencji wystarcza do skopiowania opisu");
  assert.deepEqual(fields("contract", S(f)).sort(), ["kLicDocs", "uTermMatch"]);
  assert.deepEqual([...U.FORM_CHECKS].sort(), ["kLicDocs", "uTermMatch"]);
  // wariant nadal wymagany i kompletny przed kopiowaniem
  assert.deepEqual(fields("opis", S({ ...f, kLicVar: "" })), ["kLicVar"]);
  assert.deepEqual(fields("opis", S({ ...f, kLicVar: "other", kLicPeriod: "", kLicRef: "" })).sort(), ["kLicPeriod", "kLicRef"]);
  // niezgodny termin dalej blokuje etap
  assert.ok(fields("contract", S({ ...FULL(), uTermMatch: "diff" })).includes("uTermMatch"));
  // raport oddania: publikacja i adres; lista przekazania (w tym „Raport zapisany jako PDF”) dopiero przy etapie przekazania
  const r = S({ ...FULL(), ePub: "2027-01-10", uLiveLink: "https://sklep-test.pl/produkt", ...REPORT }, { shots: { before: 1, after: 1 } });
  assert.deepEqual(fields("report", r), []);
  assert.ok(fields("handover", r).includes("uH1"));
  assert.deepEqual(fields("report", S(FULL())).sort(), ["cSite", "ePub", "shotsAfter", "shotsBefore", "uFiles", "uLiveLink", "uReportDesc"]);
});
test("biblioteka instrukcji: Shoper z krokami w formie „wy”, inna platforma bez wymyślonych kroków", () => {
  const o = { days: 10, plat: " shoper ", name: "Jan Testowy", login: "login-test", invite: "jan@astrix-test.pl", hello: "Hej,", sign: "Jan" };
  assert.equal(U.accessMessage({ ...o, secured: false }), `Hej,

dzięki za akceptację umowy w Useme. Żeby zacząć, potrzebuję osobnego konta w panelu sklepu:

1. Zalogujcie się do panelu administracyjnego.
2. Wejdźcie w Ustawienia → Ogólne → Administratorzy sklepu.
3. Kliknijcie „Dodaj administratora”.
4. Wpiszcie: Jan Testowy, login login-test, e-mail jan@astrix-test.pl, rola web developer / grafik.
5. Wybierzcie grupę z uprawnieniami do edycji wyglądu i podpięcia analityki, ustawcie hasło tymczasowe i zapiszcie konto.
6. Po utworzeniu konta prześlijcie mi mailem login i tymczasowe hasło. Zmienię je przy pierwszym logowaniu.

Instrukcja ze zrzutami ekranu:
https://www.shoper.pl/learn/artykul/jak-dodac-konto-administratora-sklepu

Zaczynam, gdy dostęp działa, a Useme potwierdzi zabezpieczenie kwoty. Od tego momentu liczę 10 dni roboczych.

Dacie znać, gdy konto będzie gotowe?

Jan`);
  for (const plat of ["Shopify", "", "constructor"]) {
    const x = U.accessMessage({ ...o, plat });
    assert.match(x, /Żeby zacząć, potrzebuję osobnego konta w panelu sklepu na adres jan@astrix-test\.pl\. Nie wysyłajcie mi swojego loginu ani hasła\./);
    assert.doesNotMatch(x, /\n1\. |Ustawienia/);
  }
  assert.match(U.accessMessage({ ...o, plat: "Shopify", accessLink: "https://instrukcja-test.pl/x" }), /hasła\.\n\nInstrukcja:\nhttps:\/\/instrukcja-test\.pl\/x\n/);
  assert.match(U.accessMessage({ ...o, login: "", name: "" }), /⟦Twoje imię i nazwisko.*⟧[\s\S]*⟦Twój login/);
  const w = (plat, chk = {}) => U.obstacles("access", { mode: "useme", f: { cPlat: plat }, chk, texts: { access: "x" } }).filter(x => x.label === "Instrukcja dostępu");
  assert.equal(w("Shoper").length, 0);
  assert.equal(w("Shopify").length, 1);
  assert.equal(w("Shopify")[0].lvl, "warn");
  assert.equal(w("Shopify", { u_access: "t" }).length, 0);
  for (const g of Object.values(U.GUIDES)) { assert.match(g.url, /^https:\/\/[^?]+$/); assert.match(g.checked, /^\d{2}\.\d{2}\.\d{4}$/); }
});
test("opis do formularza Useme: limit blokuje, nic nie jest ucinane", () => {
  const long = U.describePkg(OPIS({ points: ["x".repeat(2100)] })).body;
  assert.ok(long.includes("x".repeat(2100)) && U.countChars(long) > U.USEME_LIMIT);
  const ob = d => U.obstacles("opis", { mode: "useme", f: { kLicVar: "std15", dPkg: "tempo" }, scopePkg: "tempo", chk: {}, texts: { useme: "x" }, desc: d }).filter(x => x.field === "uDescEdit").map(x => x.lvl).join(",");
  assert.equal(ob({ len: 2049, stale: false }), "block");
  assert.equal(ob({ len: 2048, stale: false }), "");
  assert.equal(ob({ len: 1500, stale: true }), "warn");
  assert.equal(U.countChars("ąę„”😀"), 5);
});
test("„Nadanie dostępu”: treść zależy od płatności, instrukcja ta sama, pytanie na końcu zawsze", () => {
  for (const plat of ["Shoper", "Shopify"]) {
    const o = { days: 10, plat, name: "Jan Testowy", login: "login-test", invite: "jan@astrix-test.pl", hello: "Hej,", sign: "Jan" };
    const before = U.accessMessage({ ...o, secured: false }), after = U.accessMessage({ ...o, secured: true });
    for (const m of [before, after]) {
      assert.ok(m.includes(U.accessText(o)), "instrukcja bez zmian");
      assert.ok(m.startsWith("Hej,\n\ndzięki za akceptację umowy w Useme. "));
      assert.ok(m.endsWith("\n\nDacie znać, gdy konto będzie gotowe?\n\nJan"));
      assert.doesNotMatch(m, /[\u2013\u2014]|⟦|\b(Ty|Tw[óo]j\w*|Ci|Cię)\b/);
      assert.deepEqual([...U.scanFinal(m, {})], []);
    }
    assert.match(before, /Zaczynam, gdy dostęp działa, a Useme potwierdzi zabezpieczenie kwoty\. Od tego momentu liczę 10 dni roboczych\./);
    assert.match(after, /Useme potwierdziło już zabezpieczenie kwoty, więc zaczynam, gdy dostęp działa\. Od tego momentu liczę 10 dni roboczych\./);
    assert.doesNotMatch(after, /potwierdzi zabezpieczenie/);
  }
});
test("przebieg: domyślna kolejność i wcześniejsza płatność, start tylko po obu warunkach", () => {
  const f = { dDays: "10" }, dates = { ...f, eAccess: "2026-12-18", eStart: "2026-12-22" };
  const key = (chk, x = f) => U.stage(x, chk).key;
  assert.equal(key({}), "contract");
  assert.equal(key({ u_contract: "x" }), "access");
  assert.equal(key({ u_contract: "x", u_access: "x" }), "pay");
  assert.equal(key({ u_contract: "x", u_secured: "x" }), "access");
  assert.match(U.stage(f, { u_contract: "x" }).text, /nie czekaj na płatność/);
  assert.match(U.stage(f, { u_contract: "x", u_secured: "x" }).text, /^Płatność zabezpieczona, brakuje dostępu/);
  assert.equal(key({ u_access: "x" }), "contract", "sam dostęp nie zastępuje umowy");
  const all = { u_contract: "x", u_access: "x", u_secured: "x" };
  assert.equal(key(all), "dates");
  assert.equal(key(all, dates), "start");
  // pasek mówi „można zaczynać” dokładnie wtedy, gdy blokady startu znikają
  for (const c of [0, 1, 2, 3, 4, 5, 6, 7]) for (const x of [f, dates]) {
    const chk = {}; if (c & 1) chk.u_contract = "x"; if (c & 2) chk.u_access = "x"; if (c & 4) chk.u_secured = "x";
    assert.equal(key(chk, x) === "start", fields("start", S({ ...FULL(), ...x }, { chk })).length === 0, JSON.stringify([chk, x]));
  }
  const w = U.obstacles("access", S(FULL(), { chk: { u_secured: "x" } })).filter(x => x.label === "Umowa");
  assert.deepEqual(Array.from(w, x => x.lvl), ["warn"]);
});
test("termin obiecany klientowi i termin w Useme: porównanie bez zmiany żadnego z nich", () => {
  const T = o => U.terms({ days: 10, today: "2026-12-22", lastStart: "2026-12-28", promised: "", platform: "", ...o });
  assert.equal(T({}).state, "none");
  assert.equal(T({ promised: "2027-01-11" }).state, "none");
  assert.equal(T({ platform: "2027-01-13" }).state, "wait");
  assert.match(T({ platform: "2027-01-13" }).msg, /najpóźniej 28\.12\.2026/);
  assert.equal(T({ platform: "2027-01-13", today: "2026-12-28" }).state, "wait", "ostatni dzień jeszcze wystarcza");
  assert.equal(T({ platform: "2027-01-13", today: "2026-12-29" }).state, "late");
  const e = T({ platform: "2027-01-08", promised: "2027-01-11" });
  assert.equal(e.state, "earlier");
  assert.match(e.msg, /08\.01\.2027.*obiecanym klientowi \(11\.01\.2027\)/);
  assert.equal(T({ platform: "2027-01-15", promised: "2027-01-11" }).state, "later");
  assert.equal(T({ platform: "2027-01-11", promised: "2027-01-11" }).warn, false);
  // ostrzeżenie przy starcie i przekazaniu, nigdy blokada
  const s = S({ ...FULL(), uPlatformDeadline: "2027-01-08" }, { deadline: "2027-01-11", days: 10, today: "2026-12-22" });
  for (const a of ["start", "handover", "final"]) assert.deepEqual(Array.from(U.obstacles(a, s).filter(x => x.field === "uPlatformDeadline"), x => x.lvl), ["warn"], a);
});
test("raport PDF: każdy brak blokuje osobno, komplet przechodzi, pliki .pdf na liście nie przeszkadzają", () => {
  const f = { ...FULL(), ...REPORT, ePub: "2026-12-20", uLiveLink: "https://sklep-test.pl/produkt" }, x = { shots: { before: 2, after: 1 }, today: "2026-12-22" };
  assert.deepEqual(fields("report", S(f, x)), []);
  for (const k of ["uReportDesc", "uLiveLink", "ePub", "uFiles", "cSite"]) assert.deepEqual(fields("report", S({ ...f, [k]: k === "ePub" ? "" : "  " }, x)), [k], k);
  assert.deepEqual(fields("report", S({ ...f, uLiveLink: "sklep-test" }, x)), ["uLiveLink"]);
  assert.deepEqual(fields("report", S(f, { ...x, shots: { before: 0, after: 1 } })), ["shotsBefore"]);
  assert.deepEqual(fields("report", S(f, { ...x, shots: { before: 1, after: 0 } })), ["shotsAfter"]);
  assert.match(blocks("report", S({ ...f, ePub: "2026-12-23" }, x))[0].why, /z przyszłości/);
  assert.deepEqual(fields("report", S({ ...f, cTestRec: true }, x)), ["cTestRec"]);
  // zrzuty nie są zapisywane, więc po odświeżeniu nie mogą blokować przekazania
  const h = Object.fromEntries(U.HANDLIST.map(([id]) => [id, true]));
  assert.deepEqual(fields("handover", S({ ...f, ...h }, { today: x.today })), []);
});

test("„Nadanie dostępu”: oba warianty w całości (przed płatnością i po niej)", () => {
  const o = { days: 10, plat: "Shoper", name: "Jan Testowy", login: "login-test", invite: "jan@astrix-test.pl", hello: "Hej,", sign: "Jan" };
  const head = `Hej,

dzięki za akceptację umowy w Useme. Żeby zacząć, potrzebuję osobnego konta w panelu sklepu:

1. Zalogujcie się do panelu administracyjnego.
2. Wejdźcie w Ustawienia → Ogólne → Administratorzy sklepu.
3. Kliknijcie „Dodaj administratora”.
4. Wpiszcie: Jan Testowy, login login-test, e-mail jan@astrix-test.pl, rola web developer / grafik.
5. Wybierzcie grupę z uprawnieniami do edycji wyglądu i podpięcia analityki, ustawcie hasło tymczasowe i zapiszcie konto.
6. Po utworzeniu konta prześlijcie mi mailem login i tymczasowe hasło. Zmienię je przy pierwszym logowaniu.

Instrukcja ze zrzutami ekranu:
https://www.shoper.pl/learn/artykul/jak-dodac-konto-administratora-sklepu

`, tail = "\n\nDacie znać, gdy konto będzie gotowe?\n\nJan";
  assert.equal(U.accessMessage({ ...o, secured: false }), head + "Zaczynam, gdy dostęp działa, a Useme potwierdzi zabezpieczenie kwoty. Od tego momentu liczę 10 dni roboczych." + tail);
  assert.equal(U.accessMessage({ ...o, secured: true }), head + "Useme potwierdziło już zabezpieczenie kwoty, więc zaczynam, gdy dostęp działa. Od tego momentu liczę 10 dni roboczych." + tail);
  // brak etapu płatności (undefined) to wariant „przed płatnością”
  assert.equal(U.accessMessage({ ...o }), U.accessMessage({ ...o, secured: false }));
});
