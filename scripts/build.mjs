// Kopiuje pliki strony do dist/ (tylko to trafia na Cloudflare jako pliki statyczne).
import { cpSync, rmSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const f of ["index.html", "useme.js", "icon.png", "vendor"]) cpSync(join(root, f), join(dist, f), { recursive: true });
// analiza stron sklepu działa w przeglądarce, ten sam kod co w testach
cpSync(join(root, "worker", "company.js"), join(dist, "company.js"));
console.log("dist/ gotowe");
