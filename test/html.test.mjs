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

test("mail startowy Useme: pakiet, cena brutto, kolejność kroków; bez zakładek sprzed decyzji", () => {
  assert.doesNotMatch(html, /startCta|askMessage|T_mAsk|T_mProp|data-k="mAsk"|data-k="mProp"|Po otrzymaniu dostępu zakładam|Brakujące dane/);
  assert.match(html, /<div class="grp od"><span>Przed decyzją<\/span><div class="tab" data-k="cta">/, "CTA zostaje tylko w trybie bezpośrednim");
  assert.match(html, /Pakiet \$\{d\.pkgName\}, \$\{d\.priceG\} brutto:/);
  // umowa, potem dostęp, potem płatność, potem prace; „Realizacja w toku” pilnowana jak mail o starcie
  const at = k => html.indexOf('["' + k + '"');
  assert.ok(at("u_sent") < at("u_contract") && at("u_contract") < at("u_access") && at("u_access") < at("u_secured") && at("u_secured") < at("u_work"));
  assert.match(html, /CHK_GUARD=\{[^}]*u_work:"start"/);
  // zapowiedź instrukcji dostępu przed wpłatą, mail o dostępie zna etap płatności
  assert.ok(html.indexOf("Potem wyślę krótką instrukcję, jak dać mi dostęp do sklepu.") < html.indexOf("Oddaję całość do ${d.days} dni roboczych"));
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
  assert.match(html, /USEME\.describePkg\(/);
  assert.match(html, /r\.edited\?'<button class="btn ghost" onclick="descReset\(\)">↩️ Przywróć szablon<\/button>'/, "przycisk w zakładce opisu przy ręcznej edycji");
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
test("maile Useme: „akceptuję” przed publikacją, odbiór w Useme, okres poprawek bez związku z wypłatą", () => {
  assert.equal(html.split("Jeśli wszystko gra, odpiszcie „akceptuję”, a ja opublikuję zmiany.").length, 2);
  assert.equal(html.split("Potwierdzicie odbiór w Useme?").length, 2);
  assert.doesNotMatch(html, /1600|Akceptuję projekt i wyrażam zgodę/);
  assert.match(html, /fixEnd:v\("ePub"\)\?addDays\(v\("ePub"\),g\.fix\):""/);
  assert.doesNotMatch(html, /CHK_GUARD=\{[^}]*u_(fixdone|paid)/);
});
test("migracja: stare zlecenia zostają przy warunkach kwotowych, zakres pakietu zapisany w zleceniu", () => {
  assert.match(html, /if\(el\.id==="kGuarMode"&&legacy\)\{el\.value="zl";filled=true;\}/);
  assert.match(html, /<option value="pct" selected>/);
  assert.match(html, /const pkgSnapshot=k=>\(\{pkg:k,/);
  assert.match(html, /ST\.scope&&ST\.scope\.pkg\?USEME\.pkgItems\(ST\.scope\.pkg\)/);
  assert.match(html, /<input name="uCards" autocomplete="off" class="f cl" id="uCards" type="hidden">/, "dawne pole zostaje w zapisie");
  assert.match(html, /const \{holidays,isWorkday,addWorkdays,lastStartFor,workdaysBetween\}=USEME;/, "jedno źródło dni roboczych");
});

test("mail startowy Useme: linia o instrukcji dostępu zawsze, przed „Oddaję całość”; „Nadanie dostępu” zależy tylko od etapu płatności", () => {
  const i = html.indexOf("function T_mail1("), body = html.slice(i, html.indexOf("function T_mStart(", i));
  const a = body.indexOf('"Potem wyślę krótką instrukcję, jak dać mi dostęp do sklepu."'), b = body.indexOf("`Oddaję całość do ${d.days} dni roboczych");
  assert.ok(a > 0 && a < b, "linia przed „Oddaję całość”");
  assert.doesNotMatch(body, /if\(!ST\.chk\.u_access\)/, "bez warunku: tekst dosłownie ze specyfikacji");
  assert.match(html, /accessMessage\(\{secured:!!ST\.chk\.u_secured,plat:d\.plat,/);
});
