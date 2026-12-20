// Dane firmy ze strony sklepu: fikcyjny sklep, udawane rejestry, bez sieci.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
import { nipValid, regonValid, regonNorm, safeUrl, extractPage, discoverLinks, pickIds, resolve, krsAddress, htmlToText } from "../worker/company.js";
import * as C from "../worker/company.js";

// poprawne sumy kontrolne dla wymyślonych numerów
const mkNip = p => { const w = [6, 5, 7, 2, 3, 4, 5, 6, 7]; for (let x = 0; x < 1000; x++) { const b = String(+p + x).padStart(9, "0");
  const c = w.reduce((a, k, i) => a + k * +b[i], 0) % 11; if (c !== 10) return b + c; } };
const mkRegon = p => { const w = [8, 9, 2, 3, 4, 5, 6, 7]; return p + (w.reduce((a, k, i) => a + k * +p[i], 0) % 11 % 10); };
const SELLER_NIP = mkNip("123456780"), PAY_NIP = mkNip("987654320"), OTHER_NIP = mkNip("555444330");
const REGON = mkRegon("12345678"), KRS = "0000999001";

const fmt = n => n.slice(0, 3) + "-" + n.slice(3, 6) + "-" + n.slice(6, 8) + "-" + n.slice(8);
const HOME = `<html><head><script type="application/ld+json">{"@type":"Organization","name":"Luna"}</script></head><body>
<nav><a href="/pl/i/Kontakt-i-dane-firmy/9">Kontakt i dane firmy</a> <a href="/regulamin-sklepu">Regulamin</a>
<a href="https://obca-domena-test.pl/regulamin">Regulamin innej firmy</a> <a href="/polityka-prywatnosci">Polityka&nbsp;prywatności</a></nav>
<main>Sukienki</main>
<footer><p>Butik Luna Sp. z o.o.</p><p>ul. Testowa 1</p><p>00-950 Warszawa</p><p>NIP Firmy: ${fmt(SELLER_NIP)}</p></footer></body></html>`;
const TERMS = `<html><body><h1>Regulamin</h1>
<p>Sprzedawcą jest Butik Luna Sp. z o.o. z siedzibą w Warszawie, wpisana do rejestru przedsiębiorców Krajowego Rejestru Sądowego pod numerem KRS ${KRS}, NIP ${SELLER_NIP}, REGON ${REGON}.</p>
<p>Płatności obsługuje PayTest S.A. jako operator płatności, wpisana do Krajowego Rejestru Sądowego prowadzonego przez Sąd Rejonowy, NIP: ${PAY_NIP}.</p>
<p>Zwroty prosimy odsyłać na adres magazynu: ul. Magazynowa 5, 05-800 Pruszków.</p></body></html>`;

test("numery: sumy kontrolne i REGON 14-cyfrowy", () => {
  assert.ok(nipValid(SELLER_NIP) && nipValid(fmt(SELLER_NIP)));
  assert.ok(!nipValid("1234567890") && !nipValid("0000000000"));
  assert.ok(regonValid(REGON) && !regonValid("123456789"));
  assert.equal(regonNorm(REGON + "00000"), REGON);
});

test("adres strony: tylko publiczne http(s)", () => {
  assert.equal(safeUrl("sklep-test.pl").href, "https://sklep-test.pl/");
  for (const bad of ["http://localhost/", "http://127.0.0.1/", "http://10.0.0.1/", "http://[::1]/", "file:///etc/passwd",
    "https://user:pass@sklep-test.pl/", "https://sklep-test.pl:8443/", "http://intranet/", "javascript:alert(1)", "http://router.local/"])
    assert.equal(safeUrl(bad), null, bad);
});

test("strona: NIP ze stopki z etykietą „NIP Firmy”, linki tylko z tej witryny", () => {
  const h = extractPage(HOME, "https://butik-test.pl/");
  assert.deepEqual(h.nips.map(x => [x.value, x.where, x.third]), [[SELLER_NIP, "stopka", false]]);
  const links = discoverLinks(HOME, "https://butik-test.pl/");
  assert.ok(links.some(l => l.cat === "kontakt" && l.url === "https://butik-test.pl/pl/i/Kontakt-i-dane-firmy/9" && !l.guess));
  assert.ok(links.some(l => l.cat === "regulamin" && l.url === "https://butik-test.pl/regulamin-sklepu"));
  assert.ok(!links.some(l => l.url.includes("obca-domena-test")));
  assert.match(htmlToText("<p>a&nbsp;b</p><script>x=1</script><p>&oacute;&#261;</p>"), /^a b\nóą$/);
});

