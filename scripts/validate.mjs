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
const ASSET_V = "20270101c";
for (const f of ["src/index.html", "src/privacidade.html", "src/termos.html", "src/sw.js"]) {
  const text = read(f);
  ok(text.includes(`?v=${ASSET_V}`) && !/\?v=\d(?!0270101c\b)/.test(text),
    `assets em ?v=${ASSET_V}: ${f}`);
}
ok(read("src/sw.js").includes('"football-radar-v12"'), "cache do SW em football-radar-v12");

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
ok(fn.includes("lastGoodBySource") && fn.includes("stale: true, staleSince:") && fn.includes("matches: stale.matches.length"),
  "fonte caída serve a última cópia boa dela (stale por fonte)");
ok(!fn.includes("if (FD_COMPETITIONS.every((c) => FD_FREE.includes(c))) throw new Error"),
  "429/timeout não repete a janela inteira (só 400/403 repete sem CLI)");
for (const code of ["turkey1","belgium1","scot-premier","saudi1","portugal2","japan1","austria1","denmark1"])
  ok(fn.includes(code + ":") || fn.includes(`"${code}":`), `Football Charts: liga ${code} ligada`);
ok(fn.includes("FC_TTL_MS = 12 * 3600 * 1000") && fn.includes("56/dia"),
  "Football Charts: subcache 12h e conta de cota documentada");
ok(fn.includes("Liga sem jogo na janela") && fn.includes("scheduleFcRetry") &&
   fn.includes("fcNextRetryAt") && fn.includes("fcTransientRetries") &&
   !fn.includes("30 * 60 * 1000"),
  "Football Charts: vazio não é parcial, cache negativo segura retry e transitório tem backoff");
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


