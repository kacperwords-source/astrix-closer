import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyAccessJwt, emailAllowed, encryptText, decryptText, buildMime, validDay, formatNumber, validId,
  bytesToB64url, bytesToB64, b64urlToBytes } from "../worker/lib.js";

const enc = new TextEncoder();
const ISS = "https://zespol-testowy.cloudflareaccess.com", AUD = "aud-testowy-123";

async function keyPair(kid) {
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.publicKey);
  return { priv: kp.privateKey, jwk: { kid, kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256" } };
}
async function sign(priv, kid, payload, alg = "RS256") {
  const h = bytesToB64url(enc.encode(JSON.stringify({ alg, kid, typ: "JWT" })));
  const p = bytesToB64url(enc.encode(JSON.stringify(payload)));
  const s = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", priv, enc.encode(h + "." + p)));
  return h + "." + p + "." + bytesToB64url(s);
}
const now = Date.now(), t = Math.floor(now / 1000);
const good = { iss: ISS, aud: [AUD], email: "Test@Example.com", exp: t + 3600, nbf: t - 10, iat: t - 10 };

test("token Access: poprawny przechodzi, e-mail małymi literami", async () => {
  const k = await keyPair("k1");
  const tok = await sign(k.priv, "k1", good);
  assert.equal(await verifyAccessJwt(tok, { keys: [k.jwk], issuer: ISS, audience: AUD, now }), "test@example.com");
});

test("token Access: odrzuca podróbki i złe pola", async () => {
  const k = await keyPair("k1"), obcy = await keyPair("k1");
  const opts = { keys: [k.jwk], issuer: ISS, audience: AUD, now };
  const cases = {
    "zły podpis": await sign(obcy.priv, "k1", good),
    "zła aplikacja": await sign(k.priv, "k1", { ...good, aud: ["inna"] }),
    "zły wystawca": await sign(k.priv, "k1", { ...good, iss: "https://obcy.cloudflareaccess.com" }),
    "token wygasł": await sign(k.priv, "k1", { ...good, exp: t - 3600 }),
    "nieznany klucz": await sign(k.priv, "k2", good),
    "brak e-maila w tokenie": await sign(k.priv, "k1", { ...good, email: undefined }),
  };
  for (const [msg, tok] of Object.entries(cases))
    await assert.rejects(verifyAccessJwt(tok, opts), new RegExp(msg), msg);
  // alg "none" i zmieniona treść
  const [h, p, s] = (await sign(k.priv, "k1", good)).split(".");
  const none = bytesToB64url(enc.encode(JSON.stringify({ alg: "none", kid: "k1" })));
  await assert.rejects(verifyAccessJwt(none + "." + p + ".", opts), /zły algorytm/);
  const inny = bytesToB64url(enc.encode(JSON.stringify({ ...good, email: "atak@example.com" })));
  await assert.rejects(verifyAccessJwt(h + "." + inny + "." + s, opts), /zły podpis/);
  await assert.rejects(verifyAccessJwt(null, opts), /brak tokenu/);
});

test("lista dozwolonych adresów", () => {
  assert.equal(emailAllowed("a@x.pl", " A@x.pl , b@y.pl"), true);
  assert.equal(emailAllowed("c@x.pl", "a@x.pl"), false);
  assert.equal(emailAllowed("a@x.pl", ""), false);
});

test("szyfrowanie tokenu: tam i z powrotem, zły klucz nie odszyfruje", async () => {
  const key = bytesToB64(crypto.getRandomValues(new Uint8Array(32)));
  const other = bytesToB64(crypto.getRandomValues(new Uint8Array(32)));
  const blob = await encryptText("1//refresh-testowy", key);
  assert.equal(await decryptText(blob, key), "1//refresh-testowy");
  await assert.rejects(decryptText(blob, other));
  await assert.rejects(encryptText("x", "krotki"), /32 bajty/);
});

test("MIME: polskie znaki, załączniki, brak wstrzyknięcia nagłówków", () => {
  const pdf = bytesToB64(enc.encode("%PDF-1.3 test"));
  const raw = buildMime({ to: "anna@example.com", subject: "[TEST] Butik Łuna, umowa\r\nBcc: zly@example.com",
    body: "Hej Aniu,\nw załączniku umowa.", boundary: "GRANICA",
    attachments: [{ name: "Umowa_Butik_Luna.pdf", type: "application/pdf", b64: pdf }, { name: "Załącznik ł.pdf", type: "application/pdf", b64: pdf }] });
  assert.match(raw, /^To: anna@example.com\r\n/);
  assert.doesNotMatch(raw, /^Bcc:/m);
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
  const subj = raw.match(/Subject: =\?UTF-8\?B\?(.*?)\?=/)[1];
  assert.equal(new TextDecoder().decode(b64urlToBytes(subj)), "[TEST] Butik Łuna, umowa Bcc: zly@example.com");
  assert.match(raw, /filename="Umowa_Butik_Luna.pdf"/);
  assert.match(raw, /filename\*=UTF-8''Za%C5%82%C4%85cznik%20%C5%82.pdf/);
  assert.match(raw, /--GRANICA--\r\n$/);
  const body = raw.split("--GRANICA")[1].split("\r\n\r\n")[1].replace(/\r\n/g, "");
  assert.equal(new TextDecoder().decode(b64urlToBytes(body)), "Hej Aniu,\r\nw załączniku umowa.");
  assert.throws(() => buildMime({ to: "a@b.pl\r\nBcc: x@y.pl", subject: "x" }), /zły adres/);
  assert.throws(() => buildMime({ to: "a@b.pl", subject: "x", attachments: [{ name: "a.pdf", b64: "**\r\nX: y" }] }), /zły załącznik/);
});

test("numeracja i walidacja", () => {
  assert.equal(formatNumber("20261215", 3), "AW/20261215/03");
  assert.equal(formatNumber("20261215", 120), "AW/20261215/120");
  assert.equal(validDay("20261215"), true);
  assert.equal(validDay("20260230"), false);
  assert.equal(validDay("2026-12-15"), false);
  assert.equal(validId("c_8f2b1c9d0e"), true);
  assert.equal(validId("../../etc"), false);
});

import { replyPlan, searchQueries, addrOf } from "../worker/lib.js";
const hh = o => ({ payload: { headers: Object.entries(o).map(([name, value]) => ({ name, value })) } });
test("odpowiedź: Reply-To klienta, ostatnia wiadomość od nas, szkice pomijane", () => {
  const acc = "b@astrix-test.pl";
  const t1 = { messages: [
    hh({ From: acc, To: "anna@butik-test.pl", Subject: "Oferta", "Message-ID": "<1@a>" }),
    hh({ From: "Anna <anna@butik-test.pl>", "Reply-To": "zamowienia@butik-test.pl", To: acc, Subject: "RE: Oferta", "Message-ID": "<2@b>", References: "<1@a>" }),
  ] };
  assert.deepEqual(replyPlan(t1, acc), { to: "zamowienia@butik-test.pl", inReplyTo: "<2@b>", references: ["<1@a>", "<2@b>"], subject: "RE: Oferta" });
  const t2 = { messages: [
    hh({ From: acc, To: "Anna <anna@butik-test.pl>", Subject: "Oferta", "Message-ID": "<1@a>" }),
    { ...hh({ From: acc, To: "anna@butik-test.pl", Subject: "Re: Oferta", "Message-ID": "<s@a>" }), labelIds: ["DRAFT"] },
  ] };
  assert.deepEqual(replyPlan(t2, acc), { to: "anna@butik-test.pl", inReplyTo: "<1@a>", references: ["<1@a>"], subject: "Re: Oferta" });
  assert.throws(() => replyPlan({ messages: [hh({ From: acc, To: acc, Subject: "x", "Message-ID": "<1@a>" })] }, acc), /adresu klienta/);
});
test("zapytania wyszukiwania i adresy", () => {
  assert.equal(searchQueries("Anna@Butik-Test.pl").length, 2);
  assert.equal(searchQueries("ktos@wp.pl").length, 1);
  assert.throws(() => searchQueries('x" OR in:anywhere'), /zły adres/);
  assert.equal(addrOf("Anna Nowak <ANNA@x.pl>"), "anna@x.pl");
  assert.equal(addrOf("a@x.pl, b@y.pl"), null);
});