test("regulamin: sprzedawca, operator płatności jako obcy, adres zwrotów", () => {
  const h = extractPage(TERMS, "https://butik-test.pl/regulamin-sklepu");
  const byNip = Object.fromEntries(h.nips.map(x => [x.value, x]));
  assert.equal(byNip[SELLER_NIP].third, false);
  assert.equal(byNip[SELLER_NIP].seller, true);
  assert.equal(byNip[PAY_NIP].third, true, "NIP operatora płatności to nie sprzedawca");
  assert.deepEqual(h.krss.map(x => x.value), [KRS]);
  assert.deepEqual(h.regons.map(x => x.value), [REGON]);
  assert.equal(h.addrs.find(a => a.value === "05-800").kind, "zwrot");
  assert.ok(h.names.some(n => n.value === "Butik Luna Sp. z o.o."));
});

const pages = () => [
  { url: "https://butik-test.pl/", cat: "strona główna", hits: extractPage(HOME, "https://butik-test.pl/") },
  { url: "https://butik-test.pl/regulamin-sklepu", cat: "regulamin", hits: extractPage(TERMS, "https://butik-test.pl/regulamin-sklepu") },
];
const MF = { name: "BUTIK LUNA SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ", nip: SELLER_NIP, regon: REGON, krs: KRS, statusVat: "Czynny", workingAddress: "", residenceAddress: "UL. TESTOWA 1, 00-950 WARSZAWA" };
const KRSD = { krs: KRS, name: "BUTIK LUNA SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ", form: "SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ", nip: SELLER_NIP, regon: REGON,
  address: krsAddress({ ulica: "UL. TESTOWA", nrDomu: "1", miejscowosc: "WARSZAWA", kodPocztowy: "00-950", poczta: "WARSZAWA", kraj: "POLSKA" }) };

test("połączenie: pola tylko z rejestrów, adres zwrotów pominięty, źródła widoczne", () => {
  const ids = pickIds(pages());
  assert.equal(ids.nip, SELLER_NIP);
  const r = resolve(pages(), { mf: MF, krs: KRSD }, ids);
  assert.equal(r.fields.cNip.value, SELLER_NIP);
  assert.equal(r.fields.cName.value, KRSD.name);
  assert.equal(r.fields.cRegon.value, REGON);
  assert.equal(r.fields.cAddr.value, "UL. TESTOWA 1, 00-950 WARSZAWA");
  assert.deepEqual(r.fields.cAddr.sources.map(s => s.label), ["KRS (adres siedziby)"]);
  assert.ok(r.fields.cNip.sources.some(s => s.label.startsWith("strona: regulamin")));
  assert.equal(r.info.krs.value, KRS);
  assert.equal(r.info.form.value, "SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ");
  assert.deepEqual(r.conflicts, []);
  assert.ok(r.notes.some(n => n.includes("05-800") && n.includes("Nie jest używany")));
  assert.ok(r.candidates.nips.find(x => x.value === PAY_NIP).third);
});

test("sprzeczności: inna nazwa, inny adres firmy na stronie, KRS innej firmy", () => {
  const p = pages();
  p.push({ url: "https://butik-test.pl/kontakt", cat: "kontakt", hits: extractPage(
    `<p>Dane sprzedawcy: Inna Firma Testowa Sp. z o.o., ul. Stara 2, 31-000 Kraków, NIP ${OTHER_NIP}</p>`, "https://butik-test.pl/kontakt") });
  const r = resolve(p, { mf: { ...MF, name: "BUTIK LUNA" }, krs: KRSD }, pickIds(p));
  const all = r.conflicts.join("\n");
  assert.match(all, /różne NIP-y/);
  assert.match(all, /Nazwa w Białej liście/);
  assert.match(all, /Inna Firma Testowa Sp\. z o\.o\./);
  assert.match(all, /31-000 Kraków/);
  assert.equal(r.fields.cAddr.value, "UL. TESTOWA 1, 00-950 WARSZAWA", "adres ze strony nigdy nie zastępuje rejestru");
  // KRS ze strony należy do innej firmy niż NIP: tych danych nie używamy
  const r2 = resolve(pages(), { mf: null, krs: { ...KRSD, nip: OTHER_NIP, name: "OBCA SPÓŁKA" } }, pickIds(pages()));
  assert.equal(r2.fields.cName, undefined);
  assert.match(r2.conflicts.join(" "), /należy do innej firmy/);
  assert.equal(r2.fields.cNip.verified, false);
  assert.match(r2.notes.join(" "), /CEIDG/);
});

