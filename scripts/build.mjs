// Kopiuje pliki strony do dist/ (tylko to trafia na Cloudflare jako pliki statyczne).
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const f of ["index.html", "useme.js", "icon.png", "vendor"]) cpSync(join(root, f), join(dist, f), { recursive: true });
// analiza stron sklepu działa w przeglądarce, ten sam kod co w testach
cpSync(join(root, "worker", "company.js"), join(dist, "company.js"));
// Adresy skryptów ze skrótem zawartości: nowa strona nigdy nie dostanie starego skryptu z pamięci podręcznej
// (przeglądarka, iPhone, krawędź Cloudflare), bo każda wersja ma inny adres.
const hash = f => createHash("sha256").update(readFileSync(join(dist, f))).digest("hex").slice(0, 10);
const page = join(dist, "index.html");
let html = readFileSync(page, "utf8");
const pin = (from, to) => { if (!html.includes(from)) throw new Error("build: brak " + from); html = html.split(from).join(to); };
pin('<script src="useme.js"></script>', `<script src="useme.js?v=${hash("useme.js")}"></script>`);
pin('import("./company.js")', `import("./company.js?v=${hash("company.js")}")`);
writeFileSync(page, html);
console.log("dist/ gotowe");
