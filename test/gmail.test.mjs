// Gmail w Workerze: kilka skrzynek, udawane Google i udawana baza. Nic nie wychodzi do sieci.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker/index.js";
import { bytesToB64, b64urlToBytes } from "../worker/lib.js";

function fakeDb() {
  const kv = new Map(), acc = new Map(), clients = new Map();
  let t = 0;
  return {
    kv, acc, clients,
    prepare(sql) {
      let a = [];
      const api = {
        bind(...x) { a = x; return api; },
        async first() {
          if (sql.startsWith("SELECT v, expires_at FROM kv")) { const r = kv.get(a[0]); return r ? { v: r.v, expires_at: r.e } : null; }
          if (sql.startsWith("SELECT token FROM gmail_accounts")) { const r = acc.get(a[0]); return r ? { token: r.token } : null; }
          if (sql.startsWith("SELECT email FROM gmail_accounts")) return acc.has(a[0]) ? { email: a[0] } : null;
          if (sql.startsWith("SELECT data FROM clients WHERE id")) return clients.has(a[0]) ? { data: clients.get(a[0]) } : null;
          throw new Error("nieobsłużone: " + sql);
        },
        async all() {
          if (sql.startsWith("SELECT email, status, added_at FROM gmail_accounts"))
            return { results: [...acc.entries()].map(([email, r]) => ({ email, status: r.status, added_at: r.added })) };
          throw new Error("nieobsłużone: " + sql);
        },
        async run() {
          if (sql.startsWith("INSERT INTO kv")) kv.set(a[0], { v: a[1], e: a[2] });
          else if (sql.startsWith("DELETE FROM kv")) kv.delete(a[0]);
          else if (sql.startsWith("INSERT INTO gmail_accounts")) acc.set(a[0], { token: a[1], status: "ok", added: acc.get(a[0])?.added ?? ++t });
          else if (sql.startsWith("UPDATE gmail_accounts SET status = 'reconnect'")) acc.get(a[0]).status = "reconnect";
          else if (sql.startsWith("DELETE FROM gmail_accounts")) acc.delete(a[0]);
          else throw new Error("nieobsłużone: " + sql);
          return { meta: { changes: 1 } };
        },
      };
      return api;
    },
  };
}
const ENV = () => ({ DB: fakeDb(), DEV_EMAIL: "test@example.com", GOOGLE_CLIENT_ID: "id-testowe", GOOGLE_CLIENT_SECRET: "sekret-testowy",
  TOKEN_KEY: bytesToB64(crypto.getRandomValues(new Uint8Array(32))), ASSETS: { fetch: () => new Response("strona") } });
const req = (path, opt = {}) => new Request("http://localhost:8787" + path,
  { ...opt, headers: { "x-astrix": "1", "content-type": "application/json", ...(opt.headers || {}) } });
const post = (path, body) => req(path, { method: "POST", body: JSON.stringify(body) });
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose";
const h = o => Object.entries(o).map(([name, value]) => ({ name, value }));

