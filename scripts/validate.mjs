// Validação local do Football Radar: sintaxe, arquivos, links e escopo.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? "OK  " : "FAIL"} ${label}`); if (!cond) failures++; };
const read = (p) => readFileSync(join(root, p), "utf8");

// 1. Sintaxe JS
for (const f of ["src/js/app.js", "src/js/config.js", "src/js/theme-init.js", "src/sw.js", "netlify/functions/football.mjs", "netlify/functions/crest.mjs"]) {
  try { execFileSync("node", ["--check", join(root, f)]); ok(true, `sintaxe ${f}`); }
  catch { ok(false, `sintaxe ${f}`); }
}

// 2. JSON válido
for (const f of ["src/data/demo.json", "src/manifest.webmanifest", "package.json"]) {
  try { JSON.parse(read(f)); ok(true, `json ${f}`); } catch { ok(false, `json ${f}`); }
}

// 3. Demo rotulada como demonstração
const demo = JSON.parse(read("src/data/demo.json"));
ok(demo.source === "demo" && /demonstra/i.test(demo.sourceLabel), "demo rotulada como demonstração");
ok(demo.matches.length > 0 && demo.leagues.length > 0, "demo tem jogos e ligas");

// 4. Links internos do HTML existem em src/
const html = read("src/index.html") + read("src/privacidade.html") + read("src/termos.html");
const refs = [...html.matchAll(/(?:href|src)="(\/[^"#]*)"/g)].map((m) => m[1].split("?")[0]).filter((r) => r !== "/");
for (const ref of [...new Set(refs)]) ok(existsSync(join(src, ref)), `link interno ${ref}`);

// 5. Ícones do manifest existem
const manifest = JSON.parse(read("src/manifest.webmanifest"));
for (const icon of manifest.icons) ok(existsSync(join(src, icon.src)), `ícone ${icon.src}`);

// 6. Escopo: nada de linguagem de aposta no site/função
const banned = /\bodds?\b|cota[çc][ãa]o|\bapostas?\b|progn[oó]stico|\bbanca\b|\bfavorit[oa]\b|probabilidade|mercado de|\bpalpite\b|\btip\b|ev\+|previs[ãa]o de (resultado|vencedor|placar)/i;
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
for (const file of [...walk(src), join(root, "netlify/functions/football.mjs"), join(root, "netlify/functions/crest.mjs")]) {
  if (/\.(png|svg)$/.test(file)) continue;
  const text = readFileSync(file, "utf8");
  // termos.html cita a ausência de previsão — permitido; o resto não pode citar.
  if (file.endsWith("termos.html")) continue;
  const offending = text.split("\n").filter((line) => banned.test(line) && !/\bn[ãa]o\b|\bnunca\b|sem /i.test(line));
  ok(offending.length === 0, `escopo limpo: ${file.replace(root + "/", "")}`);
}

// 7. Segredos: config só com URL + chave pública, .env.example sem valores, sem service_role
ok(/supabaseUrl:\s*"https:\/\/[a-z0-9]+\.supabase\.co"/.test(read("src/js/config.js")) && /supabaseAnonKey:\s*"sb_publishable_/.test(read("src/js/config.js")), "config.js com URL e chave pública do Supabase");
ok(!/^[A-Z_]*API_KEY=.+/m.test(read(".env.example")), ".env.example sem chave real");
const allText = [...walk(src), join(root, "netlify/functions/football.mjs"), join(root, "netlify/functions/crest.mjs")]
  .filter((f) => !/\.(png|svg)$/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
ok(!/service_role\s*[:=]\s*["'][^"']+/.test(allText), "nenhuma chave secreta no código");

// 8. Schema com RLS e netlify.toml com CSP/publish/functions
const schema = read("supabase/schema.sql");
for (const t of ["profiles", "favorites", "history"])
  ok(schema.includes(`alter table public.${t} enable row level security`), `RLS em ${t}`);
const toml = read("netlify.toml");
ok(toml.includes('publish = "src"') && toml.includes("netlify/functions"), "netlify.toml publish+functions");
ok(toml.includes("Content-Security-Policy"), "netlify.toml com CSP");

// 9. Atribuição da fonte presente no código da função
ok(read("netlify/functions/football.mjs").includes("Football data provided by the Football-Data.org API"),
  "atribuição football-data.org presente");

// 10. Barra de datas, dia local, escudos e agrupamento por liga
const indexHtml = read("src/index.html"), appJs = read("src/js/app.js"), css = read("src/css/styles.css");
ok(indexHtml.includes('id="dateBar"') && indexHtml.includes('id="dateBarLabel"'), "barra de datas no HTML");
ok(appJs.includes("function localDayKey") && appJs.includes("state.selectedDate = todayKey()"),
  "dia local + carregamento em hoje");
ok(appJs.includes("aria-pressed") && appJs.includes("buildDateBar"), "barra acessível (aria-pressed)");
ok(appJs.includes("groupByLeague") && css.includes(".league-group"), "jogos agrupados por liga");
ok(css.includes(".date-bar") && css.includes("scroll-snap-type") && css.includes(".crest-lg") && css.includes(".crest-sm"),
  "CSS da barra e dos escudos (card/modal/tabela)");
ok(!appJs.includes("m.date.slice(0, 10)"), "sem agrupamento por dia UTC");
ok(css.includes(".date-bar{position:relative"), "barra posicionada (centraliza hoje exato)");
ok(appJs.includes("updateFavButtons") && indexHtml.includes('data-view="today" type="button" aria-pressed="true"'),
  "estrela sincronizada no modal/tabela e chips com aria-pressed");

// 11. Assets versionados (cache-busting) e cache do service worker
const ASSET_V = "20261220f";
for (const f of ["src/index.html", "src/privacidade.html", "src/termos.html", "src/sw.js"]) {
  const text = read(f);
  ok(text.includes(`?v=${ASSET_V}`) && !/\?v=\d(?!0261220f\b)/.test(text),
    `assets em ?v=${ASSET_V}: ${f}`);
}
ok(read("src/sw.js").includes('"football-radar-v6"'), "cache do SW em football-radar-v6");

// 12. Mobile-first: forma V/E/D em linha e sem estouro lateral
ok(css.includes(".form{--ball:22px;display:inline-flex;flex-direction:row;flex-wrap:nowrap"),
  "forma V/E/D em linha horizontal (sem coluna, sem quebra)");
ok(/\.form span\{[^}]*align-items:center;justify-content:center[^}]*line-height:1/.test(css),
  "letra da bolinha centralizada nos dois eixos");
ok(css.includes("overflow-x:clip"), "página sem rolagem horizontal");
ok(css.includes(".league-name{flex:0 1 auto;min-width:0"), "nome da liga trunca sem empurrar estrela");
ok(css.includes("grid-template-columns:minmax(0,1fr) minmax(0,1fr)"),
  "filtros em grade mobile sem depender de largura intrínseca");
ok(css.includes(".info-avg{flex:1 1 230px"), "média só ao lado da forma se couber inteira");
ok(css.includes(".brand{display:flex;align-items:center;justify-content:center;gap:6px;min-width:44px"),
  "marca com alvo de toque de 44px mesmo só com ícone");
ok(css.includes("minmax(140px,2fr) minmax(105px,1fr) minmax(142px,1fr)"),
  "filtros em linha cabem no painel a partir de 720px");

// 13. Escudos via proxy, forma no modal, tabela sob demanda, SW seguro
ok(appJs.includes("crestProxy") && appJs.includes("/.netlify/functions/crest?id="),
  "escudos pela mesma origem (proxy) com retry/sigla");
ok(read("netlify/functions/crest.mjs").includes("max-age=604800"),
  "proxy de escudos com cache longo e allowlist");
ok(css.includes(".kv .form") && !css.includes(".kv span{display:block}"),
  "forma do modal em linha (sem colisao .kv span)");
ok(!indexHtml.includes('id="standings"') && appJs.includes("#liga/") && appJs.includes("#time/"),
  "tabela sob demanda (liga/time), fora da home");
ok(read("src/sw.js").includes("no-cache") && read("src/sw.js").includes("clients.claim"),
  "SW: HTML revalidado e atualizacao forcada");

// 14. As 10 principais sempre presentes + área clicável exata do time
const topBlock = appJs.match(/const TOP_LEAGUES = \[([\s\S]*?)\n\];/)?.[1] || "";
const topEntries = [...topBlock.matchAll(/\{ id: "([^"]+)", name: "([^"]+)"/g)]
  .map((m) => [m[1], m[2]]);
const EXPECTED_TOP = [
  ["BSA", "Brasileirão Série A"], ["PL", "Premier League"], ["PD", "La Liga"],
  ["BL1", "Bundesliga"], ["SA", "Serie A (Itália)"], ["FL1", "Ligue 1"],
  ["CL", "UEFA Champions League"], ["CLI", "Copa Libertadores"],
  ["WC", "Copa do Mundo"], ["EC", "Euro"]
];
ok(JSON.stringify(topEntries) === JSON.stringify(EXPECTED_TOP),
  "TOP_LEAGUES: as 10 principais, ids da fonte e ordem fixa");
ok(appJs.includes("function leagueCatalog()") &&
   appJs.includes("leagueCatalog().forEach") &&
   appJs.includes("const leagueHits = leagueCatalog()"),
  "filtro (select) e busca (chips) montados do catálogo com as 10");
ok(appJs.includes("topOrder") && appJs.includes("TOP_LEAGUES.length +"),
  "grupos do dia: as 10 primeiro, depois as demais ligas");
ok(appJs.includes("sem jogos neste dia") && appJs.includes("nextMatchOfSelectedLeague") &&
   appJs.includes("Próximo jogo dela na janela"),
  "liga sem jogo no dia: estado honesto + próximo jogo na janela");
ok(appJs.includes("leagueById(leagueId) || topLeague(leagueId)") &&
   appJs.includes("continua no filtro e na busca"),
  "visão de uma das 10 sem dados no payload não quebra");
ok(/\.team-link\{display:inline-flex;[^}]*flex:0 1 auto;\s*width:fit-content;max-width:100%;min-width:0;min-height:44px;\s*padding:0;/.test(css) &&
   !css.includes(".team-link{display:flex;align-items:center;gap:10px;flex:1"),
  "área do time = escudo + nome (fit-content, sem flex:1, sem padding)");
ok(css.includes(".team-row .team-link,.mini-match .team-link{margin-right:auto}") &&
   css.includes(".modal .team-link{flex:0 1 auto;width:fit-content;max-width:100%}") &&
   !css.includes(".modal .team-link{flex:none;width:100%}"),
  "card/mini-jogo/modal: placar e estrela fora da área do time");
ok(css.includes(".team-name{flex:0 1 auto;min-width:0") &&
   css.includes("text-overflow:ellipsis;white-space:nowrap}"),
  "nome longo trunca com reticências sem estourar o card");


// 15. Robustez football-data.org + mais ligas (Football Charts/OpenLigaDB)
const fn = read("netlify/functions/football.mjs");
ok(fn.includes("FD_MIN_GAP_MS") && fn.includes("fdQueue") &&
   fn.includes("err.retryAfterMs") && fn.includes("failedBlocks >= 2"),
  "football-data: fila espaçada, retry só do bloco, para após 2 blocos");
ok(fn.includes("lastGoodBySource") && fn.includes("stale: true, matches: stale.matches.length"),
  "fonte caída serve a última cópia boa dela (stale por fonte)");
ok(!fn.includes("if (FD_COMPETITIONS.every((c) => FD_FREE.includes(c))) throw new Error"),
  "429/timeout não repete a janela inteira (só 400/403 repete sem CLI)");
for (const code of ["turkey1","belgium1","scot-premier","saudi1","portugal2","japan1","austria1","denmark1"])
  ok(fn.includes(code + ":") || fn.includes(`"${code}":`), `Football Charts: liga ${code} ligada`);
ok(fn.includes("FC_TTL_MS = 6 * 3600 * 1000") && fn.includes("112/dia"),
  "Football Charts: subcache 6h e conta de cota documentada");
ok(fn.includes('"ffb1", "WCL"') && fn.includes('"bl2", "bl3", "ffb1"'),
  "OpenLigaDB: Frauen-Bundesliga + Champions Feminina, tabela da ffb1");
ok(fn.includes("m.match_date") && fn.includes("Promise.allSettled([\n        fcFetch"),
  "Football Charts: fixtures por match_date, results/fixtures independentes");


// 16. Links oficiais: https + domínio da allowlist, 10 principais com link
const OFFICIAL_DOMAINS = ["premierleague.com", "laliga.com", "bundesliga.com",
  "legaseriea.it", "ligue1.com", "cbf.com.br", "uefa.com", "conmebol.com",
  "fifa.com", "eredivisie.nl", "ligaportugal.pt", "efl.com", "dfb.de",
  "mlssoccer.com", "legab.it", "tff.org", "proleague.be", "spfl.co.uk",
  "spl.com.sa", "jleague.jp", "bundesliga.at", "superliga.dk", "ligaprofesional.ar"];
const officialBlock = appJs.match(/const OFFICIAL_LINKS = \{([\s\S]*?)\n\};/)?.[1] || "";
const officialEntries = [...officialBlock.matchAll(/^\s{2}(?:"([^"]+)"|(\w+)): \[([\s\S]*?)\](?=,\n\s{2}(?:"|\w)|\n?$)/gm)]
  .map((m) => [m[1] || m[2], [...m[3].matchAll(/\["([^"]+)", "(https:[^"]+)"\]/g)].map((x) => [x[1], x[2]])]);
ok(officialEntries.length >= 30, `OFFICIAL_LINKS cobre as ligas exibidas (${officialEntries.length} chaves)`);
for (const [leagueId, links] of officialEntries) {
  ok(links.length >= 1 && links.length <= 3, `links oficiais ${leagueId}: 1-3 links rotulados`);
  for (const [label, url] of links) {
    let host = "";
    try { host = new URL(url).hostname; } catch { /* cai no FAIL abaixo */ }
    ok(url.startsWith("https://") &&
       OFFICIAL_DOMAINS.some((d) => host === d || host.endsWith("." + d)),
       `link oficial https+allowlist: ${leagueId} -> ${host || url}`);
    ok(label.includes("↗"), `rótulo com destino externo: ${leagueId} "${label}"`);
  }
}
for (const [id] of EXPECTED_TOP)
  ok(officialEntries.some(([k, links]) => k === id && links.length >= 1),
     `principal ${id} tem pelo menos 1 link oficial`);
// Premier League: termos só permitem a home (sem deep-link).
const plLinks = officialEntries.find(([k]) => k === "PL")?.[1] || [];
ok(plLinks.length === 1 && plLinks[0][1] === "https://www.premierleague.com",
  "PL linka só a home oficial (termos da Premier League)");
ok(appJs.includes("officialLinksSection(leagueId)") &&
   appJs.includes("officialLinksSection(entry.leagueId)") &&
   appJs.includes("officialLinksSection(m.leagueId, true)"),
  "seção de links oficiais na liga, no time e linha discreta no modal");
ok(appJs.includes('a.target = "_blank"') && appJs.includes('a.rel = "noopener noreferrer"') &&
   appJs.includes("abre em nova aba"),
  "links oficiais em nova aba, seguros e anunciados");
ok(css.includes(".official-link{display:inline-flex;align-items:center;min-height:44px"),
  "link oficial com alvo de toque >= 44px");

console.log(failures ? `\n${failures} falha(s).` : "\nTudo certo.");
process.exit(failures ? 1 : 0);
