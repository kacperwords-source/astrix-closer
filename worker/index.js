// Astrix Closer: Worker na Cloudflare. Pliki strony serwuje Cloudflare z dist/, ten kod obsługuje tylko /api/*.
// Cała domena jest za Cloudflare Access, a każde zapytanie do /api/* dodatkowo sprawdza token Access tutaj.
import { verifyAccessJwt, emailAllowed, encryptText, decryptText, buildMime, validDay, formatNumber, validId, bytesToB64url,
  addrOf, searchQueries, summarizeThread, replyPlan, textToHtml } from "./lib.js";
import { companyPage, companyRegistry } from "./company.js";

const JSON_H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: JSON_H });
const err = (status, code, msg) => json({ error: code, message: msg }, status);

// ---------- logowanie ----------
let JWKS = { at: 0, keys: [] };
async function accessKeys(env, force) {
  if (!force && JWKS.keys.length && Date.now() - JWKS.at < 600000) return JWKS.keys;
  const r = await fetch(env.ACCESS_TEAM_DOMAIN.replace(/\/$/, "") + "/cdn-cgi/access/certs");
  if (!r.ok) throw new Error("nie udało się pobrać kluczy Access");
  JWKS = { at: Date.now(), keys: (await r.json()).keys || [] };
  return JWKS.keys;
}
async function identity(req, env) {
  const host = new URL(req.url).hostname;
  if (env.DEV_EMAIL && (host === "localhost" || host === "127.0.0.1")) return env.DEV_EMAIL; // tylko lokalny test (.dev.vars)
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.ALLOWED_EMAILS) throw Object.assign(new Error("Logowanie nie jest skonfigurowane."), { status: 503 });
  const token = req.headers.get("cf-access-jwt-assertion");
  const opts = { issuer: env.ACCESS_TEAM_DOMAIN.replace(/\/$/, ""), audience: env.ACCESS_AUD };
  let email;
  try { email = await verifyAccessJwt(token, { ...opts, keys: await accessKeys(env) }); }
  catch (e) {
    if (e.message !== "nieznany klucz") throw Object.assign(new Error("Brak ważnego logowania."), { status: 401 });
    email = await verifyAccessJwt(token, { ...opts, keys: await accessKeys(env, true) }).catch(() => null);
    if (!email) throw Object.assign(new Error("Brak ważnego logowania."), { status: 401 });
  }
  if (!emailAllowed(email, env.ALLOWED_EMAILS)) throw Object.assign(new Error("To konto nie ma dostępu."), { status: 403 });
  return email;
}

// ---------- dane ----------
async function readBody(req, max = 3_000_000) {
  const t = await req.text();
  if (t.length > max) throw Object.assign(new Error("Za duże zapytanie."), { status: 413 });
  try { return JSON.parse(t || "{}"); } catch { throw Object.assign(new Error("Zły JSON."), { status: 400 }); }
}
async function getState(env) {
  const p = await env.DB.prepare("SELECT data, updated_at FROM profile WHERE id = 1").first();
  const { results } = await env.DB.prepare(
    "SELECT id, brand, updated_at FROM clients WHERE archived = 0 ORDER BY updated_at DESC LIMIT 500").all();
  return { profile: p ? { data: JSON.parse(p.data), updated_at: p.updated_at } : null, clients: results };
}
// Wersja strony, która zapisuje. Karta otwarta przed wdrożeniem nie zna nowych pól: jej zapis jest odrzucany (426),
// a ona sama pokazuje błąd zapisu i trzyma zmiany lokalnie, aż strona zostanie odświeżona.
const MIN_APP = 5; // 5: pakiety i nowe pola zlecenia; 4: karty sprzed autocomplete="off" mogły zapisać pola przesunięte przez przeglądarkę
const oldApp = body => !(Number(body.app) >= MIN_APP)
  ? err(426, "old_app", "Ta karta ma starszą wersję aplikacji. Odśwież stronę, zanim zapiszesz zmiany (nic nie zostało nadpisane).") : null;