// udawane Google: dwie skrzynki, rozmowa z klientem tylko w skrzynce B
const A = "a@astrix-test.pl", B = "b@astrix-test.pl";
const THREAD = { id: "18c0ffee01", messages: [
  { id: "m1", internalDate: "1765000000000", labelIds: ["SENT"], payload: { headers: h({ From: "Kacper <" + B + ">", To: "anna@butik-test.pl",
    Subject: "Strona produktu Butik Luna", "Message-ID": "<m1@astrix-test.pl>" }) } },
  { id: "m2", internalDate: "1765100000000", labelIds: ["INBOX"], payload: { headers: h({ From: "Anna Nowak <anna@butik-test.pl>", To: B,
    Subject: "Re: Strona produktu Butik Luna", "Message-ID": "<m2@butik-test.pl>", References: "<m1@astrix-test.pl>" }) } },
] };
let G;
beforeEach(() => {
  G = { calls: [], refreshOk: { [A]: true, [B]: true }, drafts: [] };
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url), body = o.body ? String(o.body) : "";
    G.calls.push((o.method || "GET") + " " + u);
    const who = (o.headers?.authorization || "").replace("Bearer acc-", "");
    if (u === "https://oauth2.googleapis.com/token") {
      const p = new URLSearchParams(body);
      if (p.get("grant_type") === "authorization_code") {
        const e = p.get("code") === "kodA" ? A : B;
        return Response.json({ access_token: "acc-" + e, refresh_token: "ref-" + e, expires_in: 3600, scope: SCOPE });
      }
      const e = p.get("refresh_token").replace("ref-", "");
      return G.refreshOk[e] ? Response.json({ access_token: "acc-" + e, expires_in: 3600 }) : Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    if (u === "https://oauth2.googleapis.com/revoke") return new Response("");
    const g = "https://gmail.googleapis.com/gmail/v1/users/me";
    if (u === g + "/profile") return Response.json({ emailAddress: who });
    if (u.startsWith(g + "/threads?")) {
      const q = new URL(u).searchParams.get("q");
      const hit = who === B && (q.includes("anna@butik-test.pl") || q.includes("from:@butik-test.pl"));
      return Response.json(hit ? { threads: [{ id: THREAD.id }] } : {});
    }
    if (u.startsWith(g + "/threads/" + THREAD.id)) return Response.json(THREAD);
    if (u === g + "/settings/sendAs") return Response.json({ sendAs: [{ sendAsEmail: who, isPrimary: true, displayName: "Kacper | Astrix", signature: "<b>Kacper</b>" }] });
    if (u === g + "/drafts" && o.method === "POST") {
      const d = JSON.parse(body); G.drafts.push({ who, d, raw: new TextDecoder().decode(b64urlToBytes(d.message.raw)) });
      return Response.json({ id: "d1", message: { id: "x1", threadId: d.message.threadId || "nowy" } });
    }
    throw new Error("nieoczekiwane zapytanie: " + u);
  };
});
async function connect(e, code) {
  const c = await worker.fetch(req("/api/gmail/connect"), e);
  const state = new URL(c.headers.get("location")).searchParams.get("state");
  return worker.fetch(req("/api/gmail/callback?code=" + code + "&state=" + state), e);
}

test("łączenie dwóch skrzynek: uprawnienia, stan jednorazowy, tokeny zaszyfrowane", async () => {
  const e = ENV();
  const c = await worker.fetch(req("/api/gmail/connect?hint=" + B), e);
  const loc = new URL(c.headers.get("location"));
  assert.equal(loc.searchParams.get("scope"), SCOPE);
  assert.equal(loc.searchParams.get("login_hint"), B);
  assert.match(loc.searchParams.get("prompt"), /select_account/);
  const bad = await worker.fetch(req("/api/gmail/callback?code=kodA&state=obcy"), e);
  assert.match(bad.headers.get("location"), /gmail=zly_stan/);
  assert.match((await connect(e, "kodA")).headers.get("location"), /gmail=ok/);
  assert.match((await connect(e, "kodB")).headers.get("location"), /gmail=ok/);
  for (const [, r] of e.DB.acc) assert.ok(!r.token.includes("ref-"), "token w bazie musi być zaszyfrowany");
  const me = await (await worker.fetch(req("/api/me"), e)).json();
  assert.deepEqual(me.gmail.accounts.map(a => a.email), [A, B]);
});

test("szukanie: rozmowa w skrzynce B po adresie, potem po domenie, darmowe skrzynki bez domeny", async () => {
  const e = ENV(); await connect(e, "kodA"); await connect(e, "kodB");
  let r = await (await worker.fetch(post("/api/gmail/find", { email: "anna@butik-test.pl" }), e)).json();
  assert.equal(r.mode, "exact");
  assert.equal(r.candidates.length, 1);
  assert.deepEqual({ ...r.candidates[0] }, { account: B, threadId: THREAD.id, subject: "Strona produktu Butik Luna", messages: 2,
    lastAt: 1765100000000, lastFrom: "anna@butik-test.pl", lastFromClient: true, exact: true });
  r = await (await worker.fetch(post("/api/gmail/find", { email: "biuro@butik-test.pl" }), e)).json();
  assert.equal(r.mode, "domain");
  assert.equal(r.candidates[0].exact, false);
  r = await (await worker.fetch(post("/api/gmail/find", { email: "ktos@gmail.com" }), e)).json();
  assert.equal(r.candidates.length, 0);
  assert.ok(!G.calls.some(c => c.includes(encodeURIComponent("from:@gmail.com"))), "bez szukania po domenie gmail.com");
  const bad = await worker.fetch(post("/api/gmail/find", { email: "x\" OR from:*" }), e);
  assert.equal(bad.status, 400);
});

