// Monta a pasta dist/, que a Vercel publica. O endereço e a chave pública do Supabase vêm das variáveis de ambiente.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, ""), chave = (process.env.SUPABASE_PUBLISHABLE_KEY || "").trim();
if (/^sb_secret_/.test(chave) || (chave.split(".").length === 3 && JSON.parse(Buffer.from(chave.split(".")[1], "base64url")).role === "service_role")) {
  console.error("SUPABASE_PUBLISHABLE_KEY recebeu a chave secreta. Use a chave pública (sb_publishable_...): esta chave vai para o navegador.");
  process.exit(1);
}
if (!url || !chave) console.warn("Aviso: SUPABASE_URL ou SUPABASE_PUBLISHABLE_KEY não definida. O site abre, mas ninguém consegue entrar.");

fs.rmSync("dist", { recursive: true, force: true });
fs.mkdirSync("dist/lib", { recursive: true });
for (const f of ["index.html", "entrada.js", "portal.js", "mapa.js"]) fs.copyFileSync(`src/${f}`, `dist/${f}`);
const nm = "node_modules/";
for (const [de, para] of Object.entries({
  "@supabase/supabase-js/dist/umd/supabase.js": "supabase.js", "chart.js/dist/chart.umd.min.js": "chart.js", "leaflet/dist/leaflet.js": "leaflet.js",
  "jspdf/dist/jspdf.umd.min.js": "jspdf.js", "lucide/dist/umd/lucide.min.js": "lucide.js"
})) fs.copyFileSync(nm + de, `dist/lib/${para}`);

// Estilo: só as classes usadas, com o Leaflet e a fonte no mesmo arquivo.
execFileSync(process.execPath, [nm + "@tailwindcss/cli/dist/index.mjs", "-i", "src/estilo.css", "-o", "dist/estilo.css", "--minify"], { stdio: "inherit" });
let fonte = fs.readFileSync(nm + "@fontsource-variable/archivo/wdth.css", "utf8");
for (const [, arq] of fonte.matchAll(/url\(\.\/files\/([^)]+)\)/g)) fs.copyFileSync(`${nm}@fontsource-variable/archivo/files/${arq}`, `dist/lib/${arq}`);
fonte = fonte.replace(/\.\/files\//g, "lib/");
const leaflet = fs.readFileSync(nm + "leaflet/dist/leaflet.css", "utf8").replace(/url\(images\/[^)]+\)/g, "none");
fs.writeFileSync("dist/estilo.css", fonte + leaflet + fs.readFileSync("dist/estilo.css", "utf8"));

fs.writeFileSync("dist/config.js", `window.CONFIG = ${JSON.stringify({ url, chave })};\n`);
console.log("Site montado em dist/");