// Pola, których zapisująca strona nie wysłała (nie zna ich), zostają z zapisu na serwerze. Strona zawsze wysyła wszystkie znane jej pola.
function keepUnknown(oldJson, data) {
  let old; try { old = JSON.parse(oldJson || "{}"); } catch { old = {}; }
  const out = { ...old, ...data };
  if (old.f && typeof old.f === "object") out.f = { ...old.f, ...(data.f || {}) };
  return out;
}
// zapis z kontrolą wersji: base = updated_at, który zna przeglądarka (0 = nowy rekord)
async function putProfile(env, body) {
  const old = oldApp(body); if (old) return old;
  const base = +body.base || 0;
  const prev = base ? await env.DB.prepare("SELECT data FROM profile WHERE id = 1").first() : null;
  const data = JSON.stringify(prev ? keepUnknown(prev.data, body.data || {}) : (body.data || {}));
  const now = Math.max(Date.now(), base + 1);
  const r = base
    ? await env.DB.prepare("UPDATE profile SET data = ?1, updated_at = ?2 WHERE id = 1 AND updated_at = ?3").bind(data, now, base).run()
    : await env.DB.prepare("INSERT INTO profile (id, data, updated_at) VALUES (1, ?1, ?2) ON CONFLICT(id) DO NOTHING").bind(data, now).run();
  if (!r.meta.changes) return conflict(env, "SELECT data, updated_at FROM profile WHERE id = 1", []);
  return json({ updated_at: now });
}
async function getClient(env, id) {
  const c = await env.DB.prepare("SELECT data, updated_at FROM clients WHERE id = ?1 AND archived = 0").bind(id).first();
  return c ? json({ data: JSON.parse(c.data), updated_at: c.updated_at }) : err(404, "not_found", "Nie ma takiego klienta.");
}
async function putClient(env, id, body) {
  const old = oldApp(body); if (old) return old;
  const base = +body.base || 0;
  const prev = base ? await env.DB.prepare("SELECT data FROM clients WHERE id = ?1").bind(id).first() : null;
  const data = JSON.stringify(prev ? keepUnknown(prev.data, body.data || {}) : (body.data || {}));
  const brand = String(body.brand || "").slice(0, 120);
  const now = Math.max(Date.now(), base + 1);
  const r = base
    ? await env.DB.prepare("UPDATE clients SET data = ?1, brand = ?2, updated_at = ?3 WHERE id = ?4 AND updated_at = ?5 AND archived = 0")
        .bind(data, brand, now, id, base).run()
    : await env.DB.prepare("INSERT INTO clients (id, brand, data, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(id) DO NOTHING")
        .bind(id, brand, data, now).run();
  if (!r.meta.changes) return conflict(env, "SELECT data, updated_at FROM clients WHERE id = ?1", [id]);
  return json({ updated_at: now });
}
async function conflict(env, sql, binds) {
  const row = await env.DB.prepare(sql).bind(...binds).first();
  return json({ error: "conflict", message: "Na innym urządzeniu zapisano nowszą wersję.",
    server: row ? { data: JSON.parse(row.data), updated_at: row.updated_at } : null }, 409);
}
async function archiveClient(env, id) {
  await env.DB.prepare("UPDATE clients SET archived = 1, updated_at = ?2 WHERE id = ?1").bind(id, Date.now()).run();
  return json({ ok: true });
}