test("szkic odpowiedzi w wątku: nadawca, odbiorca, nagłówki, temat, podpis, PDF-y", async () => {
  const e = ENV(); await connect(e, "kodA"); await connect(e, "kodB");
  const pdf = bytesToB64(new TextEncoder().encode("%PDF-1.3"));
  e.DB.clients.set("c_bezposredni01", JSON.stringify({ f: { dMode: "direct" } }));
  const r = await worker.fetch(post("/api/gmail/reply-draft", { account: B, threadId: THREAD.id, body: "Hej Aniu,\nw załączniku umowa.", client_id: "c_bezposredni01",
    attachments: [{ name: "Umowa_Test.pdf", type: "application/pdf", b64: pdf }, { name: "Zaliczka_Test.pdf", type: "application/pdf", b64: pdf }] }), e);
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.equal(out.to, "anna@butik-test.pl");
  assert.equal(out.url, "https://mail.google.com/mail/?authuser=b%40astrix-test.pl#all/18c0ffee01");
  assert.equal(out.draftsUrl, "https://mail.google.com/mail/?authuser=b%40astrix-test.pl#drafts");
  assert.doesNotMatch(out.url, /\/mail\/u\/[^/]*%40/, "adres skrzynki nie może być w ścieżce (Gmail zwraca 404)");
  const { who, d, raw } = G.drafts[0];
  assert.equal(who, B, "szkic powstaje w skrzynce, w której jest rozmowa");
  assert.equal(d.message.threadId, THREAD.id);
  assert.match(raw, /^From: "Kacper \| Astrix" <b@astrix-test\.pl>\r\n/);
  assert.match(raw, /\r\nTo: anna@butik-test\.pl\r\n/);
  assert.match(raw, /\r\nSubject: Re: Strona produktu Butik Luna\r\n/);
  assert.match(raw, /\r\nIn-Reply-To: <m2@butik-test\.pl>\r\n/);
  assert.match(raw, /\r\nReferences: <m1@astrix-test\.pl> <m2@butik-test\.pl>\r\n/);
  assert.match(raw, /multipart\/alternative/);
  assert.equal((raw.match(/filename="/g) || []).length, 2);
  const htmlPart = raw.split("text/html; charset=UTF-8")[1].split("\r\n\r\n")[1].split("\r\n--")[0].replace(/\r\n/g, "");
  assert.match(new TextDecoder().decode(b64urlToBytes(htmlPart)), /<br><br><b>Kacper<\/b>$/);
});

test("szkic nowej wiadomości w wybranej skrzynce; obca skrzynka i zły wątek odrzucone", async () => {
  const e = ENV(); await connect(e, "kodA");
  const r = await worker.fetch(post("/api/gmail/new-draft", { account: A, to: "nowy@firma-test.pl", subject: "[TEST] Umowa", body: "Hej" }), e);
  assert.equal(r.status, 200);
  assert.equal(G.drafts[0].who, A);
  assert.equal(G.drafts[0].d.message.threadId, undefined);
  assert.equal((await worker.fetch(post("/api/gmail/new-draft", { account: "obcy@inna-firma.pl", to: "a@b.pl", subject: "x" }), e)).status, 400);
  assert.equal((await worker.fetch(post("/api/gmail/reply-draft", { account: A, threadId: "../../x" }), e)).status, 400);
  assert.equal((await worker.fetch(post("/api/gmail/new-draft", { account: A, to: "zly\r\nBcc: x@y.pl", subject: "x" }), e)).status, 400);
});

test("wygasła skrzynka: szukanie działa w pozostałych i zgłasza, którą połączyć ponownie", async () => {
  const e = ENV(); await connect(e, "kodA"); await connect(e, "kodB");
  // nowy izolat Workera nie ma tokenów dostępu w pamięci: wymuszamy odświeżanie przez odłączenie i ponowne dodanie wpisu
  const tokA = e.DB.acc.get(A).token;
  await worker.fetch(req("/api/gmail/accounts/" + encodeURIComponent(A), { method: "DELETE" }), e);
  e.DB.acc.set(A, { token: tokA, status: "ok", added: 1 });
  G.refreshOk[A] = false;
  const r = await (await worker.fetch(post("/api/gmail/find", { email: "anna@butik-test.pl" }), e)).json();
  assert.equal(r.candidates.length, 1);
  assert.deepEqual(r.errors.map(x => [x.email, x.code]), [[A, "gmail_reconnect"]]);
  assert.equal(e.DB.acc.get(A).status, "reconnect");
  const del = await worker.fetch(req("/api/gmail/accounts/" + encodeURIComponent(B), { method: "DELETE" }), e);
  assert.equal(del.status, 200);
  assert.equal(e.DB.acc.has(B), false);
});

test("apka nigdy nie wysyła: żadnego zapytania do wysyłki w testach ani w kodzie", async () => {
  assert.ok(G.calls.every(c => !/\/send\b|drafts\/send|messages\/send/.test(c)));
  const src = readFileSync(new URL("../worker/index.js", import.meta.url), "utf8") + readFileSync(new URL("../worker/lib.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /messages\/send|drafts\/send|\/send["'`?]/);
});

test("logowanie: bez konfiguracji Access serwer odmawia (poza localhost)", async () => {
  const e = { DB: fakeDb(), ASSETS: { fetch: () => new Response("strona") } };
  assert.equal((await worker.fetch(new Request("https://astrix-closer.example.workers.dev/api/me"), e)).status, 503);
  assert.equal((await worker.fetch(new Request("https://astrix-closer.example.workers.dev/api/me"), { ...e, DEV_EMAIL: "t@example.com" })).status, 503,
    "DEV_EMAIL działa tylko na localhost");
  const e3 = { ...e, ACCESS_TEAM_DOMAIN: "https://zespol.cloudflareaccess.com", ACCESS_AUD: "aud", ALLOWED_EMAILS: "a@b.pl" };
  assert.equal((await worker.fetch(new Request("https://astrix-closer.example.workers.dev/api/me"), e3)).status, 401);
  assert.equal(await (await worker.fetch(new Request("https://astrix-closer.example.workers.dev/"), e)).text(), "strona");
});

test("tryb Useme: serwer odrzuca własne PDF-y w szkicu, bez PDF-ów szkic powstaje", async () => {
  const e = ENV(); await connect(e, "kodA"); await connect(e, "kodB");
  const pdf = bytesToB64(new TextEncoder().encode("%PDF-1.3")), att = [{ name: "Umowa_Test.pdf", type: "application/pdf", b64: pdf }];
  e.DB.clients.set("c_useme0000001", JSON.stringify({ f: { dMode: "useme" } }));
  e.DB.clients.set("c_starebezpos1", JSON.stringify({ f: {} })); // zlecenie sprzed trybu Useme
  let r = await worker.fetch(post("/api/gmail/reply-draft", { account: B, threadId: THREAD.id, body: "Hej", client_id: "c_useme0000001", attachments: att }), e);
  assert.equal(r.status, 409); assert.equal((await r.json()).error, "useme_no_attachments");
  r = await worker.fetch(post("/api/gmail/new-draft", { account: A, to: "x@firma-test.pl", subject: "x", body: "Hej", client_id: "c_useme0000001", attachments: att }), e);
  assert.equal(r.status, 409);
  // załączniki bez zlecenia albo z nieznanym zleceniem też odrzucone
  assert.equal((await worker.fetch(post("/api/gmail/new-draft", { account: A, to: "x@firma-test.pl", subject: "x", body: "Hej", attachments: att }), e)).status, 400);
  assert.equal((await worker.fetch(post("/api/gmail/new-draft", { account: A, to: "x@firma-test.pl", subject: "x", body: "Hej", client_id: "c_niemamnie0001", attachments: att }), e)).status, 409);
  assert.equal(G.drafts.length, 0, "żaden szkic nie powstał");
  // bez załączników w Useme: szkic w wątku powstaje
  r = await worker.fetch(post("/api/gmail/reply-draft", { account: B, threadId: THREAD.id, body: "Hej", client_id: "c_useme0000001" }), e);
  assert.equal(r.status, 200); assert.equal(G.drafts.length, 1);
  assert.doesNotMatch(G.drafts[0].raw, /filename=/);
  // stare zlecenie bez zapisanego trybu: bezpośrednie, PDF-y dozwolone
  r = await worker.fetch(post("/api/gmail/reply-draft", { account: B, threadId: THREAD.id, body: "Hej", client_id: "c_starebezpos1", attachments: att }), e);
  assert.equal(r.status, 200);
});