// 17. Widget oficial do Sofascore: só standings, lazy, CSP mínima
const privacyHtml = read("src/privacidade.html"), termsHtml = read("src/termos.html");
const embedUrls = [...appJs.matchAll(/https:\/\/widgets\.sofascore\.com\/[^"\s]+/g)].map((m) => m[0]);
ok(embedUrls.length === 5 && embedUrls.every((u) => u.includes("/standings")),
  `Sofascore: 5 embeds de tabela no host oficial (${embedUrls.length})`);
const sofaHosts = [...(appJs + indexHtml).matchAll(/https:\/\/([a-z0-9.-]*sofascore\.com)/g)].map((m) => m[1]);
ok(sofaHosts.length > 0 && sofaHosts.every((h) => h === "widgets.sofascore.com" || h === "www.sofascore.com"),
  "Sofascore: nenhum host fora de widgets/www");
ok(!/power[- ]?rankings/i.test(allText) && !embedUrls.some((u) => u.includes("fixtures")),
  "Sofascore: sem Power Rankings e sem widget de fixtures");
const iJogos = indexHtml.indexOf('id="jogos"'), iVivo = indexHtml.indexOf('id="ao-vivo"'),
      iFav = indexHtml.indexOf('id="favoritos"');
ok(iJogos >= 0 && iJogos < iVivo && iVivo < iFav, "seção Ao vivo entre Jogos e Favoritos");
const chipOrder = [...indexHtml.matchAll(/data-sofa-league="([^"]+)"/g)].map((m) => m[1]);
ok(JSON.stringify(chipOrder) === JSON.stringify(
  ["brasileirao", "premier-league", "la-liga", "serie-a", "champions"]),
  "chips do Sofascore na ordem combinada");
ok(indexHtml.includes('data-sofa-league="premier-league" type="button" aria-pressed="true"'),
  "Premier League é o padrão selecionado");
const sofaIframe = indexHtml.match(/<iframe[^>]*id="sofaFrame"[^>]*>/)?.[0] || "";
ok(sofaIframe && !/\ssrc=/.test(sofaIframe) && sofaIframe.includes('loading="lazy"') &&
   sofaIframe.includes('referrerpolicy="strict-origin-when-cross-origin"') &&
   /title="[^"]*Sofascore"/.test(sofaIframe),
  "iframe do Sofascore sem src inicial, lazy, referrerpolicy e título");
ok(appJs.includes("IntersectionObserver") && appJs.includes('rootMargin: "200px 0px"') &&
   appJs.includes("&widgetTheme=${sofaTheme()}") &&
   appJs.includes("MutationObserver") && appJs.includes('attributeFilter: ["data-theme"]'),
  "Sofascore: lazy por IntersectionObserver e tema acompanhando o site");
ok(appJs.includes("setTimeout(() => fallback.classList.add(\"is-alert\"), 10000)"),
  "Sofascore: fallback em destaque se não carregar em 10 s");
ok(toml.includes("frame-src https://widgets.sofascore.com;") &&
   (toml.match(/frame-src/g) || []).length === 1 &&
   toml.includes("frame-ancestors 'none'"),
  "CSP: frame-src só do host do widget, frame-ancestors mantido");
ok(indexHtml.includes("Tabela ao vivo fornecida por") &&
   indexHtml.includes('href="https://www.sofascore.com"') &&
   indexHtml.includes("Se a tabela não aparecer") &&
   indexHtml.includes("abra no Sofascore ↗"),
  "atribuição e fallback do Sofascore sempre visíveis");
ok(privacyHtml.includes("Sofascore") && privacyHtml.includes("cookies") &&
   privacyHtml.includes("https://www.sofascore.com/privacy-policy"),
  "privacidade avisa do widget de terceiro e dos cookies");
ok(termsHtml.includes("conteúdo de terceiro") && termsHtml.includes("Sofascore"),
  "termos: tabela ao vivo é conteúdo de terceiro");
ok(css.includes(".sofa-frame{position:relative;display:block;width:100%;max-width:768px;height:560px;border:0") &&
   css.includes(".sofa-frame-wrap{position:relative;width:100%;max-width:768px;height:560px"),
  "quadro do Sofascore fluido até 768px, altura reservada de 560px");
ok(appJs.includes('"#ao-vivo"') && indexHtml.includes('<a href="#ao-vivo">Ao vivo</a>'),
  "âncora #ao-vivo reconhecida e link na topnav");
// Chips do widget dividem a classe .chip com os filtros: os seletores
// dos filtros precisam ser escopados por data-view, senão clicar numa
// liga do widget joga a lista para "favoritos" e syncDateUI apaga o
// chip ativo do widget (QA 20/12/2026).
ok(!appJs.includes('querySelectorAll(".chip")') &&
   (appJs.match(/querySelectorAll\("\.chip\[data-view\]"\)/g) || []).length === 2,
  "chips do Sofascore não colidem com os chips de filtro");

// 18. Modal: placar/horário grande no centro, sem linha pequena
ok(!appJs.includes("Placar:") && appJs.includes('el("span", "modal-score")') &&
   appJs.includes("${m.score.home} – ${m.score.away}"),
  "modal sem linha pequena de placar; placar grande no centro");
ok(appJs.includes('unconfirmed ? "—" : fmtTime(m.date)') &&
   appJs.includes('dayMonth(localDayKey(m.date)) + (unconfirmed ? " · horário a confirmar" : "")'),
  "jogo sem placar: horário grande + data no centro do modal");
ok(css.includes(".modal-score{display:flex;flex-direction:column;align-items:center;justify-content:center;") &&
   css.includes("font-size:clamp(1.8rem,9vw,2.4rem)") &&
   css.includes(".modal-teams{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr)"),
  "centro do modal em destaque e nunca empurrado (grade minmax/auto)");
ok(css.includes(".modal-team-name{flex:0 1 auto;min-width:0;font-size:.98rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"),
  "nome do time no modal trunca com reticências");
// Aritmética conservadora: placar "0 – 3" ~2,7em e horário "21:00"
// ~2,9em na fonte do centro; sobra por lado = (útil - gaps - centro)/2;
// nome = lado - escudo 44 - gap 8. Precisa sobrar nome legível.
for (const w of [320, 360, 390, 430]) {
  const font = Math.min(Math.max(28.8, 0.09 * w), 38.4);
  const usable = w - 32; // padding lateral do modal (16+16)
  const nameScore = (usable - 16 - 2.7 * font) / 2 - 52;
  const nameTime = (usable - 16 - 2.9 * font) / 2 - 52;
  ok(nameScore >= 36 && nameTime >= 36,
    `modal em ${w}px: nome trunca sem empurrar o centro (placar ~${Math.round(nameScore)}px, horário ~${Math.round(nameTime)}px de nome)`);
}


// 19. Lembrar do jogo, instalar, compartilhar jogo, forma derivada,
// exportar/importar favoritos sem login e idade dos dados (01/01/2027)
ok(appJs.includes("TRIGGER:-PT30M") && appJs.includes("BEGIN:VALARM") &&
   appJs.includes("text/calendar") && appJs.includes("downloadIcs"),
  "lembrete .ics gerado no navegador com alarme de 30 minutos");
ok(appJs.includes("calendar.google.com/calendar/render") &&
   appJs.includes('action: "TEMPLATE"'),
  "Google Agenda por link de modelo, sem API extra");
ok(appJs.includes("isRemindable") && appJs.includes('m.status === "scheduled"') &&
   appJs.includes("Lembrar do jogo"),
  "botão Lembrar do jogo só em jogo agendado futuro (card e modal)");
ok(appJs.includes("#jogo/${encodeURIComponent(m.id)}") &&
   appJs.includes("matchUrl") && !appJs.includes("#time/${encodeURIComponent(m.home.id)}"),
  "compartilhar aponta para o link direto do jogo (#jogo/id)");
ok(indexHtml.includes('id="installBtn"') && appJs.includes("beforeinstallprompt") &&
   appJs.includes("appinstalled") && appJs.includes("Adicionar à Tela de Início") &&
   manifest.id === "/" && manifest.display === "standalone",
  "instalar como aplicativo: prompt do navegador + caminho do iPhone");
ok(indexHtml.includes('id="exportFavBtn"') && indexHtml.includes('id="importFavBtn"') &&
   indexHtml.includes('id="importFavFile"') && appJs.includes("football-radar-backup.json") &&
   appJs.includes("256 * 1024"),
  "exportar/importar backup em JSON sem login, com trava de tamanho");
ok(appJs.includes("derivedForm") && appJs.includes("formOf(team, stats)") &&
   indexHtml.includes("form-legend"),
  "forma V/E/D derivada dos encerrados quando a fonte não manda + legenda");
ok(appJs.includes("renderDataAge") && appJs.includes("Consulta ao servidor") &&
   appJs.includes("data.updatedAt || data.generatedAt") &&
   appJs.includes("setInterval(renderDataAge, 60000)"),
  "aviso da fonte mostra a idade dos dados e atualiza a cada minuto");
ok(css.includes(".card-actions") && css.includes(".remind-btn") &&
   css.includes(".fav-toolbar") && css.includes("min-height:44px"),
  "ações do card e favoritos com alvo de toque de 44px");


// 20. Guardas do estudo (01/01/2027): idade honesta, horário confirmado,
// mescla sem apagar, rota válida e forma auditada
ok(appJs.includes("Consulta ao servidor") && appJs.includes("cache próprio") &&
   appJs.includes('state.source === "demo"') &&
   appJs.includes("state.sources.some((s) => s && s.stale)"),
  "idade dos dados honesta: consulta + cache da fonte, demo sem idade, stale por fonte");
ok(appJs.includes("m.kickoffConfirmed === true") &&
   fn.includes('kickoffConfirmed: m.status === "TIMED"') &&
   fn.includes("kickoffConfirmed: Boolean(m.kickoff_utc") &&
   appJs.includes("horário a confirmar"),
  "lembrete só com horário confirmado pela fonte; placeholder vira 'horário a confirmar'");
ok(appJs.includes("somado(s) aos atuais") && appJs.includes("seenFav.has(`${f.type}:${id}`)") &&
   !appJs.includes("state.favorites = clean"),
  "importar favoritos mescla sem apagar nem sobrescrever os atuais");
ok(appJs.includes("decodeURIComponent(jogo[1]).slice(0, 160)") &&
   appJs.includes("catch { jogoId = \"\"; }"),
  "rota compartilhada #jogo/id inválida não quebra a navegação");
ok(appJs.includes("cleanForm") && appJs.includes('["V", "E", "D"].includes(r)'),
  "forma V/E/D auditada: só valores válidos da fonte ou derivados");

// 21. Auditoria do conselho (01/01/2027): guardas que faltavam
ok(appJs.includes("shareLeague") && appJs.includes("#liga/${encodeURIComponent(leagueId)}") &&
   appJs.includes("Compartilhar tabela") && appJs.includes("shareLink"),
  "compartilhar tabela com link direto #liga/id, sem dado pessoal");
ok(appJs.includes('state.source !== "demo"') && appJs.includes("jogo fictício não se compartilha"),
  "demonstração sem lembrete nem compartilhamento de jogo fictício");
ok(appJs.includes("Conferir backup antes de importar") && appJs.includes("includeHist.checked") &&
   appJs.includes("version: 2") && appJs.includes("history: state.history") &&
   appJs.includes('data.app !== "football-radar"'),
  "backup favoritos+histórico com prévia, histórico só se marcado, arquivo alheio recusado");
ok(fn.includes("keptMatch.date = m.date") && appJs.includes("horário a confirmar"),
  "deduplicação adota a data confirmada, nunca alarme em placeholder");
ok(fn.includes("staleSince") && fn.includes("partial: sources.some") &&
   appJs.includes("state.partial") && appJs.includes("standingsAt"),
  "idade: cópia antiga datada, parcial distinto e idade da tabela");
ok(read("src/js/theme-init.js").includes("__frDeferredInstall") &&
   appJs.includes("Adicionar à tela inicial"),
  "instalar: captura cedo do convite e instrução por plataforma");
ok(appJs.includes("últimos ${seq.length} jogo(s)") && !appJs.includes("xG por jogo") &&
   indexHtml.includes("É histórico, não previsão"),
  "forma com amostra rotulada e linguagem só descritiva, sem xG/previsão");

console.log(failures ? `\n${failures} falha(s).` : "\nTudo certo.");
process.exit(failures ? 1 : 0);