// numer AW/RRRRMMDD/NN: jedna instrukcja SQL, więc dwa urządzenia nie dostaną tego samego numeru;
// ten sam klient i rodzaj dokumentu zawsze dostaje ten sam numer (ponowne kliknięcie nic nie zużywa)
async function issueNumber(env, body) {
  const day = String(body.day || ""), kind = String(body.kind || ""), client = String(body.client_id || "");
  if (!validDay(day)) return err(400, "bad_day", "Zła data wystawienia.");
  if (kind !== "adv" && kind !== "final") return err(400, "bad_kind", "Zły rodzaj dokumentu.");
  if (!validId(client)) return err(400, "bad_client", "Zły identyfikator klienta.");
  const row = await env.DB.prepare(
    `INSERT INTO numbers (day, seq, kind, client_id, issued_at)
     SELECT ?1, COALESCE(MAX(seq), 0) + 1, ?2, ?3, ?4 FROM numbers WHERE day = ?1
     ON CONFLICT(client_id, kind) DO NOTHING RETURNING day, seq`).bind(day, kind, client, Date.now()).first();
  if (row) return json({ number: formatNumber(row.day, row.seq), day: row.day, new: true });
  const old = await env.DB.prepare("SELECT day, seq FROM numbers WHERE client_id = ?1 AND kind = ?2").bind(client, kind).first();
  return json({ number: formatNumber(old.day, old.seq), day: old.day, new: false });
}

// ---------- Gmail: kilka skrzynek jednej organizacji Workspace ----------
// Uprawnienia: gmail.readonly (szukanie wątków, tylko nagłówki; podpis skrzynki) i gmail.compose (szkice).
// W tym kodzie nie ma żadnego wywołania wysyłki: apka tworzy wyłącznie szkice.
const SCOPES = ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.compose"];
const GAPI = "https://gmail.googleapis.com/gmail/v1/users/me";
async function kvGet(env, k) {
  const r = await env.DB.prepare("SELECT v, expires_at FROM kv WHERE k = ?1").bind(k).first();
  if (!r || (r.expires_at && r.expires_at < Date.now())) return null;
  return r.v;
}
const kvPut = (env, k, v, ttlMs) => env.DB.prepare(
  "INSERT INTO kv (k, v, expires_at) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = ?2, expires_at = ?3")
  .bind(k, v, ttlMs ? Date.now() + ttlMs : null).run();
const kvDel = (env, k) => env.DB.prepare("DELETE FROM kv WHERE k = ?1").bind(k).run();
const gmailReady = env => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.TOKEN_KEY);
const redirectUri = req => new URL("/api/gmail/callback", req.url).href;
const gErr = (msg, status = 502, code = "gmail_error") => Object.assign(new Error(msg), { status, code });