test("brak danych: nic nie zmyślamy", () => {
  const p = [{ url: "https://butik-test.pl/", cat: "strona główna", hits: extractPage("<p>Sukienki, 00-950 Warszawa</p>", "https://butik-test.pl/") }];
  const r = resolve(p, { mf: null, krs: null }, pickIds(p));
  assert.deepEqual(r.fields, {});
  assert.match(r.notes.join(" "), /Nie znalazłem na stronie NIP/);
});

// trasy API z udawaną siecią
let NET;
beforeEach(() => {
  NET = [];
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url); NET.push(u);
    if (u === "https://butik-test.pl/") return new Response("", { status: 301, headers: { location: "https://www.butik-test.pl/" } });
    if (u === "https://www.butik-test.pl/") return new Response(HOME, { headers: { "content-type": "text/html; charset=utf-8", "set-cookie": "s=1; Path=/" } });
    if (u === "https://zly-test.pl/") return new Response("", { status: 302, headers: { location: "http://127.0.0.1/admin" } });
    if (u.startsWith("https://wykazpodatnikowvat.mf.gov.pl/api/search/nip/" + SELLER_NIP)) return Response.json({ result: { subject: MF } });
    if (u.startsWith("https://wykazpodatnikowvat.mf.gov.pl/")) return Response.json({ result: { subject: null } });
    if (u.startsWith("https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/" + KRS + "?rejestr=P"))
      return Response.json({ odpis: { dane: { dzial1: { danePodmiotu: { nazwa: KRSD.name, formaPrawna: KRSD.form, identyfikatory: { nip: SELLER_NIP, regon: REGON + "00000" } },
        siedzibaIAdres: { adres: { ulica: "UL. TESTOWA", nrDomu: "1", miejscowosc: "WARSZAWA", kodPocztowy: "00-950", poczta: "WARSZAWA" } } } } } });
    if (u.startsWith("https://api-krs.ms.gov.pl/")) return new Response("{}", { status: 404 });
    throw new Error("nieoczekiwane zapytanie: " + u);
  };
});
const ENV = { DB: {}, DEV_EMAIL: "test@example.com", ASSETS: { fetch: () => new Response("") } };
const post = (path, body) => new Request("http://localhost:8787" + path, { method: "POST", body: JSON.stringify(body), headers: { "x-astrix": "1", "content-type": "application/json" } });

test("API: strona z przekierowaniem, linki, zakaz adresów wewnętrznych", async () => {
  const r = await (await worker.fetch(post("/api/company/page", { url: "butik-test.pl" }), ENV)).json();
  assert.equal(r.url, "https://www.butik-test.pl/");
  assert.equal(r.html, HOME, "serwer oddaje HTML, analiza jest w przeglądarce (limit procesora)");
  const bad = await (await worker.fetch(post("/api/company/page", { url: "https://zly-test.pl/" }), ENV)).json();
  assert.match(bad.error, /niedozwolony/);
  assert.ok(!NET.some(u => u.includes("127.0.0.1")), "przekierowanie na adres wewnętrzny nie zostało pobrane");
  const loc = await (await worker.fetch(post("/api/company/page", { url: "http://localhost:8787/api/me" }), ENV)).json();
  assert.match(loc.error, /zły adres/);
});

test("API: rejestry, REGON z KRS skrócony, KRS ze strony gdy brak w VAT", async () => {
  const r = await (await worker.fetch(post("/api/company/registry", { nip: SELLER_NIP, krs: KRS }), ENV)).json();
  assert.equal(r.mf.name, MF.name);
  assert.equal(r.krs.regon, REGON);
  assert.equal(r.krs.address, "UL. TESTOWA 1, 00-950 WARSZAWA");
  assert.deepEqual(r.errors, []);
  const r2 = await (await worker.fetch(post("/api/company/registry", { nip: PAY_NIP, krs: KRS }), ENV)).json();
  assert.equal(r2.mf, null);
  assert.equal(r2.krs.nip, SELLER_NIP);
  const res = resolve(pages(), r2, { ...pickIds(pages(), PAY_NIP) });
  assert.equal(res.fields.cName, undefined, "KRS innej firmy niż wybrany NIP nie wypełnia pól");
  assert.equal(res.fields.cNip.verified, false);
  const bad = await (await worker.fetch(post("/api/company/registry", { nip: "../../x", krs: "abc" }), ENV)).json();
  assert.deepEqual(bad, { mf: null, krs: null, errors: [] });
  assert.ok(!NET.some(u => u.includes("..")));
});

