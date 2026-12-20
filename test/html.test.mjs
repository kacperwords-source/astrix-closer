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
