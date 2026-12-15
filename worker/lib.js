// Czyste funkcje Workera (bez dostępu do sieci i bazy), testowane w test/*.test.mjs.

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64urlToBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function bytesToB64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function bytesToB64url(bytes) {
  return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------- Cloudflare Access: weryfikacja tokenu Cf-Access-Jwt-Assertion ----------
// Zwraca e-mail z tokenu albo rzuca błąd. keys: tablica JWK z https://<zespół>.cloudflareaccess.com/cdn-cgi/access/certs
export async function verifyAccessJwt(token, { keys, issuer, audience, now = Date.now() }) {
  if (!token || typeof token !== "string") throw new Error("brak tokenu");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("zły format tokenu");
  const header = JSON.parse(dec.decode(b64urlToBytes(parts[0])));
  const payload = JSON.parse(dec.decode(b64urlToBytes(parts[1])));
  if (header.alg !== "RS256") throw new Error("zły algorytm");
  const jwk = (keys || []).find(k => k.kid === header.kid);
  if (!jwk) throw new Error("nieznany klucz");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("zły podpis");
  const t = Math.floor(now / 1000), leeway = 60;
  if (payload.iss !== issuer) throw new Error("zły wystawca");
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(audience)) throw new Error("zła aplikacja");
  if (typeof payload.exp !== "number" || payload.exp + leeway < t) throw new Error("token wygasł");
  if (typeof payload.nbf === "number" && payload.nbf - leeway > t) throw new Error("token jeszcze nieważny");
  if (!payload.email) throw new Error("brak e-maila w tokenie");
  return String(payload.email).toLowerCase();
}

export function emailAllowed(email, list) {
  const allowed = String(list || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  return allowed.length > 0 && allowed.includes(String(email).toLowerCase());
}

// ---------- szyfrowanie tokenu Gmaila w bazie (AES-GCM, klucz z sekretu TOKEN_KEY) ----------
async function aesKey(b64) {
  const raw = b64urlToBytes(String(b64 || "").trim());
  if (raw.length !== 32) throw new Error("TOKEN_KEY musi mieć 32 bajty (base64)");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function encryptText(text, keyB64) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(keyB64), enc.encode(text)));
  return bytesToB64url(iv) + "." + bytesToB64url(ct);
}
export async function decryptText(blob, keyB64) {
  const [iv, ct] = String(blob).split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64urlToBytes(iv) }, await aesKey(keyB64), b64urlToBytes(ct));
  return dec.decode(pt);
}

// ---------- wiadomość e-mail (RFC 2822 / MIME) ----------
function wrap76(s) { return s.replace(/.{1,76}/g, "$&\r\n"); }
function encWord(s) { return /^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + bytesToB64(enc.encode(s)) + "?="; }
function cleanHeader(s) { return String(s || "").replace(/[\r\n]+/g, " ").trim(); }
const MAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/;

// attachments: [{name, type, b64}] (b64 = zwykłe base64 treści pliku)
export function buildMime({ to, subject, body, attachments = [], boundary }) {
  to = cleanHeader(to);
  if (to && !MAIL_RE.test(to)) throw new Error("zły adres odbiorcy");
  const b = boundary || "astrix_" + bytesToB64url(crypto.getRandomValues(new Uint8Array(12)));
  const head = [
    ...(to ? ["To: " + to] : []),
    "Subject: " + encWord(cleanHeader(subject)),
    "MIME-Version: 1.0",
  ];
  const text = wrap76(bytesToB64(enc.encode(String(body || "").replace(/\r?\n/g, "\r\n"))));
  if (!attachments.length) {
    return [...head, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", text].join("\r\n");
  }
  const parts = [
    "--" + b, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", text,
  ];
  for (const a of attachments) {
    const name = cleanHeader(a.name).replace(/["\\]/g, "_") || "plik.pdf";
    const ascii = /^[\x20-\x7e]+$/.test(name);
    const disp = ascii ? `attachment; filename="${name}"` : `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(a.type || "") ? a.type : "application/octet-stream";
    const data = String(a.b64 || "").replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new Error("zły załącznik: " + name);
    parts.push("--" + b, `Content-Type: ${type}; name="${ascii ? name : encWord(name)}"`, "Content-Disposition: " + disp,
      "Content-Transfer-Encoding: base64", "", wrap76(data));
  }
  parts.push("--" + b + "--", "");
  return [...head, `Content-Type: multipart/mixed; boundary="${b}"`, "", ...parts].join("\r\n");
}

// ---------- numeracja ----------
export function validDay(day) {
  if (!/^\d{8}$/.test(day)) return false;
  const y = +day.slice(0, 4), m = +day.slice(4, 6), d = +day.slice(6, 8);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 2024 && y <= 2100 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
export function formatNumber(day, seq) { return "AW/" + day + "/" + String(seq).padStart(2, "0"); }
export const validId = id => /^[A-Za-z0-9_-]{8,64}$/.test(String(id || ""));