// ---------- rejestr domen .pl (dane fikcyjne) ----------
test("rejestr domen: które domeny pytać", () => {
  assert.deepEqual(C.rdapDomains("https://www.sklep-test.com.pl/kontakt"), ["sklep-test.com.pl"]);
  assert.deepEqual(C.rdapDomains("https://sklep.marka-test.pl"), ["sklep.marka-test.pl", "marka-test.pl"]);
  assert.deepEqual(C.rdapDomains("https://marka-test.eu.com"), []);
  assert.deepEqual(C.rdapDomains("nie adres"), []);
});

test("rejestr domen: firma podana, osoba prywatna ukryta", () => {
  const org = { entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "REJESTRATOR TEST"], ["kind", {}, "text", "org"]]] },
    { roles: ["registrant"], vcardArray: ["vcard", [["fn", {}, "text", "Fikcja Test Sp. z o.o."], ["kind", {}, "text", "org"], ["adr", { cc: "PL" }, "text", ["", "", "Testowa 1 ", "Testowo", "", "00-001", ""]]]] }] };
  assert.deepEqual(C.rdapOwner(org, "fikcja-test.pl"), { domain: "fikcja-test.pl", name: "Fikcja Test Sp. z o.o.", address: "Testowa 1, 00-001 Testowo" });
  const priv = { entities: [{ roles: ["registrant"], vcardArray: ["vcard", [["fn", {}, "text", ""], ["kind", {}, "text", "individual"]]] }] };
  assert.deepEqual(C.rdapOwner(priv, "x-test.pl"), { domain: "x-test.pl", hidden: true });
  assert.equal(C.rdapOwner({}, "x-test.pl"), null);
});

test("rejestr domen: 404 przechodzi do domeny nadrzędnej, nic nie jest zgadywane", async () => {
  const asked = [];
  const f = async url => { asked.push(url); return url.endsWith("/sklep.marka-test.pl") ? { status: 404, ok: false } : { status: 200, ok: true, json: async () => ({ entities: [] }) }; };
  assert.equal(await C.domainOwner("https://sklep.marka-test.pl", f), null);
  assert.equal(asked.length, 2);
  assert.equal(await C.domainOwner("https://marka-test.de", f), null);
});

test("jeden wpisany numer: KRS albo NIP", () => {
  assert.deepEqual(C.manualId("0000123456"), { krs: "0000123456" });
  assert.deepEqual(C.manualId("123-456-32-18"), { nip: "1234563218" });
  assert.equal(C.manualId("1234567890"), null); // zła suma kontrolna NIP
  assert.equal(C.manualId("0000000000"), null);
  assert.ok(C.sameName("Fikcja Test Sp. z o.o.", "FIKCJA TEST SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ"));
  assert.ok(!C.sameName("Fikcja Test Sp. z o.o.", "Inna Firma Sp. z o.o."));
});

test("API: błąd 400 z Białej listy jest pokazany, a nie udaje braku firmy", async () => {
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, o) => String(url).startsWith("https://wykazpodatnikowvat.mf.gov.pl/")
    ? Response.json({ code: "WL-test", message: "Przekroczony limit zapytań (test)" }, { status: 400 }) : prev(url, o);
  const r = await (await worker.fetch(post("/api/company/registry", { nip: SELLER_NIP }), ENV)).json();
  assert.equal(r.mf, null);
  assert.match(r.errors.join(" "), /400.*limit/);
});

test("status VAT „Zwolniony” to informacja, nie sprzeczność", () => {
  const ids = { nip: SELLER_NIP, regon: "", krs: "", nips: [], regons: [], krss: [] };
  const r = resolve([], { mf: { ...MF, statusVat: "Zwolniony" }, krs: null }, ids);
  assert.deepEqual(r.conflicts, []);
  assert.match(r.notes.join(" "), /zwolniona z VAT/);
  const w = resolve([], { mf: { ...MF, statusVat: "Niezarejestrowany" }, krs: null }, ids);
  assert.match(w.conflicts.join(" "), /Niezarejestrowany/);
});
