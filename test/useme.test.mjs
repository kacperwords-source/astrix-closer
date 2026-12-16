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
    guar: "100 zł mniej za każdy dzień opóźnienia z winy wykonawcy.", status: 48, fix: 14, license: U.LICENSE_DRAFT });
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
