// Gmail w Workerze z udawanym Google i udawaną bazą (tylko tabela kv). Nic nie wychodzi do sieci.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
import { bytesToB64, b64urlToBytes } from "../worker/lib.js";

function fakeDb() {
  const kv = new Map();
  return {
    kv,
    prepare(sql) {
      let args = [];
      const api = {
        bind(...a) { args = a; return api; },
        async first() {
          if (sql.startsWith("SELECT v, expires_at FROM kv")) { const r = kv.get(args[0]); return r ? { v: r.v, expires_at: r.e } : null; }
          throw new Error("nieobsłużone: " + sql);
        },
        async run() {
          if (sql.startsWith("INSERT INTO kv")) { kv.set(args[0], { v: args[1], e: args[2] }); return { meta: { changes: 1 } }; }
          if (sql.startsWith("DELETE FROM kv")) { kv.delete(args[0]); return { meta: { changes: 1 } }; }
          throw new Error("nieobsłużone: " + sql);
        },
      };
      return api;
    },
  };
}
const env = () => ({ DB: fakeDb(), DEV_EMAIL: "test@example.com", GOOGLE_CLIENT_ID: "id-testowe", GOOGLE_CLIENT_SECRET: "sekret-testowy",
  TOKEN_KEY: bytesToB64(crypto.getRandomValues(new Uint8Array(32))), ASSETS: { fetch: () => new Response("strona") } });
const req = (path, opt = {}) => new Request("http://localhost:8787" + path,
  { ...opt, headers: { "x-astrix": "1", "content-type": "application/json", ...(opt.headers || {}) } });

test("Gmail: łączenie, szkic z załącznikiem, wygasłe połączenie", async () => {
  const e = env(), calls = [];
  let refreshOk = true;
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url), body = o.body ? String(o.body) : "";
    calls.push(u);
    if (u === "https://oauth2.googleapis.com/token") {
      const p = new URLSearchParams(body);
      if (p.get("grant_type") === "authorization_code")
        return Response.json({ access_token: "a1", refresh_token: "r-testowy", expires_in: 3600, scope: "https://www.googleapis.com/auth/gmail.compose" });
      assert.equal(p.get("refresh_token"), "r-testowy");
      return refreshOk ? Response.json({ access_token: "a2", expires_in: 3600 }) : Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    if (u === "https://gmail.googleapis.com/gmail/v1/users/me/drafts") {
      assert.equal(o.headers.authorization, "Bearer a2");
      const raw = new TextDecoder().decode(b64urlToBytes(JSON.parse(body).message.raw));
      assert.match(raw, /^To: anna@example.com/);
      assert.match(raw, /filename="Umowa_Test.pdf"/);
      return Response.json({ id: "d1", message: { id: "m1" } });
    }
    throw new Error("nieoczekiwane zapytanie: " + u);
  };

  // 1. przed połączeniem
  let me = await (await worker.fetch(req("/api/me"), e)).json();
  assert.deepEqual(me.gmail, { configured: true, connected: false });

  // 2. start łączenia: przekierowanie do Google ze stanem
  const c = await worker.fetch(req("/api/gmail/connect"), e);
  assert.equal(c.status, 302);
  const loc = new URL(c.headers.get("location"));
  assert.equal(loc.hostname, "accounts.google.com");
  assert.equal(loc.searchParams.get("scope"), "https://www.googleapis.com/auth/gmail.compose");
  assert.equal(loc.searchParams.get("redirect_uri"), "http://localhost:8787/api/gmail/callback");
  const state = loc.searchParams.get("state");

  // 3. podrobiony stan odrzucony, prawdziwy przyjęty, token zapisany zaszyfrowany
  let cb = await worker.fetch(req("/api/gmail/callback?code=k&state=obcy"), e);
  assert.match(cb.headers.get("location"), /gmail=zly_stan/);
  cb = await worker.fetch(req("/api/gmail/callback?code=k&state=" + state), e);
  assert.match(cb.headers.get("location"), /gmail=ok/);
  const stored = e.DB.kv.get("gmail_refresh").v;
  assert.ok(stored && !stored.includes("r-testowy"), "token w bazie musi być zaszyfrowany");
  cb = await worker.fetch(req("/api/gmail/callback?code=k&state=" + state), e);
  assert.match(cb.headers.get("location"), /gmail=zly_stan/, "stan działa tylko raz");

  // 4. szkic
  const pdf = bytesToB64(new TextEncoder().encode("%PDF-1.3"));
  const d = await worker.fetch(req("/api/gmail/draft", { method: "POST", body: JSON.stringify({ to: "anna@example.com",
    subject: "[TEST] Umowa", body: "Hej", attachments: [{ name: "Umowa_Test.pdf", type: "application/pdf", b64: pdf }] }) }), e);
  assert.equal(d.status, 200);
  assert.match((await d.json()).url, /compose=m1/);

  // 5. zły adres odbiorcy: 400, nie 500
  const bad = await worker.fetch(req("/api/gmail/draft", { method: "POST", body: JSON.stringify({ to: "zly\r\nBcc: x@y.pl", subject: "x" }) }), e);
  assert.equal(bad.status, 400);

  // 6. bez nagłówka X-Astrix zapis odrzucony
  const csrf = await worker.fetch(new Request("http://localhost:8787/api/gmail/draft", { method: "POST", body: "{}" }), e);
  assert.equal(csrf.status, 403);

  // 7. Google cofa zgodę: apka prosi o ponowne połączenie i kasuje token
  // (odłączenie czyści zapamiętany token dostępu; potem przywracamy zapisany token odświeżania, który Google już odrzuca)
  refreshOk = false;
  await worker.fetch(req("/api/gmail/disconnect", { method: "POST" }), e);
  e.DB.kv.set("gmail_refresh", { v: stored, e: null });
  const r = await worker.fetch(req("/api/gmail/draft", { method: "POST", body: JSON.stringify({ to: "anna@example.com", subject: "x", body: "y" }) }), e);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error, "gmail_reconnect");
  assert.equal(e.DB.kv.has("gmail_refresh"), false);
  me = await (await worker.fetch(req("/api/me"), e)).json();
  assert.equal(me.gmail.connected, false);
});

test("logowanie: bez konfiguracji Access serwer odmawia (poza localhost)", async () => {
  const e = { DB: fakeDb(), ASSETS: { fetch: () => new Response("strona") } };
  const r = await worker.fetch(new Request("https://astrix-closer.example.workers.dev/api/me"), e);
  assert.equal(r.status, 503);
  const e2 = { ...e, DEV_EMAIL: "test@example.com" };
  const r2 = await worker.fetch(new Request("https://astrix-closer.example.workers.dev/api/me"), e2);
  assert.equal(r2.status, 503, "DEV_EMAIL działa tylko na localhost");
  const e3 = { ...e, ACCESS_TEAM_DOMAIN: "https://zespol.cloudflareaccess.com", ACCESS_AUD: "aud", ALLOWED_EMAILS: "a@b.pl" };
  const r3 = await worker.fetch(new Request("https://astrix-closer.example.workers.dev/api/me"), e3);
  assert.equal(r3.status, 401, "bez tokenu Access: 401");
  const page = await worker.fetch(new Request("https://astrix-closer.example.workers.dev/"), e);
  assert.equal(await page.text(), "strona");
});
