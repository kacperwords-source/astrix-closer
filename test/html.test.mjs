// Pola formularza nie mogą być odtwarzane przez przeglądarkę po kolejności (20.12.2026: po dodaniu jednego pola
// przeglądarka wpisała w kolejne pola wartości z poprzednich, a aplikacja je zapisała).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("każde pole formularza ma name i autocomplete=off", () => {
  const tags = html.match(/<(input|select|textarea)\b[^>]*\bclass="f[ "][^>]*>/g) || [];
  assert.ok(tags.length > 100, "za mało pól: " + tags.length);
  const bad = tags.filter(t => !/\bautocomplete="off"/.test(t) || !/\bname="/.test(t));
  assert.deepEqual(bad, []);
});

test("pola tworzone w skrypcie też mają autocomplete=off", () => {
  const made = html.match(/createElement\("(input|textarea)"\)[^;]*;[^\n]*/g) || [];
  const bad = made.filter(l => !/autocomplete="off"/.test(l) && !/document\.body\.appendChild/.test(l));
  assert.deepEqual(bad, []);
});

test("wersja strony i minimalna wersja serwera są zgodne", () => {
  const app = Number((html.match(/const APP_VER=(\d+)/) || [])[1]);
  const min = Number((readFileSync(new URL("../worker/index.js", import.meta.url), "utf8").match(/const MIN_APP = (\d+)/) || [])[1]);
  assert.ok(app >= 4 && app === min, `APP_VER ${app}, MIN_APP ${min}`);
});

test("nigdzie nie ma GTM poza usuwaniem go ze starych zapisów", () => {
  const src = html + readFileSync(new URL("../useme.js", import.meta.url), "utf8");
  const bad = src.split("\n").filter(l => /gtm|tag manager/i.test(l) && !/noGtm|\.replace\(" lub przez|bazie zostaje bez zmian/.test(l));
  assert.deepEqual(bad, []);
  assert.doesNotMatch(src, /cImpl|accessWhat/);
});

test("mail startowy Useme: jedno CTA z potwierdzeniem warunków", () => {
  assert.match(html, /const cta=USEME\.startCta\(fv\(\)\);/);
  assert.doesNotMatch(html, /Po otrzymaniu dostępu zakładam|Brakujące dane/);
  // umowa, potem dostęp, potem płatność, potem prace; „Realizacja w toku” pilnowana jak mail o starcie
  const at = k => html.indexOf('["' + k + '"');
  assert.ok(at("u_sent") < at("u_contract") && at("u_contract") < at("u_access") && at("u_access") < at("u_secured") && at("u_secured") < at("u_work"));
  assert.match(html, /CHK_GUARD=\{[^}]*u_work:"start"/);
  // zapowiedź instrukcji dostępu przed wpłatą, mail o dostępie zna etap płatności
  assert.ok(html.indexOf("Po zawarciu umowy wyślę Ci krótką instrukcję") < html.indexOf("Po wpłacie Useme zabezpiecza całą kwotę"));
  assert.match(html, /accessMessage\(\{secured:!!ST\.chk\.u_secured,/);
  assert.doesNotMatch(html, /Gdy płatność będzie zabezpieczona, wyślę|zlecenie i wpłata w Useme, (potem )?dostęp/);
});

test("raport oddania nie czeka na listę przekazania, a etapy pilnują właściwych czynności", () => {
  assert.match(html, /raport:"report"/);
  assert.match(html, /CHK_GUARD=\{u_sent:"contract",u_work:"start",u_handover:"handover"\}/);
});

test("Useme na telefonie: otwieranie bez zastępowania apki, dane do kopiowania, zapis stanu przy przełączaniu", () => {
  assert.match(html, /href="\$\{USEME_URL\}" target="_blank" rel="noopener">↗️ Otwórz Useme/);
  assert.match(html, /x-safari-\$\{USEME_URL\}/);
  assert.match(html, /copyText\(USEME_URL\)/);
  for (const k of ["mail", "nip", "net", "gross", "days", "lic"]) assert.ok(html.includes("copyU('" + k + "')"), k);
  assert.ok(html.includes("copyK('useme','title')") && html.includes("copyK('useme','body')"), "tytuł i opis z blokadami jak dotąd");
  assert.match(html, /visibilitychange",\(\)=>\{if\(document\.visibilityState==="hidden"\)onHide\(\);\}\)/);
  assert.match(html, /addEventListener\("pagehide",onHide\)/);
  assert.match(html, /u\.id!==ST\.id/, "widok wraca tylko dla tego samego klienta");
});
test("opis do Useme: licznik, edycja, pełna wersja i edytowalne podpowiedzi formularza", () => {
  for (const [id, val] of [["uFCat", "Strony internetowe"], ["uFKind", "Stworzenie strony od zera lub poprawki w kodzie strony"], ["uFTitle", "Zmodernizowanie strony"], ["uFNote", "Karta produktu sklepu {MARKA}"]])
    assert.match(html, new RegExp(`<input name="${id}" autocomplete="off" class="f cl" id="${id}" value="${val.replace(/[{}]/g, "\\$&")}">`), id);
  assert.match(html, /<textarea name="uDescEdit" autocomplete="off" class="f cl" id="uDescEdit"/);
  // limit obowiązuje także w trybie TEST: sprawdzany przed blokadami
  assert.match(html, /function copyK\(k,part\)\{if\(k==="useme"&&part==="body"&&CUR\.useme\.len>USEME\.USEME_LIMIT\)\{alert\(/);
  assert.match(html, /Pełna wersja opisu \(\$\{r\.fullLen\} znaków/);
  assert.match(html, /descCount\(/);
  assert.match(html, /function descEdit\(\)\{const ta=\$\("uDescEdit"\);if\(ta\.value\.trim\(\)&&!confirm\(/, "edycja nie nadpisuje bez potwierdzenia");
  assert.match(html, /function descReset\(\)\{if\(\$\("uDescEdit"\)\.value\.trim\(\)&&!confirm\(/);
});
test("blokady finalizacji w każdym wyjściu: kopiowanie, udostępnianie, szkic, pakiet, PDF i druk", () => {
  const body = n => { const i = html.indexOf("function " + n + "("); assert.ok(i > 0, n); return html.slice(i, html.indexOf("\n}", i)); };
  for (const n of ["shareK", "mailDraft", "gmailDraftPak", "prepOpen", "sharePak", "pdfBlocked"]) assert.match(body(n).slice(0, 500), /blockNow\(/, n);
  assert.match(html, /function copyK\(k,part\)\{[^\n]*\n\s*const b=blockNow\(k,data\(\)\);if\(b\)/);
  for (const n of ["sharePdf", "downloadK", "printK"]) assert.match(body(n).slice(0, 120), /if\(pdfBlocked\(k,/, n);
});
test("CTA końcowe tylko w Useme, okres poprawek bez związku z wypłatą", () => {
  assert.match(html, /const cta=d\.useme\?"\\n\\nJeśli wszystko jest w porządku, odpisz: Akceptuję projekt i wyrażam zgodę na publikację\."/);
  assert.equal(html.split("Potwierdź proszę wykonanie prac w wiadomości otrzymanej od Useme.").length, 2);
  assert.match(html, /fixEnd:v\("ePub"\)\?addDays\(v\("ePub"\),g\.fix\):""/);
  assert.doesNotMatch(html, /CHK_GUARD=\{[^}]*u_(fixdone|paid)/);
});
