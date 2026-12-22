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

test("opis do Useme: tylko zaznaczone pozycje, edycje, wyłączenia, kwoty, bez odwołań do umowy", () => {
  const r = U.describe({ shop: "Butik Luna", site: "https://butikluna.pl", plat: "Shoper", cards: "szablon karty produktu",
    scope: ["Moja edytowana pozycja zakresu.", "Wdrożenie komponentów, zgodnie z listą komponentów w Załączniku nr 1."],
    comp: ["K1 Sticky CTA."], out: ["optymalizacja SEO"], price: "1600 zł netto (1968 zł brutto)", days: 10,
    guar: "100 zł mniej za każdy dzień opóźnienia z winy wykonawcy.", status: 48, fix: 14, license: "Licencja testowa." });
  assert.equal(r.title, "Przeprojektowanie i wdrożenie karty produktu - Butik Luna");
  for (const s of ["Moja edytowana pozycja zakresu.", "• K1 Sticky CTA.", "• optymalizacja SEO", "Cena: 1600 zł netto (1968 zł brutto). Płatność w całości",
    "na platformie Shoper", "Karty produktów objęte wdrożeniem: szablon karty produktu.", "co 48 godzin", "14 dni poprawek"]) assert.ok(r.body.includes(s), s);
  assert.doesNotMatch(r.body, /Załącznik|§/);
  assert.doesNotMatch(r.body + r.title, /[\u2013\u2014]/);
  assert.deepEqual([...r.flags], []);
  // zlecenie świadomie bez komponentów: bez sekcji
  assert.doesNotMatch(U.describe({ shop: "x", site: "x", plat: "x", cards: "x", scope: [], comp: null, out: [], price: "x", days: 1, guar: "", status: 48, fix: 14, license: "x" }).body, /Uzgodnione komponenty/);
  // nietypowe odwołanie trafia do sprawdzenia, nie jest usuwane
  const f = U.describe({ shop: "x", site: "x", plat: "x", cards: "x", scope: ["Zgodnie z §2 umowy."], comp: null, out: [], price: "x", days: 1, guar: "", status: 48, fix: 14, license: "x" });
  assert.equal(f.flags.length, 1);
  assert.match(f.body, /§2/);
});

// ---------- przeszkody zależne od czynności (dane fikcyjne) ----------
const SCOPE = ["s1", "s2", "s3", "s4"].map(id => ({ id, on: ["s1", "s2"].includes(id) }));
const COMP = on => ["K1", "K2", "K3"].map(id => ({ id, on: on.includes(id) }));
// pełne zlecenie: polska firma, gwarancja i licencja ustalone, zgoda, dostęp, termin porównany
const FULL = () => ({
  cKind: "firma_pl", cNip: "1234563218", cName: "Fikcyjna Firma Testowa", cAddr: "ul. Testowa 1, 00-001 Warszawa",
  cMail: "klient@przyklad-test.pl", cDocMail: "faktury@przyklad-test.pl", uCards: "szablon karty produktu",
  dTotal: "1600", dBasis: "netto", dDays: "10", uGuarOn: true, kDelay: "100", kGuarBasis: "brutto", kGuarDay: "robocze",
  kGuarCap: "limit", kGuarCapAmt: "500", kGuarHow: "zwrot przelewem w ciągu 7 dni od odbioru",
  kLicVar: "std15", kLicDocs: true, uAgreeDate: "2026-12-17", uAgreeRef: "odpowiedź w wątku testowym", uTermMatch: "ok",
});
const S = (f, extra = {}) => ({ mode: "useme", test: false, f, chk: { u_access: "x" }, scope: SCOPE, comp: COMP(["K1", "K2"]),
  price: U.vat(160000, f.dBasis), deadline: "", flags: [], texts: {}, notes: [], ...extra });
const REPORT = { cBrand: "Fikcja", cSite: "https://sklep-test.pl", uReportDesc: "Nowa karta produktu.", uFiles: "karta.css\nraport.pdf" };
const blocks = (a, s) => U.obstacles(a, s).filter(x => x.lvl === "block");
const fields = (a, s) => Array.from(blocks(a, s), x => x.field); // tablica z kontekstu testu, nie z vm

