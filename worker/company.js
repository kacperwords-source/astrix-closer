// Dane firmy ze strony sklepu: czyste funkcje (bez sieci) i obsługa dwóch tras API.
// Zasady: nic nie zgadujemy. Pola formularza wypełniają tylko dane z rejestrów (Biała lista VAT, KRS);
// strona sklepu służy do znalezienia numerów i do porównania. Adres ze strony nigdy nie trafia do formularza.

// ---------- numery ----------
export const onlyDigits = s => String(s || "").replace(/\D/g, "");
export function nipValid(s) {
  const d = onlyDigits(s);
  if (!/^\d{10}$/.test(d) || /^0+$/.test(d)) return false;
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const sum = w.reduce((a, x, i) => a + x * +d[i], 0) % 11;
  return sum !== 10 && sum === +d[9];
}
export function regonValid(s) {
  const d = onlyDigits(s);
  const chk = w => { const x = w.reduce((a, k, i) => a + k * +d[i], 0) % 11 % 10; return x === +d[w.length]; };
  if (/^\d{9}$/.test(d)) return !/^0+$/.test(d) && chk([8, 9, 2, 3, 4, 5, 6, 7]);
  if (/^\d{14}$/.test(d)) return chk([8, 9, 2, 3, 4, 5, 6, 7]) && chk([2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8]);
  return false;
}
// REGON 14-cyfrowy z pięcioma zerami na końcu to ten sam podmiot co 9-cyfrowy
export const regonNorm = s => { const d = onlyDigits(s); return /^\d{9}00000$/.test(d) ? d.slice(0, 9) : d; };
export const krsValid = s => /^\d{10}$/.test(onlyDigits(s)) && !/^0+$/.test(onlyDigits(s));

// ---------- adres strony (bez sieci wewnętrznych) ----------
export function safeUrl(raw) {
  let s = String(raw || "").trim();
  if (!s || s.length > 500) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || (u.port && !["80", "443"].includes(u.port))) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")
    || /(^|\.)(localhost|local|internal|lan|home|corp|intranet|test|invalid|example)$/.test(h)) return null;
  u.hash = "";
  return u;
}
const baseHost = h => h.toLowerCase().replace(/^www\./, "");
export const sameSite = (a, b) => { const x = baseHost(a), y = baseHost(b); return x === y || x.endsWith("." + y) || y.endsWith("." + x); };