async function listAccounts(env) {
  const { results } = await env.DB.prepare("SELECT email, status, added_at FROM gmail_accounts ORDER BY added_at").all();
  return results;
}
async function tokenRequest(params) {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });
  return { ok: r.ok, body: await r.json().catch(() => ({})) };
}
async function gmailConnect(req, env) {
  if (!gmailReady(env)) return err(503, "gmail_not_configured", "Gmail nie jest skonfigurowany (sekrety GOOGLE_* i TOKEN_KEY).");
  const state = crypto.randomUUID();
  await kvPut(env, "oauth_state:" + state, "1", 600000);
  const hint = addrOf(new URL(req.url).searchParams.get("hint") || "");
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(req), response_type: "code",
    scope: SCOPES.join(" "), access_type: "offline", prompt: "consent select_account", include_granted_scopes: "false", state,
    ...(hint ? { login_hint: hint } : {}) }).toString();
  return Response.redirect(u.href, 302);
}
async function gmailCallback(req, env) {
  const url = new URL(req.url), state = url.searchParams.get("state") || "", code = url.searchParams.get("code");
  const back = msg => Response.redirect(new URL("/?gmail=" + msg, req.url).href, 302);
  if (!state || !(await kvGet(env, "oauth_state:" + state))) return back("zly_stan");
  await kvDel(env, "oauth_state:" + state);
  if (!code) return back("odmowa");
  const t = await tokenRequest({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: redirectUri(req), grant_type: "authorization_code" });
  if (!t.ok || !t.body.refresh_token) return back("blad_tokenu");
  const granted = String(t.body.scope || "").split(" ");
  if (!SCOPES.every(s => granted.includes(s))) return back("brak_uprawnien");
  const p = await fetch(GAPI + "/profile", { headers: { authorization: "Bearer " + t.body.access_token } });
  const email = addrOf((await p.json().catch(() => ({}))).emailAddress || "");
  if (!p.ok || !email) return back("blad_profilu");
  await env.DB.prepare(`INSERT INTO gmail_accounts (email, token, status, added_at) VALUES (?1, ?2, 'ok', ?3)
    ON CONFLICT(email) DO UPDATE SET token = ?2, status = 'ok'`)
    .bind(email, await encryptText(t.body.refresh_token, env.TOKEN_KEY), Date.now()).run();
  ACCESS.set(email, { v: t.body.access_token, exp: Date.now() + (t.body.expires_in || 3000) * 1000 });
  return back("ok");
}
const ACCESS = new Map();
async function accessToken(env, email) {
  const c = ACCESS.get(email);
  if (c && c.exp > Date.now() + 60000) return c.v;
  const row = await env.DB.prepare("SELECT token FROM gmail_accounts WHERE email = ?1").bind(email).first();
  if (!row) throw gErr("Skrzynka " + email + " nie jest połączona.", 409, "gmail_reconnect");
  const t = await tokenRequest({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: await decryptText(row.token, env.TOKEN_KEY), grant_type: "refresh_token" });
  if (!t.ok) {
    if (t.body.error === "invalid_grant")
      await env.DB.prepare("UPDATE gmail_accounts SET status = 'reconnect' WHERE email = ?1").bind(email).run();
    throw gErr("Połączenie ze skrzynką " + email + " wygasło. Połącz ją ponownie.", 409, "gmail_reconnect");
  }
  ACCESS.set(email, { v: t.body.access_token, exp: Date.now() + (t.body.expires_in || 3000) * 1000 });
  return t.body.access_token;
}
async function gapi(env, email, path, opt = {}) {
  const r = await fetch(GAPI + path, { ...opt, headers: { authorization: "Bearer " + (await accessToken(env, email)),
    ...(opt.body ? { "content-type": "application/json" } : {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw gErr("Gmail (" + email + "): " + (d.error?.message || r.status));
  return d;
}
const META = "format=metadata" + ["From", "To", "Cc", "Reply-To", "Subject", "Message-ID", "References"]
  .map(h => "&metadataHeaders=" + encodeURIComponent(h)).join("");

// szukanie rozmowy z klientem we wszystkich skrzynkach naraz; zwraca tylko nagłówki, bez treści
async function gmailFind(env, body) {
  let queries;
  try { queries = searchQueries(body.email); } catch (e) { return err(400, "bad_email", "Zły adres klienta."); }
  const accounts = (await listAccounts(env)).filter(a => a.status === "ok");
  if (!accounts.length) return err(409, "no_accounts", "Nie ma połączonych skrzynek.");
  const errors = [];
  const perAccount = async (a, q) => {
    try {
      const l = await gapi(env, a.email, "/threads?maxResults=3&q=" + encodeURIComponent(q));
      const threads = await Promise.all((l.threads || []).slice(0, 3).map(t => gapi(env, a.email, "/threads/" + t.id + "?" + META)));
      return threads.map(t => summarizeThread(t, a.email, body.email)).filter(Boolean);
    } catch (e) { errors.push({ email: a.email, code: e.code || "error", message: e.message }); return []; }
  };
  let found = [], mode = "exact";
  for (const [i, q] of queries.entries()) {
    found = (await Promise.all(accounts.map(a => perAccount(a, q)))).flat();
    if (found.length) { mode = i ? "domain" : "exact"; break; }
  }
  found.sort((x, y) => (y.exact - x.exact) || (y.lastAt - x.lastAt));
  return json({ mode, candidates: found.slice(0, 10), errors });
}
async function signatureOf(env, email) {
  try {
    const s = await gapi(env, email, "/settings/sendAs");
    const me = (s.sendAs || []).find(x => addrOf(x.sendAsEmail) === email) || (s.sendAs || []).find(x => x.isPrimary) || {};
    return { name: me.displayName || "", signature: me.signature || "" };
  } catch { return { name: "", signature: "" }; }
}
async function accountOf(env, email) {
  const a = addrOf(email || "");
  const row = a && await env.DB.prepare("SELECT email FROM gmail_accounts WHERE email = ?1").bind(a).first();
  if (!row) throw gErr("Nieznana skrzynka.", 400, "bad_account");
  return a;
}
function mimeOr400(opts) {
  try { return { raw: buildMime(opts) }; }
  catch (e) { return { error: err(400, "bad_message", "Nie da się zbudować maila: " + e.message + ".") }; }
}
// Link do Gmaila w przeglądarce. Konto wybiera parametr authuser: adres w ścieżce (/mail/u/a%40b/) Gmail odrzuca błędem 404.
const gmailLink = (account, hash) => "https://mail.google.com/mail/?authuser=" + encodeURIComponent(account) + hash;
// szkic odpowiedzi w istniejącym wątku: nagłówki wątku pobiera serwer, przeglądarka podaje tylko skrzynkę, wątek i treść
// Tryb Useme: szkic nie może mieć własnych PDF-ów (umowa, zaliczka, rachunek), także z pominięciem interfejsu.
// Tryb czytamy z zapisanych danych zlecenia; załączniki bez wskazania zapisanego zlecenia są odrzucane.
async function attachmentGuard(env, body) {
  if (!Array.isArray(body.attachments) || !body.attachments.length) return null;
  const id = String(body.client_id || "");
  if (!validId(id)) return err(400, "no_client", "Szkic z załącznikami wymaga wskazania zlecenia. Odśwież stronę.");
  const row = await env.DB.prepare("SELECT data FROM clients WHERE id = ?1").bind(id).first();
  if (!row) return err(409, "no_client", "Zlecenia nie ma jeszcze na serwerze. Poczekaj na zapis i spróbuj ponownie.");
  let mode = ""; try { mode = JSON.parse(row.data)?.f?.dMode || ""; } catch {}
  if (mode === "useme") return err(409, "useme_no_attachments", "W trybie Useme szkic nie może mieć własnych PDF-ów (umowa, zaliczka, rachunek).");
  return null;
}
async function gmailReplyDraft(env, body) {
  const guard = await attachmentGuard(env, body); if (guard) return guard;
  const account = await accountOf(env, body.account);
  if (!/^[0-9a-f]{6,32}$/i.test(String(body.threadId || ""))) return err(400, "bad_thread", "Zły identyfikator wątku.");
  const thread = await gapi(env, account, "/threads/" + body.threadId + "?" + META);
  let plan;
  try { plan = replyPlan(thread, account); } catch (e) { return err(409, "bad_thread", "Nie da się odpowiedzieć w tym wątku: " + e.message + "."); }
  const sig = await signatureOf(env, account);
  const m = mimeOr400({ from: { name: sig.name, email: account }, to: plan.to, subject: plan.subject, body: body.body,
    html: sig.signature ? textToHtml(body.body) + "<br><br>" + sig.signature : undefined,
    inReplyTo: plan.inReplyTo, references: plan.references, attachments: (body.attachments || []).slice(0, 5) });
  if (m.error) return m.error;
  const d = await gapi(env, account, "/drafts", { method: "POST",
    body: JSON.stringify({ message: { raw: bytesToB64url(new TextEncoder().encode(m.raw)), threadId: thread.id } }) });
  return json({ id: d.id, account, to: plan.to, subject: plan.subject, threadId: d.message?.threadId,
    url: gmailLink(account, "#all/" + encodeURIComponent(d.message?.threadId || thread.id)), draftsUrl: gmailLink(account, "#drafts") });
}
// szkic nowej wiadomości (gdy rozmowy nie ma) w wybranej skrzynce
async function gmailNewDraft(env, body) {
  const guard = await attachmentGuard(env, body); if (guard) return guard;
  const account = await accountOf(env, body.account);
  const sig = await signatureOf(env, account);
  const m = mimeOr400({ from: { name: sig.name, email: account }, to: body.to, subject: body.subject, body: body.body,
    html: sig.signature ? textToHtml(body.body) + "<br><br>" + sig.signature : undefined, attachments: (body.attachments || []).slice(0, 5) });
  if (m.error) return m.error;
  const d = await gapi(env, account, "/drafts", { method: "POST",
    body: JSON.stringify({ message: { raw: bytesToB64url(new TextEncoder().encode(m.raw)) } }) });
  return json({ id: d.id, account, to: addrOf(body.to || "") || "", subject: body.subject,
    url: gmailLink(account, d.message?.id ? "#drafts?compose=" + encodeURIComponent(d.message.id) : "#drafts"), draftsUrl: gmailLink(account, "#drafts") });
}
async function gmailRemove(env, email) {
  const a = addrOf(email || "");
  const row = a && await env.DB.prepare("SELECT token FROM gmail_accounts WHERE email = ?1").bind(a).first();
  if (!row) return err(404, "not_found", "Nie ma takiej skrzynki.");
  try { await fetch("https://oauth2.googleapis.com/revoke", { method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: await decryptText(row.token, env.TOKEN_KEY) }) }); } catch {}
  await env.DB.prepare("DELETE FROM gmail_accounts WHERE email = ?1").bind(a).run();
  ACCESS.delete(a);
  return json({ ok: true });
}

// ---------- routing ----------
async function api(req, env) {
  const url = new URL(req.url), p = url.pathname, m = req.method;
  const email = await identity(req, env);
  // zapisy tylko z nagłówkiem X-Astrix: inna strona nie może go wysłać bez zgody CORS, której tu nie ma
  if (m !== "GET" && req.headers.get("x-astrix") !== "1") return err(403, "csrf", "Brak nagłówka X-Astrix.");
  if (p === "/api/me" && m === "GET")
    return json({ email, gmail: { configured: gmailReady(env), accounts: await listAccounts(env) } });
  if (p === "/api/state" && m === "GET") return json(await getState(env));
  if (p === "/api/profile" && m === "PUT") return putProfile(env, await readBody(req));
  const cm = p.match(/^\/api\/clients\/([^/]+)$/);
  if (cm) {
    const id = decodeURIComponent(cm[1]);
    if (!validId(id)) return err(400, "bad_client", "Zły identyfikator klienta.");
    if (m === "GET") return getClient(env, id);
    if (m === "PUT") return putClient(env, id, await readBody(req));
    if (m === "DELETE") return archiveClient(env, id);
  }
  if (p === "/api/numbers" && m === "POST") return issueNumber(env, await readBody(req));
  if (p === "/api/gmail/connect" && m === "GET") return gmailConnect(req, env);
  if (p === "/api/gmail/callback" && m === "GET") return gmailCallback(req, env);
  if (p === "/api/gmail/find" && m === "POST") return gmailFind(env, await readBody(req));
  if (p === "/api/gmail/reply-draft" && m === "POST") return gmailReplyDraft(env, await readBody(req, 8_000_000));
  if (p === "/api/gmail/new-draft" && m === "POST") return gmailNewDraft(env, await readBody(req, 8_000_000));
  const ga = p.match(/^\/api\/gmail\/accounts\/([^/]+)$/);
  if (ga && m === "DELETE") return gmailRemove(env, decodeURIComponent(ga[1]));
  if (p === "/api/company/page" && m === "POST") return companyPage(await readBody(req));
  if (p === "/api/company/registry" && m === "POST") return companyRegistry(await readBody(req));
  return err(404, "not_found", "Nie ma takiej ścieżki.");
}

export default {
  async fetch(req, env) {
    if (!new URL(req.url).pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try { return await api(req, env); }
    catch (e) {
      const status = e.status || 500;
      if (status === 500) console.error("api", e && e.message); // bez treści zapytania i tokenów
      return err(status, e.code || "error", status === 500 ? "Błąd serwera." : e.message);
    }
  },
};