test("tryb bezpośredni: funkcja przeszkód nic nie zmienia (działa dotychczasowa kontrola)", () => {
  for (const a of Object.keys(U.ACTIONS)) assert.deepEqual([...U.obstacles(a, { ...S({}), mode: "direct" })], []);
});

test("pełne zlecenie Useme: oferta, opis i gotowość do umowy bez blokad", () => {
  for (const a of ["ask", "prop", "offer", "opis", "contract"]) assert.deepEqual(fields(a, S(FULL())), [], a);
});

test("brak NIP i otwarta licencja: prośba o dane działa, blokują gotowość firmy i obietnicę licencji", () => {
  const f = { ...FULL(), cNip: "", kLicVar: "", kLicDocs: false };
  assert.deepEqual(fields("ask", S(f)), []);
  assert.ok(fields("contract", S(f)).includes("cNip"));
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

test("gwarancja: obiecana bez ustaleń blokuje ofertę, nie prośbę o dostęp; tekst nie gubi warunków", () => {
  const f = { ...FULL(), kGuarBasis: "", kGuarDay: "", kGuarCap: "", kGuarHow: "" };
  assert.deepEqual(fields("offer", S(f)).sort(), ["kGuarBasis", "kGuarCap", "kGuarDay", "kGuarHow"]);
  assert.deepEqual(fields("ask", S(f)), []);
  assert.match(U.guaranteeText(f), /100 zł ⟦brutto czy netto⟧ za każdy dzień ⟦roboczy czy kalendarzowy⟧/);
  assert.equal(U.guaranteeText(FULL()), "100 zł brutto za każdy dzień roboczy opóźnienia z mojej winy, łącznie nie więcej niż 500 zł. Rekompensata: zwrot przelewem w ciągu 7 dni od odbioru.");
  assert.equal(U.guaranteeText({ ...FULL(), kGuarCap: "none" }).includes("bez górnego limitu"), true);
  assert.deepEqual(fields("offer", S({ ...f, uGuarOn: false })), [], "bez gwarancji w ofercie nie ma czego ustalać");
});

test("kolejność etapów: zlecenie bez dostępu, start dopiero po płatności i dostępie, brak raportu nie blokuje oferty, brak wypłaty blokuje potwierdzenie", () => {
  const noAccess = S(FULL(), { chk: {} });
  assert.deepEqual(fields("ask", noAccess), []);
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
  assert.deepEqual(fields("offer", t("Temat: Butik - optymalizacja\n\nHej,\n\nCena: 1600 zł netto.")), []);
  for (const bad of ["Temat: [TEST] Butik", "Termin [uzupełnij: data]", "zaliczka 800 zł", "W załączniku umowa.pdf", "Uwaga: notatka wewnętrzna o kliencie"])
    assert.ok(blocks("offer", t(bad)).length > 0, bad);
  // w trybie TEST znak TEST jest oczekiwany (blokady są wtedy ostrzeżeniem w aplikacji)
  assert.deepEqual(fields("offer", { ...t("Temat: [TEST] Butik"), test: true }), []);
  assert.ok(fields("offer", S({ ...FULL(), cTestRec: true })).includes("cTestRec"));
  assert.ok(fields("ask", S({ ...FULL(), cTestRec: true })).includes("cTestRec"));
  assert.ok(blocks("offer", t("Wdrożenie elementów zwiększających sprzedaż.")).some(x => x.field === "dShort"));
});

test("przeszkody bez powtórzeń i z polem do poprawy", () => {
  const L = U.obstacles("contract", S({ cKind: "" }, { chk: {} }));
  const keys = L.map(x => x.lvl + x.field + x.why);
  assert.equal(new Set(keys).size, keys.length);
  for (const x of L) { assert.ok(["block", "warn"].includes(x.lvl)); assert.equal(typeof x.field, "string"); assert.ok(x.label && x.why); }
});

test("dane do rozliczenia: potwierdzenie adresu zamiast prośby o nowy, bez pytań o znane dane", () => {
  const o = { f: { cKind: "firma_pl", cNip: "1234563218", cMail: "klient@b-test.pl" }, hello: "Hej,", sign: "Pozdrawiam\nJan" };
  assert.equal(U.askMessage(o).body, "Hej,\n\nCzy adres klient@b-test.pl jest właściwym adresem do rozliczenia przez Useme?\n\nPozdrawiam\nJan");
  assert.match(U.askMessage({ ...o, f: { ...o.f, cNip: "" } }).body, /przez Useme\? Podeślij proszę również NIP firmy\./);
  assert.match(U.askMessage({ ...o, f: { cNip: "1234563218" } }).body, /⟦e-mail klienta/);
  assert.doesNotMatch(U.askMessage({ ...o, f: { ...o.f, cNip: "" } }).body, /dostęp|panel/);
  const prv = U.askMessage({ ...o, f: { cKind: "osoba", cMail: "klient@b-test.pl" } }).body;
  assert.doesNotMatch(prv, /NIP/);
  assert.match(prv, /Podeślij proszę również imię i nazwisko, kraj zamieszkania i adres \(ulica, numer domu, kod pocztowy, miejscowość\)\./);
  assert.match(U.askMessage({ ...o, f: {} }).body, /albo informację, że zamawiasz jako osoba prywatna/);
  assert.match(U.askMessage({ ...o, f: { ...o.f, cDocMail: "a@b-test.pl" } }).body, /⟦nic nie brakuje/);
  assert.match(U.askMessage({ ...o, f: { uDataInUseme: true } }).body, /⟦nic nie brakuje/);
  assert.doesNotMatch(U.licenseText({ kLicVar: "std15" }) + U.guaranteeText(FULL()), /[\u2013\u2014]/);
});

test("kwoty: ponowne otwarcie (ta sama kwota i podstawa) daje te same liczby, mail i opis używają tej samej ceny", () => {
  const a = U.vat(160000, "netto"), b = U.vat(160000, "netto");
  assert.deepEqual({ ...a }, { ...b });
  assert.equal(U.money(U.vat(160000, "brutto").net), "1300,81 zł");
  const price = `${U.money(a.net)} netto (${U.money(a.gross)} brutto)`;
  const r = U.describe({ shop: "x", site: "x", plat: "x", cards: "x", scope: [], comp: null, out: [], price, days: 10, guar: "", status: 48, fix: 14, license: "x", access: U.ACCESS });
  assert.ok(r.body.includes("Cena: 1600 zł netto (1968 zł brutto)."));
  assert.ok(r.body.includes("10 dni roboczych od spełnienia obu warunków: zabezpieczenia płatności przez Useme i otrzymania przez wykonawcę niezbędnych dostępów."));
  assert.ok(r.body.includes("osobny dostęp do panelu sklepu"));
  assert.doesNotMatch(r.body, /21 dni|zwiększ\w* sprzeda/);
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

test("opis do Useme bez sekcji komponentów, gdy comp = null", () => {
  const r = U.describe({ shop: "Sklep", site: "https://sklep.test", plat: "Shoper", cards: "szablon", scope: ["Zakres A"], comp: null,
    out: ["Poza A"], price: "1 zł", days: 10, access: U.ACCESS, guar: "", status: 48, fix: 14, license: "Licencja" });
  assert.doesNotMatch(r.body, /komponent|\bK\d+\b/i);
});

test("CTA maila startowego: warunki i adres w jednym zdaniu, o NIP tylko gdy go brakuje", () => {
  const f = { cNip: "1234563218", cMail: "klient@b-test.pl" };
  assert.equal(U.startCta(f), "Jeśli wszystko się zgadza, potwierdź proszę warunki współpracy i daj znać, czy mogę użyć tego adresu e-mail do rozliczenia przez Useme.");
  assert.equal(U.startCta({ ...f, cDocMail: "a@b-test.pl" }), "Jeśli wszystko się zgadza, potwierdź proszę warunki współpracy w odpowiedzi na tego maila.");
  assert.match(U.startCta({ cKind: "firma_pl" }), /przez Useme\. Podeślij mi proszę również NIP firmy, żebym mógł przygotować umowę\.$/);
  assert.doesNotMatch(U.startCta({ uDataInUseme: true }), /adresu|NIP/);
  assert.doesNotMatch(U.startCta({}), /dostęp|instrukcj|[\u2013\u2014]/);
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
test("biblioteka instrukcji: Shoper z krokami i źródłem, inna platforma bez wymyślonych kroków", () => {
  const o = { days: 10, plat: " shoper ", name: "Jan Testowy", login: "login-test", invite: "jan@astrix-test.pl", hello: "Hej,", sign: "Pozdrawiam\nJan" };
  const b = U.accessMessage({ ...o, secured: true });
  assert.match(b, /^Hej,\n\nUseme potwierdziło zabezpieczenie płatności\. Do rozpoczęcia prac potrzebuję dostępu do panelu sklepu\. Tutaj znajdziesz instrukcję utworzenia dla mnie osobnego konta:\n\n1\. /);
  assert.match(b, /Ustawienia → Ogólne → Administratorzy sklepu/);
  assert.match(b, /Imię i nazwisko: Jan Testowy\n.*Login: login-test\n.*E-mail: jan@astrix-test\.pl\n.*Rola: web developer \/ grafik/);
  assert.match(b, /\n6\. Po utworzeniu konta prześlij mi login oraz tymczasowe hasło\. Zmienię je przy pierwszym logowaniu\.\n/);
  assert.match(b, /jak-dodac-konto-administratora-sklepu\n\nTermin realizacji \(10 dni roboczych\) liczę od otrzymania dostępu\.\n\nDaj mi znać, gdy konto będzie gotowe\.\n\nPozdrawiam/);
  assert.doesNotMatch(b, /utm_|[Zz]aproszeni|⟦|[\u2013\u2014]/);
  for (const plat of ["Shopify", "", "constructor"]) {
    const x = U.accessMessage({ ...o, plat });
    assert.match(x, /Utwórz proszę dla mnie osobne konto na adres jan@astrix-test\.pl\. Nie wysyłaj mi swojego loginu ani hasła\./);
    assert.doesNotMatch(x, /\n1\. |Ustawienia/);
  }
  assert.match(U.accessMessage({ ...o, plat: "Shopify", accessLink: "https://instrukcja-test.pl/x" }), /instrukcję:\nhttps:\/\/instrukcja-test\.pl\/x\n/);
  assert.match(U.accessMessage({ ...o, login: "", name: "" }), /⟦Twoje imię i nazwisko.*⟧[\s\S]*⟦Twój login/);
  const w = (plat, chk = {}) => U.obstacles("access", { mode: "useme", f: { cPlat: plat }, chk, texts: { access: "x" } }).filter(x => x.label === "Instrukcja dostępu");
  assert.equal(w("Shoper").length, 0);
  assert.equal(w("Shopify").length, 1);
  assert.equal(w("Shopify")[0].lvl, "warn");
  assert.equal(w("Shopify", { u_access: "t" }).length, 0);
  for (const g of Object.values(U.GUIDES)) { assert.match(g.url, /^https:\/\/[^?]+$/); assert.match(g.checked, /^\d{2}\.\d{2}\.\d{4}$/); }
});
test("opis do formularza Useme: zwięzły, z każdym warunkiem, bez ucinania; limit blokuje", () => {
  const f = { kDelay: "100", kGuarBasis: "brutto", kGuarDay: "robocze", kGuarCap: "limit", kGuarCapAmt: "500", kGuarHow: "zwrot przelewem w ciągu 7 dni od odbioru.", kLicVar: "std15" };
  const scope = ["Nowa karta: czytelna hierarchia.", "Wdrożenie w panelu sklepu.", "Punkt zmieniony w zleceniu przez Kacpra, z warunkiem testowym XYZ."];
  const o = { site: "https://www.sklep-test.pl/", plat: "Shoper", cards: "karty kategorii Sukienki", scope, out: ["inne podstrony", "SEO"], price: "1300,81 zł netto (1600 zł brutto)",
    days: 10, access: "do panelu sklepu", guar: U.guaranteeText(f), guarShort: U.guaranteeShort(f), status: 48, fix: 14, license: U.licenseText(f), licenseShort: U.licenseShort(f) };
  const b = U.describeShort(o).body;
  for (const re of [/^Przedmiot: .*sklep sklep-test\.pl \(Shoper\), karty: karty kategorii Sukienki\. Rezultat: /, /\nZakres:\n• /, /\nPoza zakresem: inne podstrony; SEO\.\n/,
    /\nCena: 1300,81 zł netto \(1600 zł brutto\), w całości przez Useme przed startem prac\.\n/, /\nTermin: 10 dni roboczych od zabezpieczenia płatności w Useme i otrzymania dostępów\.\n/,
    /\nGwarancje: 100 zł brutto za dzień roboczy opóźnienia z mojej winy, maks\. łącznie 500 zł; rekompensata: zwrot przelewem w ciągu 7 dni od odbioru\. Status co 48 h, poprawki 14 dni od publikacji/,
    /\nDostępy: osobny dostęp do panelu sklepu, bez haseł Zamawiającego\.\n/, /\nOddanie: raport po publikacji .*pliki i kod/, /\nLicencja: niewyłączna, 15 lat \(standard Useme\), .*bez abonamentu.*komponentów.*osób trzecich/])
    assert.match(b, re);
  for (const x of scope) assert.ok(b.includes("• " + x), "punkt w całości: " + x);
  assert.doesNotMatch(b, /[\u2013\u2014]|⟦/);
  assert.ok(U.countChars(b) < U.USEME_LIMIT);
  // inny okres licencji, własna treść licencji, gwarancja bez limitu i dni kalendarzowe
  assert.match(U.licenseShort({ kLicVar: "other", kLicPeriod: "bezterminowo" }), /^niewyłączna, okres: bezterminowo, na korzystanie/);
  assert.equal(U.licenseShort({ kLicVar: "std15", xLic: "Licencja wyłączna, 5 lat." }), "Licencja wyłączna, 5 lat.");
  assert.match(U.describeShort({ ...o, licenseShort: "Licencja wyłączna, 5 lat." }).body, /\nLicencja wyłączna, 5 lat\.$/);
  assert.match(U.licenseShort({}), /⟦wariant licencji/);
  assert.equal(U.guaranteeShort({ ...f, kGuarCap: "none", kGuarDay: "kalendarzowe", kGuarBasis: "netto", kDelay: "50" }),
    "50 zł netto za dzień kalendarzowy opóźnienia z mojej winy, bez górnego limitu; rekompensata: zwrot przelewem w ciągu 7 dni od odbioru.");
  // nic nie jest ucinane: długi opis zostaje cały, a przeszkoda blokuje opis do Useme
  const long = U.describeShort({ ...o, cards: "x".repeat(2100) }).body;
  assert.ok(long.includes("x".repeat(2100)) && U.countChars(long) > U.USEME_LIMIT);
  const ob = d => U.obstacles("opis", { mode: "useme", f: { kLicVar: "std15" }, chk: {}, texts: { useme: "x" }, desc: d }).filter(x => x.field === "uDescEdit").map(x => x.lvl).join(",");
  assert.equal(ob({ len: 2049, stale: false }), "block");
  assert.equal(ob({ len: 2048, stale: false }), "");
  assert.equal(ob({ len: 1500, stale: true }), "warn");
  assert.equal(U.countChars("ąę„”😀"), 5);
});
test("„Nadanie dostępu”: treść zależy od płatności, instrukcja ta sama, CTA zawsze", () => {
  for (const plat of ["Shoper", "Shopify"]) {
    const o = { days: 10, plat, name: "Jan Testowy", login: "login-test", invite: "jan@astrix-test.pl", hello: "Hej,", sign: "Pozdrawiam\nJan" };
    const before = U.accessMessage({ ...o, secured: false }), after = U.accessMessage({ ...o, secured: true });
    for (const m of [before, after]) {
      assert.ok(m.includes(U.accessText(o)), "instrukcja bez zmian");
      assert.ok(m.endsWith("\n\nDaj mi znać, gdy konto będzie gotowe.\n\nPozdrawiam\nJan"));
      assert.doesNotMatch(m, /[\u2013\u2014]|⟦/);
      assert.deepEqual([...U.scanFinal(m, {})], []);
    }
    assert.match(before, /^Hej,\n\nDzięki za akceptację umowy w Useme\. /);
    assert.doesNotMatch(before, /potwierdziło/, "przed płatnością nie twierdzimy, że jest zabezpieczona");
    assert.match(before, /Prace rozpocznę, gdy dostęp będzie działał, a Useme potwierdzi zabezpieczenie płatności\. Termin realizacji \(10 dni roboczych\) liczę od spełnienia obu tych warunków\./);
    assert.match(after, /^Hej,\n\nUseme potwierdziło zabezpieczenie płatności\. /);
    assert.doesNotMatch(after, /akceptację umowy|obu tych warunków/);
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