// ---------- HTML -> tekst ----------
const ENT = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", oacute: "ó", Oacute: "Ó", ndash: "-", mdash: "-",
  bdquo: "„", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»", shy: "", copy: "©", reg: "®", middot: "·", bull: "•", hellip: "…" };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return e in ENT ? ENT[e] : m;
  });
}
const BLOCK = /<\/?(br|p|div|li|ul|ol|tr|td|th|table|h[1-6]|footer|header|section|article|address|dd|dt|dl|hr|nav|aside|form|label|span class="?(?:line|row)[^>]*)\b[^>]*>/gi;
export function htmlToText(html) {
  return decodeEntities(html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(BLOCK, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[ \t\r\f\v ​]+/g, " ").replace(/ *\n[ \n]*/g, "\n").trim();
}

// ---------- rozpoznawanie ----------
const THIRD = /payu|paypro|przelewy ?24|blue ?media|autopay|tpay|krajow\w* integrator|imoje|ing bank|paynow|mbank|stripe|paypal|klarna|inpost|\bdpd\b|\bdhl\b|\bgls\b|poczta polska|orlen paczka|\bups\b|fedex|shoper|dreamcommerce|dream ?commerce|idosell|iai s\.?a|shopify|woocommerce|prestashop|google (?:ireland|llc|poland)|meta platforms|allegro|ceneo|trustmate|opineo|smsapi|getresponse|klaviyo|hotjar|cloudflare|microsoft|\bovh\b|home\.pl|cyber_?folks|nazwa\.pl|operator\w*|dostawc\w* usług płatnicz|agent\w* rozliczeniow|pośrednik\w*|przewoźnik\w*|kurier\w*|firm\w* kuriersk|biur\w* rachunkow|rzecznik|urz[aą]d|uokik|inspekcj\w*|sąd\w* polubown|ubezpieczyciel|bank\w* |depozyt\w*|giełd\w*|biur\w* informacji|\bbik\b|\bkrd\b|\bzus\b|\bgus\b/i;
// bez ogólnych "prowadzony" i "przedsiębiorca": występują przy każdej firmie ("rejestr przedsiębiorców prowadzony przez sąd")
const SELLER = /sprzedaw|sprzedając|właściciel\w*|(?:sklep\w*|serwis\w*|stron\w*)[^.\n]{0,60}prowadzon\w* przez|prowadząc\w* działalność|administrator\w*|usługodawc|dane firmy|dane sprzedawcy|firma:|wydawc|sklep internetowy|działający pod adresem/i;
const RETURN_ADDR = /zwrot|odesła|odsyła|reklamac|odstąpi|magazyn|wysyłk|wysyła|punkt\w* odbioru|showroom|sklep\w* stacjonarn|salon|butik stacjonarn|korespondenc|nadawc|odbior\w* osobist/i;
const FIRM_ADDR = /siedzib|adres\w* (?:firmy|przedsiębiorcy|sprzedawcy|wykonywania działalności|głównego miejsca|rejestrow)|zarejestrowan|z siedzibą|wpisan\w* do|\bNIP\b|\bREGON\b|\bKRS\b/i;
const FORMS = "sp\\.\\s?z\\s?o\\.\\s?o\\.|spółk\\w* z ograniczoną odpowiedzialnością|spółk\\w* akcyjn\\w*|prost\\w* spółk\\w* akcyjn\\w*|p\\.\\s?s\\.\\s?a\\.|s\\.\\s?a\\.|sp\\.\\s?k\\.|spółk\\w* komandytow\\w*|sp\\.\\s?j\\.|spółk\\w* jawn\\w*|s\\.\\s?c\\.|spółk\\w* cywiln\\w*|sp\\.\\s?p\\.|spółk\\w* partnersk\\w*";
const NAME_RE = new RegExp("([A-ZŁŚŻŹĆŃÓĘĄ0-9\"„][^\\n,;:()]{1,70}?\\s(?:" + FORMS + "))(?=[\\s,;.)]|$)", "giu");
const SOLE_RE = /prowadząc\w* działalność gospodarczą pod (?:firmą|nazwą)\s*:?\s*[„"]?([^\n,;”"]{2,90})/giu;
const LABEL_WORDS = "(?:[\\s:]+(?:firmy|sprzedawcy|spółki|sklepu|właściciela|nr|numer|UE|EU))?";
const NIP_RE = new RegExp("\\b(?:NIP|VAT(?:[\\s-]?(?:ID|UE|EU|PL))?|numer identyfikacji podatkowej)\\b" + LABEL_WORDS + "[^0-9A-Za-z\\n]{0,14}(?:PL[\\s-]?)?(\\d(?:[\\s-]?\\d){9})(?!\\d)", "gi");
const REGON_RE = new RegExp("\\bREGON\\b" + LABEL_WORDS + "[^0-9A-Za-z\\n]{0,14}(\\d(?:[\\s-]?\\d){8}(?:(?:[\\s-]?\\d){5})?)(?!\\d)", "gi");
const KRS_RE = /(?:\bKRS\b|Krajow\w* Rejestr\w* Sądow\w*)[^0-9\n]{0,90}?(\d{10})(?!\d)/gi;
const POST_RE = /(?<![\d-])(\d{2}-\d{3})(?![\d-])\s+([A-ZŁŚŻŹĆŃÓĘĄ][\p{L}-]*(?:[ -][A-ZŁŚŻŹĆŃÓĘĄ][\p{L}-]*){0,3})/gu;
const NOT_CITY = /^(?:NIP|KRS|REGON|NR|TEL|TELEFON|FAX|PL|VAT|BDO|PESEL|E-MAIL|EMAIL)$/i;
const ctxOf = (t, i, len, before = 220, after = 80) => t.slice(Math.max(0, i - before), Math.min(t.length, i + len + after)).replace(/\s+/g, " ").trim();
const lineBefore = (t, i, n) => t.slice(Math.max(0, i - n), i);
const lastPos = (re, s) => { let p = -1; for (const m of s.matchAll(new RegExp(re.source, "gi"))) p = m.index; return p; };
// w oknie przed numerem: co jest bliżej, wzmianka o operatorze/kurierze czy o sprzedawcy
function thirdOrSeller(win) {
  const tp = lastPos(THIRD, win), sp = lastPos(SELLER, win);
  return { third: tp >= 0 && tp > sp, seller: sp >= 0 && sp > tp - 40 };
}

// wynik dla jednej strony: kandydaci z kontekstem (bez oceniania, to robi resolve)
export function extractPage(html, pageUrl) {
  const fIdx = html.search(/<footer\b/i);
  const pre = fIdx > 0 ? htmlToText(html.slice(0, fIdx)) : htmlToText(html);
  const foot = fIdx > 0 ? htmlToText(html.slice(fIdx)) : "";
  const out = { nips: [], regons: [], krss: [], names: [], addrs: [], ld: [] };
  // dane strukturalne (JSON-LD): legalName, vatID, taxID
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const s = m[1];
    for (const [k, re] of [["vat", /"(?:vatID|taxID)"\s*:\s*"([^"]{5,30})"/g], ["legalName", /"legalName"\s*:\s*"([^"]{2,120})"/g]])
      for (const x of s.matchAll(re)) out.ld.push({ kind: k, value: decodeEntities(x[1]).trim() });
  }
  const scan = (t, where) => {
    const seen = new Set();
    const add = (arr, value, i, len, extra = {}) => {
      const key = value + ":" + Math.round(i / 400);
      if (seen.has(arr.length + key) || arr.length >= 25) return;
      seen.add(arr.length + key);
      arr.push({ value, where, ctx: ctxOf(t, i, len), ...thirdOrSeller(lineBefore(t, i, 350)), ...extra });
    };
    for (const m of t.matchAll(NIP_RE)) { const v = onlyDigits(m[1]); if (nipValid(v)) add(out.nips, v, m.index, m[0].length); }
    for (const m of t.matchAll(REGON_RE)) { const v = onlyDigits(m[1]); if (regonValid(v)) add(out.regons, regonNorm(v), m.index, m[0].length); }
    for (const m of t.matchAll(KRS_RE)) { const v = m[1]; if (krsValid(v)) add(out.krss, v, m.index, m[0].length); }
    for (const m of t.matchAll(NAME_RE)) {
      // flaga "i" łapie też słowa pisane małą literą: obcinamy je z przodu, nazwa zaczyna się wielką literą albo cyfrą
      const words = m[1].replace(/^[„"]/, "").replace(/\s+/g, " ").trim().split(" ");
      while (words.length > 1 && !/^[A-ZŁŚŻŹĆŃÓĘĄ0-9„"]/.test(words[0])) words.shift();
      // „Sprzedawcą jest X Sp. z o.o.” -> „X Sp. z o.o.”
      const v = words.join(" ").replace(/^.*?\s(?:jest|są|to)\s+/iu, "")
        .replace(/^(?:Sprzedawc\p{L}*|Właściciel\p{L}*|Administrator\p{L}*|Usługodawc\p{L}*|Firma|Sklep|Operator\p{L}*)\s+/iu, "");
      if (v.length >= 4 && /^[A-ZŁŚŻŹĆŃÓĘĄ0-9„"]/.test(v) && !new RegExp("^(?:" + FORMS + ")$", "iu").test(v))
        add(out.names, v, m.index, m[0].length, { third: THIRD.test(v) || THIRD.test(lineBefore(t, m.index, 60)), seller: SELLER.test(lineBefore(t, m.index, 120)) });
    }
    for (const m of t.matchAll(SOLE_RE)) {
      const v = m[1].split(/\s(?:wpisan|z siedzib|zarejestrowan|NIP|REGON|adres|ul\.|prowadząc|z miejscem|w\s+[A-ZŁŚŻŹĆŃÓĘĄ][a-ząćęłńóśźż]+,)/i)[0].trim().replace(/[.,]$/, "");
      if (v.length >= 3) add(out.names, v, m.index, m[0].length, { sole: true });
    }
    for (const m of t.matchAll(POST_RE)) {
      if (NOT_CITY.test(m[2].split(/[ -]/)[0]) || m[2].length < 3) continue;
      const before = lineBefore(t, m.index, 200), around = ctxOf(t, m.index, m[0].length, 200, 120);
      const kind = RETURN_ADDR.test(lineBefore(t, m.index, 160)) ? "zwrot" : FIRM_ADDR.test(around) || SELLER.test(before) ? "firma" : "";
      add(out.addrs, m[1], m.index, m[0].length, { city: m[2].trim(), kind, third: THIRD.test(lineBefore(t, m.index, 120)) });
    }
  };
  scan(pre, fIdx > 0 ? "treść" : "strona");
  if (foot) scan(foot, "stopka");
  return out;
}

// linki do podstron z danymi firmy, tylko z tej samej witryny
const CATS = [
  ["kontakt", /kontakt|contact/i, 2],
  ["regulamin", /regulamin|terms|warunki|zasady[\s_-]*sprzeda/i, 2],
  ["prywatność", /polityk\w*[\s_-]*prywatno|privacy|rodo/i, 1],
  ["o firmie", /o[\s_-]*nas|about|dane[\s_-]*firmy|impressum|informacje[\s_-]*o[\s_-]*firmie|legal[\s_-]*notice|nota[\s_-]*prawna/i, 1],
];
const FALLBACK = {
  "kontakt": ["/kontakt", "/contact", "/pages/kontakt", "/pages/contact", "/contact.php"],
  "regulamin": ["/regulamin", "/pages/regulamin", "/policies/terms-of-service", "/terms.php"],
  "prywatność": ["/polityka-prywatnosci", "/policies/privacy-policy"],
  "o firmie": ["/policies/legal-notice"],
};
export function discoverLinks(html, pageUrl, limit = 8) {
  const base = new URL(pageUrl), found = Object.fromEntries(CATS.map(c => [c[0], []]));
  for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    let u;
    try { u = new URL(decodeEntities(m[1]), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u.hostname, base.hostname) || /\.(pdf|jpe?g|png|webp|gif|zip|docx?)(\?|$)/i.test(u.pathname)) continue;
    u.hash = "";
    const label = u.pathname + " " + htmlToText(m[2]);
    for (const [cat, re] of CATS) if (re.test(label)) { if (!found[cat].includes(u.href) && u.href !== base.href) found[cat].push(u.href); break; }
  }
  const out = [];
  for (const [cat, , n] of CATS) {
    const list = found[cat].length ? found[cat].slice(0, n) : FALLBACK[cat].map(p => new URL(p, base).href);
    for (const href of list) if (!out.some(x => x.url === href)) out.push({ url: href, cat, guess: !found[cat].length });
  }
  // najpierw prawdziwe linki, potem zgadywane adresy
  return out.sort((a, b) => a.guess - b.guess).slice(0, limit);
}

// ---------- rejestry: formatowanie ----------
const up = s => String(s || "").trim();
export function krsAddress(a) {
  if (!a) return "";
  const nr = up(a.nrDomu) + (up(a.nrLokalu) ? "/" + up(a.nrLokalu) : "");
  const street = up(a.ulica) ? up(a.ulica) + " " + nr : up(a.miejscowosc) + " " + nr;
  const city = up(a.ulica) || !up(a.poczta) ? up(a.miejscowosc) : up(a.poczta);
  return (street.trim() + ", " + up(a.kodPocztowy) + " " + city).replace(/\s+/g, " ").replace(/^, /, "").trim();
}
const normName = s => String(s || "").toUpperCase().replace(/[„”"'.,]/g, " ")
  .replace(/SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ|SP Z O O/g, "SPZOO").replace(/SPÓŁKA AKCYJNA|\bS A\b/g, "SA")
  .replace(/SPÓŁKA KOMANDYTOWA|\bSP K\b/g, "SPK").replace(/SPÓŁKA JAWNA|\bSP J\b/g, "SPJ").replace(/\s+/g, " ").trim();
const postal = s => (String(s || "").match(/\d{2}-\d{3}/) || [""])[0];

// ---------- połączenie wyników stron i rejestrów ----------
// pages: [{url, cat, hits}] z extractPage; reg: {mf, krs} (odpowiedzi rejestrów albo null); choice: NIP wybrany ręcznie
export function rankNumbers(pages, field) {
  const map = new Map();
  for (const p of pages) for (const h of (p.hits?.[field] || [])) {
    const e = map.get(h.value) || { value: h.value, occ: [], pages: new Set() };
    e.occ.push({ url: p.url, cat: p.cat, where: h.where, ctx: h.ctx, third: !!h.third, seller: !!h.seller });
    e.pages.add(p.url);
    map.set(h.value, e);
  }
  return [...map.values()].map(e => {
    const third = e.occ.every(o => o.third);
    const score = (third ? -20 : 0) + e.pages.size * 2 + (e.occ.some(o => o.seller && !o.third) ? 4 : 0)
      + (e.occ.some(o => o.where === "stopka" && !o.third) ? 2 : 0) + (e.occ.some(o => /regulamin|kontakt|o firmie/.test(o.cat) && !o.third) ? 1 : 0);
    return { value: e.value, third, score, occ: e.occ.slice(0, 4), pages: e.pages.size };
  }).sort((a, b) => b.score - a.score);
}
export function pickIds(pages, choice) {
  const ld = pages.flatMap(p => (p.hits?.ld || []).filter(x => x.kind === "vat").map(x => onlyDigits(x.value)).filter(nipValid));
  const nips = rankNumbers(pages, "nips");
  for (const v of ld) { const e = nips.find(x => x.value === v); if (e) e.score += 3; else nips.push({ value: v, third: false, score: 3, occ: [{ url: pages[0]?.url, cat: "strona główna", where: "dane strukturalne", ctx: "vatID: " + v }], pages: 1 }); }
  nips.sort((a, b) => b.score - a.score);
  const regons = rankNumbers(pages, "regons"), krss = rankNumbers(pages, "krss");
  const own = x => x.filter(e => !e.third);
  const nip = choice && nipValid(choice) ? onlyDigits(choice) : own(nips)[0]?.value || "";
  return { nip, regon: own(regons)[0]?.value || "", krs: own(krss)[0]?.value || "", nips, regons, krss };
}
const where = o => (o.cat || "strona") + (o.where && o.where !== "treść" && o.where !== "strona" ? ", " + o.where : "");

export function resolve(pages, reg, ids) {
  const mf = reg.mf || null, conflicts = [], notes = [];
  let krs = reg.krs || null;
  if (krs && ids.nip && krs.nip && krs.nip !== ids.nip && !(mf && mf.krs === krs.krs)) {
    conflicts.push("Numer KRS ze strony (" + krs.krs + ") należy do innej firmy (" + krs.name + ", NIP " + krs.nip + ") niż NIP ze strony (" + ids.nip + "). Danych z tego KRS nie używam.");
    krs = null;
  }
  const fields = {}, info = {};
  const nipOcc = ids.nips.find(x => x.value === ids.nip);
  const pageSrc = e => e ? e.occ.map(o => ({ label: "strona: " + where(o), url: o.url, ctx: o.ctx })) : [];
  // NIP
  if (ids.nip) {
    const ok = !!mf || !!(krs && krs.nip === ids.nip);
    fields.cNip = { value: ids.nip, verified: ok, sources: [...(mf ? [{ label: "Biała lista VAT" }] : []), ...(krs && krs.nip === ids.nip ? [{ label: "KRS" }] : []), ...pageSrc(nipOcc)] };
    if (!ok) notes.push("NIP " + ids.nip + " jest na stronie, ale nie ma go w Białej liście VAT ani w KRS. Firma może być zwolniona z VAT: sprawdź ją w CEIDG, zanim użyjesz tego NIP.");
  } else if (krs && nipValid(krs.nip)) fields.cNip = { value: krs.nip, verified: true, sources: [{ label: "KRS" }] };
  // nazwa: KRS, potem Biała lista
  const name = krs?.name || mf?.name || "";
  if (name) fields.cName = { value: name, verified: true, sources: [...(krs?.name ? [{ label: "KRS" }] : []), ...(mf?.name ? [{ label: "Biała lista VAT" }] : [])] };
  // REGON
  const regon = regonNorm(mf?.regon || krs?.regon || "");
  if (regonValid(regon)) fields.cRegon = { value: regon, verified: true, sources: [...(mf?.regon ? [{ label: "Biała lista VAT" }] : []), ...(krs?.regon ? [{ label: "KRS" }] : [])] };
  // adres przedsiębiorcy: tylko z rejestru (siedziba z KRS, inaczej adres z Białej listy)
  const addr = krs?.address || mf?.workingAddress || mf?.residenceAddress || "";
  if (addr) fields.cAddr = { value: addr, verified: true, sources: [{ label: krs?.address ? "KRS (adres siedziby)" : mf?.workingAddress ? "Biała lista VAT (adres prowadzenia działalności)" : "Biała lista VAT (adres siedziby)" }] };
  // informacje bez pól w formularzu
  const krsNo = krs?.krs || mf?.krs || "";
  if (krsNo) info.krs = { value: krsNo, sources: [krs ? "KRS" : "Biała lista VAT"] };
  if (krs?.form) info.form = { value: krs.form, sources: ["KRS"] };
  else if (mf && !krsNo && /SPÓŁKA CYWILNA|\bS\.?\s?C\.?$/i.test(mf.name)) info.form = { value: "spółka cywilna", sources: ["nazwa w Białej liście VAT"] };
  else if (mf && !krsNo) info.form = { value: "", note: "Brak w KRS, więc to nie spółka handlowa (najpewniej działalność w CEIDG albo spółka cywilna). Formy prawnej nie zgaduję." };
  const sole = pages.filter(p => p.cat !== "prywatność").flatMap(p => (p.hits?.names || []).filter(n => n.sole && !n.third).map(n => ({ ...n, url: p.url, cat: p.cat })))[0];
  if (sole && mf && !krsNo) info.trade = { value: sole.value, sources: ["strona: " + where(sole) + " (niepotwierdzone w rejestrze)"] };
  if (mf?.statusVat) info.vat = { value: mf.statusVat, sources: ["Biała lista VAT"] };
  // sprzeczności
  const sellerish = x => !x.third && x.occ.some(o => !o.third && (o.seller || o.where === "stopka" || o.where === "dane strukturalne"));
  const ownN = ids.nips.filter(sellerish);
  if (ownN.length > 1) conflicts.push("Na stronie są różne NIP-y: " + ownN.map(x => x.value + " (" + x.occ.map(where).slice(0, 2).join(", ") + ")").join(", ") + ". Wybrany: " + (ids.nip || "żaden") + ".");
  // „Zwolniony” to zwykły status firmy zwolnionej z VAT, nie sprzeczność; inne (np. wykreślony) wymagają sprawdzenia
  if (mf?.statusVat === "Zwolniony") notes.push("Firma jest zwolniona z VAT (status w Białej liście: Zwolniony). To nie błąd.");
  else if (mf?.statusVat && mf.statusVat !== "Czynny") conflicts.push("Status VAT w Białej liście: " + mf.statusVat + ".");
  if (mf && krs && normName(mf.name) !== normName(krs.name)) conflicts.push("Nazwa w Białej liście („" + mf.name + "”) różni się od nazwy w KRS („" + krs.name + "”). Do umowy użyj nazwy z KRS.");
  if (mf && krs && mf.nip && krs.nip && mf.nip !== krs.nip) conflicts.push("NIP w Białej liście (" + mf.nip + ") różni się od NIP w KRS (" + krs.nip + ").");
  if (mf && krs && postal(mf.workingAddress || mf.residenceAddress) && postal(krs.address) && postal(mf.workingAddress || mf.residenceAddress) !== postal(krs.address))
    notes.push("Adres w Białej liście (" + (mf.workingAddress || mf.residenceAddress) + ") jest inny niż siedziba w KRS. Do umowy wstawiam siedzibę z KRS.");
  const ownR = ids.regons.filter(sellerish), ownK = ids.krss.filter(sellerish);
  if (regon && ownR.length && !ownR.some(x => x.value === regon)) conflicts.push("REGON na stronie (" + ownR.map(x => x.value).join(", ") + ") nie zgadza się z rejestrem (" + regon + ").");
  if (krsNo && ownK.length && !ownK.some(x => x.value === krsNo)) conflicts.push("KRS na stronie (" + ownK.map(x => x.value).join(", ") + ") nie zgadza się z rejestrem (" + krsNo + ").");
  if (!krsNo && ownK.length) notes.push("Na stronie jest numer KRS " + ownK[0].value + ", ale rejestr go nie potwierdził.");
  // nazwy firm ze strony porównane z rejestrem
  if (name) {
    const key = normName(name).split(" ").filter(w => w.length > 2 && !/^(SPZOO|SA|SPK|SPJ)$/.test(w));
    // polityka prywatności wymienia wiele firm (dostawców, administratorów danych), więc jej nie bierzemy
    const pn = pages.filter(p => p.cat !== "prywatność").flatMap(p => (p.hits?.names || []).filter(n => !n.third && n.seller).map(n => ({ ...n, url: p.url, cat: p.cat })));
    const odd = pn.filter(n => !key.some(w => normName(n.value).includes(w)));
    const uniq = [...new Map(odd.map(n => [normName(n.value), n])).values()].slice(0, 3);
    if (uniq.length && key.length) conflicts.push("Na stronie jako sprzedawca pojawia się też: " + uniq.map(n => "„" + n.value + "” (" + where(n) + ")").join(", ") + ". Rejestr: „" + name + "”.");
  }
  // adresy ze strony: tylko do porównania
  const pa = pages.filter(p => p.cat !== "prywatność").flatMap(p => (p.hits?.addrs || []).filter(a => !a.third).map(a => ({ ...a, url: p.url, cat: p.cat })));
  const regPost = postal(addr);
  const firmOther = [...new Map(pa.filter(a => a.kind === "firma" && regPost && a.value !== regPost).map(a => [a.value, a])).values()];
  if (firmOther.length) conflicts.push("Adres przy danych firmy na stronie (" + firmOther.map(a => a.value + " " + a.city + ", " + where(a)).slice(0, 2).join("; ") + ") ma inny kod niż adres z rejestru (" + regPost + "). Może to być adres zwrotów, magazynu albo nieaktualne dane: do umowy idzie adres z rejestru.");
  const ret = [...new Map(pa.filter(a => a.kind === "zwrot" && a.value !== regPost).map(a => [a.value, a])).values()];
  if (ret.length) notes.push("Adres zwrotów lub wysyłki na stronie: " + ret.map(a => a.value + " " + a.city).slice(0, 2).join("; ") + ". Nie jest używany jako adres przedsiębiorcy.");
  if (!addr && pa.some(a => a.kind === "firma")) notes.push("Rejestr nie podał adresu. Adres ze strony nie jest wstawiany, bo nie da się go potwierdzić.");
  if (!ids.nip && !krs) notes.push("Nie znalazłem na stronie NIP ani numeru KRS sprzedawcy.");
  return { fields, info, conflicts, notes, candidates: { nips: ids.nips.slice(0, 6).map(x => ({ value: x.value, third: x.third, chosen: x.value === ids.nip, where: x.occ.map(where).slice(0, 3), ctx: x.occ[0]?.ctx || "" })) } };
}

// ---------- sieć ----------
// ---------- rejestr domen .pl (NASK, RDAP): abonent domeny ----------
// Darmowe, oficjalne, bez klucza; rdap.dns.pl pozwala na zapytania prosto z przeglądarki (CORS).
// Abonent domeny nie musi być sprzedawcą, więc te dane tylko podpowiadają, czego szukać: nigdy nie trafiają do formularza.
const PL_SLD = new Set(["com", "net", "org", "info", "biz", "edu", "gov", "mil", "waw", "priv", "media", "art", "shop", "sklep", "auto", "nom"]);
export function rdapDomains(raw) {
  const u = safeUrl(raw); if (!u) return [];
  const labels = baseHost(u.hostname).split(".");
  if (labels[labels.length - 1] !== "pl" || labels.length < 2) return [];
  const out = [];
  for (let i = 0; i <= labels.length - 2; i++) {
    const rest = labels.slice(i);
    if (rest.length === 2 && PL_SLD.has(rest[0])) break; // samo „com.pl”
    out.push(rest.join("."));
    if (out.length === 2) break;
  }
  return out;
}
const vget = (v, k) => (v.find(x => x[0] === k) || [])[3];
export function rdapOwner(json, domain) {
  const ent = (json && json.entities || []).find(e => (e.roles || []).includes("registrant"));
  const v = ent && ent.vcardArray && ent.vcardArray[1];
  if (!Array.isArray(v)) return null;
  const kind = String(vget(v, "kind") || ""), name = String(vget(v, "fn") || vget(v, "org") || "").trim();
  if (kind !== "org" || !name) return { domain, hidden: true }; // osoba prywatna: NASK nie pokazuje danych
  const a = vget(v, "adr"), parts = Array.isArray(a) ? a.map(x => String(x || "").trim()) : [];
  const address = [parts[2], [parts[5], parts[3]].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return { domain, name, address };
}
export async function domainOwner(site, fetchFn = fetch) {
  for (const d of rdapDomains(site)) {
    const r = await fetchFn("https://rdap.dns.pl/domain/" + encodeURIComponent(d), { headers: { accept: "application/rdap+json" }, credentials: "omit", referrerPolicy: "no-referrer" });
    if (r.status === 404) continue;
    if (!r.ok) return { domain: d, error: "rejestr domen: błąd " + r.status };
    return rdapOwner(await r.json(), d);
  }
  return null;
}
// Jeden wpisany numer: KRS zaczyna się od zera (np. 0000347061), NIP nigdy (kod urzędu skarbowego 101-998).
export function manualId(raw) {
  const d = onlyDigits(raw);
  if (/^0\d{9}$/.test(d) && krsValid(d)) return { krs: d };
  if (nipValid(d)) return { nip: d };
  return null;
}
const nameKey = s => normName(String(s || "").replace(/[„”"'.,]/g, " ").replace(/\s+/g, " ")).replace(/ /g, "");
export const sameName = (a, b) => { const x = nameKey(a); return !!x && x === nameKey(b); };

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_BYTES = 2_000_000;
export async function fetchPage(raw) {
  let u = safeUrl(raw);
  if (!u) return { error: "zły adres strony" };
  const jar = new Map(); // ciasteczka tylko na czas tych przekierowań (część sklepów bez nich zapętla przekierowania)
  for (let hop = 0; hop < 8; hop++) {
    let r;
    try {
      r = await fetch(u.href, { redirect: "manual", signal: AbortSignal.timeout(12000),
        headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "accept-language": "pl-PL,pl;q=0.9,en;q=0.8",
          ...(jar.size ? { cookie: [...jar].map(([k, v]) => k + "=" + v).join("; ") } : {}) } });
    } catch (e) {
      // częsty przypadek: certyfikat tylko dla www
      if (hop === 0 && !u.hostname.startsWith("www.")) { u = new URL(u.href); u.hostname = "www." + u.hostname; hop = -1; continue; }
      return { url: u.href, error: "strona nie odpowiada albo ma błędny certyfikat" };
    }
    const sc = typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : (r.headers.get("set-cookie") ? [r.headers.get("set-cookie")] : []);
    for (const c of sc) { const m = c.match(/^\s*([^=;\s]+)=([^;]*)/); if (m && jar.size < 30) jar.set(m[1], m[2]); }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      const next = safeUrl(new URL(r.headers.get("location"), u).href);
      if (!next) return { url: u.href, error: "przekierowanie na niedozwolony adres" };
      u = next; continue;
    }
    // 403, 421, 429, 503: sklep (albo jego platforma) nie wpuszcza zapytań z serwerów Cloudflare, choć w przeglądarce działa
    if (r.status >= 400) return { url: u.href, status: r.status, blocked: [403, 421, 429, 503].includes(r.status),
      error: [403, 421, 429, 503].includes(r.status) ? "sklep nie wpuszcza zapytań z serwera (kod " + r.status + ")" : "brak strony (" + r.status + ")" };
    const type = (r.headers.get("content-type") || "").toLowerCase();
    if (type && !/html|xml|text\/plain/.test(type)) return { url: u.href, error: "to nie jest strona HTML" };
    const bytes = await readLimited(r);
    let cs = (type.match(/charset=([\w-]+)/) || [])[1] || "";
    if (!cs) { const head = new TextDecoder().decode(bytes.subarray(0, 4000)); cs = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1] || "utf-8"; }
    let html;
    try { html = new TextDecoder(cs.toLowerCase()).decode(bytes); } catch { html = new TextDecoder().decode(bytes); }
    return { url: u.href, status: r.status, html };
  }
  return { url: u.href, error: "za dużo przekierowań" };
}
async function readLimited(r) {
  const reader = r.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks = []; let n = 0;
  while (n < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); n += value.length;
  }
  if (n >= MAX_BYTES) reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(n, MAX_BYTES)); let o = 0;
  for (const c of chunks) { const part = c.subarray(0, out.length - o); out.set(part, o); o += part.length; if (o >= out.length) break; }
  return out;
}
const todayWaw = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date());
async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { accept: "application/json" } });
  if (r.status === 404) return { notFound: true, status: r.status };
  // 400 to nie „brak firmy”: Biała lista tak zgłasza np. przekroczony limit albo zły parametr. Pokazujemy błąd, zamiast udawać, że firmy nie ma.
  if (r.status === 400) { const b = await r.json().catch(() => ({})); throw new Error("rejestr odpowiedział 400" + (b.message ? ": " + String(b.message).slice(0, 160) : "")); }
  if (!r.ok) throw new Error("rejestr odpowiedział " + r.status);
  return r.json();
}
export async function mfLookup({ nip, regon }) {
  const path = nip ? "nip/" + nip : "regon/" + regon;
  const b = await getJson("https://wykazpodatnikowvat.mf.gov.pl/api/search/" + path + "?date=" + todayWaw());
  const s = b?.result?.subject;
  if (!s) return null;
  return { name: String(s.name || "").replace(/\s+/g, " ").trim(), nip: s.nip || "", regon: s.regon || "", krs: s.krs || "", statusVat: s.statusVat || "",
    workingAddress: s.workingAddress || "", residenceAddress: s.residenceAddress || "" };
}
export async function krsLookup(krs) {
  for (const rej of ["P", "S"]) {
    const b = await getJson("https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/" + krs + "?rejestr=" + rej + "&format=json");
    if (b?.notFound) continue;
    const d = b?.odpis?.dane?.dzial1;
    if (!d?.danePodmiotu) continue;
    const p = d.danePodmiotu;
    return { krs, name: String(p.nazwa || "").replace(/\s+/g, " ").trim(), form: p.formaPrawna || "", nip: p.identyfikatory?.nip || "", regon: regonNorm(p.identyfikatory?.regon || ""),
      address: krsAddress(d.siedzibaIAdres?.adres) };
  }
  return null;
}

// ---------- rejestry dla wybranych numerów ----------
export async function registryLookup({ nip, regon, krs }) {
  const reg = { mf: null, krs: null, errors: [] };
  nip = nipValid(nip) ? onlyDigits(nip) : ""; regon = regonValid(regon) ? regonNorm(regon) : ""; krs = krsValid(krs) ? onlyDigits(krs) : "";
  try {
    if (nip) reg.mf = await mfLookup({ nip });
    else if (regon) reg.mf = await mfLookup({ regon });
  } catch (e) { reg.errors.push("Biała lista VAT: " + e.message); }
  const krsNo = reg.mf?.krs || (reg.mf ? "" : krs);
  try { if (krsValid(krsNo)) reg.krs = await krsLookup(onlyDigits(krsNo)); } catch (e) { reg.errors.push("KRS: " + e.message); }
  // KRS ze strony, gdy rejestr VAT nic nie dał albo podał inny numer
  if (!reg.krs && krs && krs !== krsNo) {
    try { reg.krs = await krsLookup(krs); } catch (e) { reg.errors.push("KRS: " + e.message); }
  }
  return reg;
}

// ---------- trasy API ----------
// Worker tylko pobiera stronę i pyta rejestry (mało procesora, limit planu Free to 10 ms).
// Analiza HTML (extractPage, discoverLinks, pickIds, resolve) działa w przeglądarce: ten sam plik jest serwowany jako /company.js.
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
export async function companyPage(body) {
  const p = await fetchPage(body.url);
  if (p.error) return json({ url: p.url || String(body.url || "").slice(0, 300), error: p.error, blocked: !!p.blocked });
  return json({ url: p.url, html: p.html });
}
export async function companyRegistry(body) {
  return json(await registryLookup({ nip: body.nip, regon: body.regon, krs: body.krs }));
}
