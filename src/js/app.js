// Football Radar — estatísticas descritivas de futebol (somente histórico).
const $ = (s) => document.querySelector(s);
const cfg = window.FOOTBALL_RADAR_CONFIG || {};
const authConfigured = Boolean(cfg.supabaseAnonKey && /^https:\/\/[^\s]+\.supabase\.co$/.test(cfg.supabaseUrl || ""));

const state = {
  source: "demo", sourceLabel: "", attributions: [], leagues: [], matches: [], standings: {},
  route: { name: "home" },
  view: "all", selectedDate: null, user: null, supabase: null,
  updatedAt: null, stale: false, partial: false, sources: [], standingsAt: {}, formByTeam: null,
  favorites: load("fr_favorites", []),       // [{type:'team'|'league', id, name}]
  history: load("fr_history", [])            // [{kind:'busca'|'jogo', label, at}]
};

/* ---------- as 10 principais ligas/torneios (garantia do front) ----------
   Lista fixa de Samuel, na ordem de exibição. Os ids casam com os
   leagueId que a função já usa (códigos da football-data.org). As 10
   existem no filtro e na busca mesmo quando a fonte não as traz no
   payload nem há jogo no dia/janela, sempre com este nome. "aliases"
   só ajuda a busca a achar a liga pelo nome que a fonte usa. */
const TOP_LEAGUES = [
  { id: "BSA", name: "Brasileirão Série A", aliases: "campeonato brasileiro serie a" },
  { id: "PL", name: "Premier League", aliases: "ingles inglaterra" },
  { id: "PD", name: "La Liga", aliases: "primera division espanhol espanha" },
  { id: "BL1", name: "Bundesliga", aliases: "alemao alemanha" },
  { id: "SA", name: "Serie A (Itália)", aliases: "italiano italia" },
  { id: "FL1", name: "Ligue 1", aliases: "frances franca" },
  { id: "CL", name: "UEFA Champions League", aliases: "champions liga dos campeoes" },
  { id: "CLI", name: "Copa Libertadores", aliases: "libertadores america do sul conmebol" },
  { id: "WC", name: "Copa do Mundo", aliases: "mundial fifa selecoes" },
  { id: "EC", name: "Euro", aliases: "eurocopa europeu selecoes" }
];
const topLeague = (id) => TOP_LEAGUES.find((l) => l.id === String(id)) || null;
/* ---------- links oficiais (só link, sem copiar conteúdo) ----------
   Mapa versionado leagueId -> [[rótulo, URL], ...] para páginas
   públicas oficiais de tabela/artilharia/estatísticas (ou a home
   oficial quando é a página estável/permitida — Premier League:
   os termos só permitem link para a home, sem deep-link).
   URLs conferidas em 2026-12-20 (HTTP 200; UEFA bloqueia o curl
   desta VM e foi conferida por leitura da página). Domínios só da
   allowlist oficial travada em scripts/validate.mjs. OLDB-uel{ano}
   e OLDB-uecl{ano} caem nas chaves OLDB-uel/OLDB-uecl. */
const OFFICIAL_LINKS = {
  BSA: [["Brasileirão Série A — tabela oficial (CBF) ↗", "https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a"]],
  PL: [["Premier League — site oficial ↗", "https://www.premierleague.com"]],
  PD: [["La Liga — artilharia oficial ↗", "https://www.laliga.com/en-GB/stats/laliga-easports/scorers"],
       ["La Liga — tabela oficial ↗", "https://www.laliga.com/en-GB/laliga-easports/standing"]],
  BL1: [["Bundesliga — estatísticas oficiais ↗", "https://www.bundesliga.com/en/bundesliga/stats"],
        ["Bundesliga — tabela oficial ↗", "https://www.bundesliga.com/en/bundesliga/table"]],
  SA: [["Serie A (Itália) — tabela oficial ↗", "https://en.legaseriea.it/serie-a/standings"]],
  FL1: [["Ligue 1 — artilharia oficial ↗", "https://ligue1.com/en/competitions/ligue1mcdonalds/standings?ranking=scorers"],
        ["Ligue 1 — tabela oficial ↗", "https://ligue1.com/en/competitions/ligue1mcdonalds/standings"]],
  CL: [["Champions League — estatísticas oficiais (UEFA) ↗", "https://www.uefa.com/uefachampionsleague/statistics/"],
       ["Champions League — artilharia oficial (UEFA) ↗", "https://www.uefa.com/uefachampionsleague/top-scorer"]],
  CLI: [["Copa Libertadores — site oficial (CONMEBOL) ↗", "https://gol.conmebol.com/libertadores/pt-br"]],
  WC: [["Copa do Mundo — estatísticas oficiais (FIFA) ↗", "https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026/statistics/player-statistics?group=gcp_top_scorer"]],
  EC: [["Euro — estatísticas históricas oficiais (UEFA) ↗", "https://www.uefa.com/uefaeuro/history/rankings"]],
  DED: [["Eredivisie — tabela oficial ↗", "https://eredivisie.nl/competitie/stand"]],
  PPL: [["Primeira Liga — site oficial (Liga Portugal) ↗", "https://www.ligaportugal.pt/"]],
  ELC: [["Championship — tabela oficial (EFL) ↗", "https://www.efl.com/competitions/sky-bet-championship/league-table/"]],
  "OLDB-bl2": [["2. Bundesliga — tabela oficial ↗", "https://www.bundesliga.com/en/2bundesliga/table"],
               ["2. Bundesliga — estatísticas oficiais ↗", "https://www.bundesliga.com/en/2bundesliga/stats"]],
  "OLDB-bl3": [["3. Liga — site oficial (DFB) ↗", "https://www.dfb.de/3-liga/"]],
  "OLDB-dfb": [["DFB-Pokal — site oficial (DFB) ↗", "https://www.dfb.de/dfb-pokal/"]],
  "OLDB-ffb1": [["Frauen-Bundesliga — tabela oficial (DFB) ↗", "https://datencenter.dfb.de/datencenter/14/current/fair-play"]],
  "OLDB-WCL": [["Champions League Feminina — site oficial (UEFA) ↗", "https://www.uefa.com/womenschampionsleague/"]],
  "OLDB-uel": [["Europa League — estatísticas oficiais (UEFA) ↗", "https://www.uefa.com/uefaeuropaleague/statistics/"]],
  "OLDB-uecl": [["Conference League — estatísticas oficiais (UEFA) ↗", "https://www.uefa.com/uefaconferenceleague/statistics/"]],
  "FC-brazil2": [["Brasileirão Série B — tabela oficial (CBF) ↗", "https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-b"]],
  "FC-usa1": [["MLS — tabela oficial ↗", "https://www.mlssoccer.com/standings/"],
              ["MLS — estatísticas oficiais ↗", "https://www.mlssoccer.com/stats/"]],
  "FC-eng1": [["League One — tabela oficial (EFL) ↗", "https://www.efl.com/competitions/sky-bet-league-one/league-table/"]],
  "FC-spain2": [["LaLiga 2 — tabela oficial ↗", "https://www.laliga.com/en-GB/laliga-hypermotion/standing"]],
  "FC-italy2": [["Serie B (Itália) — tabela oficial ↗", "https://www.legab.it/seriebkt/classifica"]],
  "FC-france2": [["Ligue 2 — tabela oficial ↗", "https://ligue1.com/en/competitions/ligue2bkt/standings"]],
  "FC-turkey1": [["Super Lig (Turquia) — tabela oficial (TFF) ↗", "https://www.tff.org/Default.aspx?pageID=198"]],
  "FC-belgium1": [["Jupiler Pro League — site oficial ↗", "https://www.proleague.be/"]],
  "FC-scot-premier": [["Premiership (Escócia) — página oficial (SPFL) ↗", "https://spfl.co.uk/league/premiership"]],
  "FC-saudi1": [["Saudi Pro League — tabela oficial ↗", "https://www.spl.com.sa/en/standings"]],
  "FC-portugal2": [["Liga Portugal 2 — site oficial (Liga Portugal) ↗", "https://www.ligaportugal.pt/"]],
  "FC-japan1": [["J1 League — tabela oficial ↗", "https://www.jleague.jp/en/j1/standings/"]],
  "FC-austria1": [["Bundesliga (Áustria) — tabela oficial ↗", "https://www.bundesliga.at/de/tabelle"]],
  "FC-denmark1": [["Superliga (Dinamarca) — site oficial ↗", "https://superliga.dk/"]],
  "SDB-4404": [["Brasileirão Série B — tabela oficial (CBF) ↗", "https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-b"]],
  "SDB-4725": [["Copa do Brasil — tabela oficial (CBF) ↗", "https://www.cbf.com.br/futebol-brasileiro/tabelas/copa-do-brasil"]],
  "SDB-4501": [["Copa Libertadores — site oficial (CONMEBOL) ↗", "https://gol.conmebol.com/libertadores/pt-br"]],
  "SDB-4724": [["Copa Sudamericana — site oficial (CONMEBOL) ↗", "https://gol.conmebol.com/sudamericana/pt-br"]],
  "SDB-4406": [["Campeonato Argentino — site oficial (Liga Profesional) ↗", "https://www.ligaprofesional.ar/"]],
  "SDB-4346": [["MLS — tabela oficial ↗", "https://www.mlssoccer.com/standings/"],
               ["MLS — estatísticas oficiais ↗", "https://www.mlssoccer.com/stats/"]]
};
function officialLinksFor(leagueId) {
  const key = String(leagueId ?? "").replace(/^(OLDB-(?:uel|uecl))\d+$/, "$1");
  return OFFICIAL_LINKS[key] || [];
}
function officialLinkAnchor([label, url]) {
  const a = el("a", "official-link", label);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.setAttribute("aria-label", label.replace(/ ↗$/, "") + " (abre em nova aba)");
  return a;
}
/* Seção "Mais estatísticas no site oficial" (liga/time) ou, no modal,
   uma linha discreta com os mesmos links. Sem link no mapa, nada. */
function officialLinksSection(leagueId, compact = false) {
  const links = officialLinksFor(leagueId);
  if (!links.length) return null;
  if (compact) {
    const row = el("p", "official-links-compact");
    row.append(el("span", "muted", "Mais estatísticas: "));
    links.forEach((link) => row.append(officialLinkAnchor(link)));
    return row;
  }
  const section = el("section", "detail-section official-links");
  section.append(el("h3", null, "Mais estatísticas no site oficial"));
  const box = el("div", "official-links-box");
  links.forEach((link) => box.append(officialLinkAnchor(link)));
  section.append(box, el("p", "muted",
    "Links externos para as páginas oficiais da competição; abrem em nova aba."));
  return section;
}

/* Catálogo completo: as 10 primeiro (nome canônico), depois as demais
   ligas do payload e as que só aparecem nos jogos, sem duplicar. */
function leagueCatalog() {
  const catalog = TOP_LEAGUES.map((l) => ({ ...l }));
  const seen = new Set(catalog.map((l) => l.id));
  const add = (id, name) => {
    const key = String(id ?? "");
    if (!key || seen.has(key)) return;
    seen.add(key);
    catalog.push({ id: key, name: name || key, aliases: "" });
  };
  (state.leagues || []).forEach((l) => add(l.id, l.name));
  (state.matches || []).forEach((m) => add(m.leagueId, m.league));
  return catalog;
}

function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; }
  catch { return fallback; }
}
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
const fmtNum = (n) => (n == null || Number.isNaN(n)) ? "—" : Number(n).toFixed(2).replace(".", ",").replace(/0$/, "");
const fmtDate = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const statusLabel = { scheduled: "Agendado", live: "Ao vivo", finished: "Encerrado", postponed: "Adiado/cancelado" };

/* ---------- dia local ----------
   m.date é ISO em UTC; o agrupamento por dia usa o fuso local do aparelho.
   Ex.: 2026-12-21T01:30Z em America/Sao_Paulo é 20/12 local. */
function localDayKey(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const todayKey = () => localDayKey(new Date());
function parseDayKey(key) { // meio-dia local: imune a virada de horário de verão
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}
function addDaysKey(key, days) {
  const d = parseDayKey(key); d.setDate(d.getDate() + days);
  return localDayKey(d);
}
const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const WEEKDAY_FULL = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const MONTH_FULL = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const dayMonth = (key) => { const d = parseDayKey(key); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`; };
// A interface sempre carrega com os jogos do dia atual (local) selecionado.
state.selectedDate = todayKey();

/* ---------- tema ---------- */
$("#themeBtn").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  save("fr_theme", next);
  syncProfile({ theme: next });
});
/* ---------- tabela ao vivo (widget oficial do Sofascore) ----------
   Embed oficial de tabela (standings), gratuito e com marca mantida.
   Lazy de verdade: o iframe nasce sem src e só recebe a URL quando a
   seção se aproxima da tela (IntersectionObserver) ou num clique num
   chip. widgetTheme acompanha o tema do site (data-theme no <html>,
   guardado em fr_theme); trocar o tema com o quadro já carregado
   recarrega o embed no tema novo. URLs do configurador oficial,
   conferidas em 20/12/2026; o id da temporada muda a cada temporada
   (manutenção em docs/APIS.md). */
const SOFASCORE_LEAGUES = {
  "brasileirao": { label: "Brasileirão Série A", url: "https://widgets.sofascore.com/embed/tournament/83/season/87678/standings?widgetTitle=Campeonato+Brasileiro+S%C3%A9rie+A&showCompetitionLogo=true" },
  "premier-league": { label: "Premier League", url: "https://widgets.sofascore.com/embed/tournament/1/season/96668/standings?widgetTitle=Premier+League&showCompetitionLogo=true" },
  "la-liga": { label: "La Liga", url: "https://widgets.sofascore.com/en/embed/tournament/36/season/97268/standings/LaLiga%2026%2F27?widgetTitle=LaLiga%2026%2F27&showCompetitionLogo=true" },
  "serie-a": { label: "Serie A", url: "https://widgets.sofascore.com/en/embed/tournament/33/season/95836/standings/Serie%20A%2026%2F27?widgetTitle=Serie%20A%2026%2F27&showCompetitionLogo=true" },
  "champions": { label: "UEFA Champions League", url: "https://widgets.sofascore.com/embed/tournament/138314/season/96518/standings?widgetTitle=UEFA+Champions+League&showCompetitionLogo=true" }
};
// Padrão: Premier League (o Brasileirão 2026 já encerrou em 20/12).
let sofaLeague = "premier-league";
let sofaActivated = false;
let sofaTimer = null;
const sofaTheme = () => document.documentElement.dataset.theme === "light" ? "light" : "dark";
function sofaLoad() {
  const frame = $("#sofaFrame"), wrap = $("#sofaFrameWrap");
  const placeholder = $("#sofaPlaceholder"), fallback = $("#sofaFallback");
  if (!frame || !SOFASCORE_LEAGUES[sofaLeague]) return;
  sofaActivated = true;
  wrap.classList.remove("is-loaded");
  fallback.classList.remove("is-alert");
  placeholder.textContent = "Carregando a tabela ao vivo…";
  frame.title = `Tabela ao vivo: ${SOFASCORE_LEAGUES[sofaLeague].label} — Sofascore`;
  frame.src = `${SOFASCORE_LEAGUES[sofaLeague].url}&widgetTheme=${sofaTheme()}`;
  clearTimeout(sofaTimer);
  // Sem o evento load em ~10 s, destaca o caminho manual (sem esconder
  // o quadro: ele pode aparecer depois e o destaque some no load).
  sofaTimer = setTimeout(() => fallback.classList.add("is-alert"), 10000);
}
function initSofaWidget() {
  const section = $("#ao-vivo"), frame = $("#sofaFrame");
  if (!section || !frame) return;
  frame.addEventListener("load", () => {
    if (!sofaActivated || !(frame.src || "").includes("widgets.sofascore.com")) return;
    clearTimeout(sofaTimer);
    $("#sofaFrameWrap").classList.add("is-loaded");
    $("#sofaFallback").classList.remove("is-alert");
  });
  document.querySelectorAll(".ao-vivo-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      sofaLeague = chip.dataset.sofaLeague;
      document.querySelectorAll(".ao-vivo-chip").forEach((c) => {
        const active = c === chip;
        c.classList.toggle("is-active", active);
        c.setAttribute("aria-pressed", String(active));
      });
      sofaLoad(); // clique é intenção clara: carrega/troca na hora
    });
  });
  // Tema trocado (botão ou perfil sincronizado) com o quadro na tela:
  // recarrega o embed no tema novo. Sem ativar, nada é pedido.
  new MutationObserver(() => { if (sofaActivated) sofaLoad(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); sofaLoad(); }
    }, { rootMargin: "200px 0px" });
    io.observe(section);
  } else {
    sofaLoad(); // navegador sem IntersectionObserver: carrega direto
  }
}
initSofaWidget();


/* ---------- dados ---------- */
async function loadData() {
  try {
    const r = await fetch("/.netlify/functions/football?resource=matches", { headers: { accept: "application/json" } });
    if (r.ok) {
      const data = await r.json();
      if (data && Array.isArray(data.matches)) return data;
    }
  } catch { /* cai para demonstração */ }
  const r = await fetch("/data/demo.json");
  return r.json();
}

const standingsPromises = new Map();
function loadStandings(leagueId) {
  const key = String(leagueId ?? "");
  if (!key || state.standings[key] || state.source === "demo") return Promise.resolve();
  if (standingsPromises.has(key)) return standingsPromises.get(key);
  const p = (async () => {
    try {
      const r = await fetch(`/.netlify/functions/football?resource=standings&league=${encodeURIComponent(key)}`);
      if (r.ok) {
        const data = await r.json();
        if (Array.isArray(data.standings)) {
          state.standings[key] = data.standings;
          state.standingsAt[key] = data.generatedAt || new Date().toISOString();
        }
      }
    } catch { /* sem tabela: a visão mostra aviso honesto */ }
  })();
  standingsPromises.set(key, p);
  return p;
}

/* ---------- favoritos e histórico ---------- */
const isFav = (type, id) => state.favorites.some((f) => f.type === type && String(f.id) === String(id));
/* Atualiza no lugar as estrelas que sobrevivem à re-renderização
   (modal e tabela), para o estado visual/aria não ficar velho. */
function updateFavButtons(type, id) {
  const active = isFav(type, id);
  document.querySelectorAll(".fav-btn").forEach((b) => {
    if (b.dataset.favType !== type || b.dataset.favId !== String(id)) return;
    b.classList.toggle("is-fav", active);
    b.setAttribute("aria-pressed", String(active));
    b.setAttribute("aria-label", (active ? "Remover dos favoritos: " : "Favoritar: ") + b.dataset.favName);
    const label = b.querySelector(".fav-label");
    if (label) label.textContent = active ? "Favoritado" : "Favoritar";
  });
}
function toggleFav(type, id, name) {
  if (isFav(type, id)) state.favorites = state.favorites.filter((f) => !(f.type === type && String(f.id) === String(id)));
  else state.favorites.push({ type, id: String(id), name });
  save("fr_favorites", state.favorites);
  // Sem renderAll: tabela/modal não são recriados (foco e estado se mantêm).
  renderMatches(); renderFavorites(); updateFavButtons(type, id);
  syncFavorites();
}
function pushHistory(kind, label) {
  state.history = [{ kind, label, at: new Date().toISOString() },
    ...state.history.filter((h) => h.label !== label)].slice(0, 50);
  save("fr_history", state.history);
  renderHistory(); syncHistory();
}
const starSvg = () => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("class", "icon"); s.setAttribute("width", "20"); s.setAttribute("height", "20");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", "M12 3.6l2.5 5.2 5.7.7-4.2 4 1.1 5.6L12 16.4l-5.1 2.7L8 13.5 3.8 9.5l5.7-.7L12 3.6z");
  p.setAttribute("fill", "currentColor");
  s.append(p); return s;
};
function favButton(type, id, name, delegated = false, withLabel = false) {
  const b = el("button", "fav-btn" + (isFav(type, id) ? " is-fav" : "") + (withLabel ? " has-label" : ""));
  b.type = "button";
  b.setAttribute("aria-pressed", String(isFav(type, id)));
  b.setAttribute("aria-label", (isFav(type, id) ? "Remover dos favoritos: " : "Favoritar: ") + name);
  b.append(starSvg());
  if (withLabel) b.append(el("span", "fav-label", isFav(type, id) ? "Favoritado" : "Favoritar"));
  b.dataset.favType = type; b.dataset.favId = String(id); b.dataset.favName = name;
  if (delegated) b.dataset.delegated = "1"; // clique tratado por delegação
  if (!delegated) {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const container = b.closest("#favList");
      toggleFav(type, id, name);
      // Item removido da lista de favoritos: devolve o foco ao teclado.
      if (container && !document.contains(b) && e.detail === 0)
        (container.querySelector(".fav-btn") || $("#favTitle")).focus({ preventScroll: true });
    });
  }
  return b;
}
function teamInitials(team) {
  const sigla = (team.short || team.tla || "").trim();
  if (sigla) return sigla.slice(0, 3).toUpperCase();
  const skip = new Set(["FC", "EC", "AC", "SC", "CA", "CR", "SE", "AA", "DE", "DO", "DA", "DOS", "DAS", "E"]);
  const words = (team.name || "?").split(/\s+/).filter((w) => w && !skip.has(w.toUpperCase()));
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
// variant: "" (card, 44px), "crest-lg" (modal), "crest-sm" (tabela/busca),
// "crest-xl" (visão do time, 72px).
// Escudo da football-data.org vai pelo proxy da mesma origem
// (/.netlify/functions/crest?id={id}): direto do CDN os escudos falhavam
// no celular e tudo virava caixinha de sigla. Outra fonte https tenta
// direto. A sigla só aparece se a imagem realmente falhar — e, no proxy,
// ainda tentamos a URL original antes de desistir.
function crestSrc(team) {
  const url = team && typeof team.crest === "string" ? team.crest.trim() : "";
  // Back manda crestProxy (mesma origem, allowlist) para todas as fontes.
  const proxy = team && typeof team.crestProxy === "string" ? team.crestProxy.trim() : "";
  if (/^\/\.netlify\/functions\/crest\?[A-Za-z0-9=&%._~/-]+$/.test(proxy))
    return { src: proxy, retry: /^https:\/\//i.test(url) ? url : null };
  const m = url.match(/^https?:\/\/crests\.football-data\.org\/(\d+)\.(?:png|svg)(?:[?#].*)?$/i);
  if (m) return { src: `/.netlify/functions/crest?id=${m[1]}`, retry: url };
  if (/^https:\/\//i.test(url)) return { src: url, retry: null };
  return null;
}
function crest(team, variant = "") {
  const c = el("span", "crest" + (variant ? " " + variant : ""));
  c.setAttribute("aria-hidden", "true"); // nome do time está em texto ao lado
  const fallback = () => c.replaceChildren(el("span", "crest-fallback", teamInitials(team)));
  const found = crestSrc(team);
  if (!found) { fallback(); return c; }
  const img = el("img");
  img.alt = ""; img.loading = "lazy"; img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  const px = variant === "crest-xl" ? 72 : variant === "crest-lg" ? 52 : variant === "crest-sm" ? 28 : 44;
  img.width = px; img.height = px;
  let retried = false;
  img.addEventListener("error", () => {
    if (!retried && found.retry && found.retry !== img.src) {
      retried = true;
      img.src = found.retry;
    } else fallback();
  });
  img.src = found.src;
  c.append(img);
  return c;
}
function formEl(form, teamName) {
  const wrap = el("span", "form");
  const labels = { V: "vitória", E: "empate", D: "derrota" };
  const seq = cleanForm(form);
  wrap.setAttribute("role", "img");
  wrap.setAttribute("aria-label",
    `Forma recente${teamName ? " de " + teamName : ""}, últimos ${seq.length} jogo(s) registrado(s), do mais antigo ao mais recente: ` +
    (seq.map((r) => labels[r] || r).join(", ") || "sem jogos registrados"));
  seq.forEach((r) => { const b = el("span", "f-" + r, r); b.setAttribute("aria-hidden", "true"); wrap.append(b); });
  return wrap;
}


/* ---------- lembrar do jogo, compartilhar e forma derivada ----------
   Tudo no navegador, sem API extra: o .ics é gerado aqui (Blob) com
   alarme de 30 minutos antes, e o Google Agenda é só um link de
   modelo (render?action=TEMPLATE) montado com os dados do jogo. */
const matchUrl = (m) => `${location.origin}${location.pathname}#jogo/${encodeURIComponent(m.id)}`;
/* Lembrete só com horário confirmado pela fonte (kickoffConfirmed):
   jogo com data mas hora placeholder/a confirmar não ganha alarme. */
const isRemindable = (m) => state.source !== "demo" && m.status === "scheduled" && m.kickoffConfirmed === true &&
  Number.isFinite(new Date(m.date).getTime()) && new Date(m.date).getTime() > Date.now();
const kickoffText = (m) => (m.status === "scheduled" && m.kickoffConfirmed !== true)
  ? `${dayMonth(localDayKey(m.date))} · horário a confirmar`
  : `${dayMonth(localDayKey(m.date))} às ${fmtTime(m.date)}`;
const matchTitle = (m) => `${m.home.name} x ${m.away.name}`;
const icsDate = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsEscape = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;")
  .replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function foldIcsLine(line) {
  // Linhas do .ics têm no máximo 75 octetos; continuação começa com espaço.
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = "";
  for (const ch of line) {
    if (enc.encode(cur + ch).length > 73) { parts.push(cur); cur = " " + ch; }
    else cur += ch;
  }
  parts.push(cur);
  return parts.join("\r\n");
}
function buildIcs(m) {
  const start = new Date(m.date);
  const end = new Date(start.getTime() + 2 * 3600e3);
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Football Radar//Lembrete de jogo//PT-BR",
    "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:football-radar-${m.id}@football-radar-site.netlify.app`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEscape(matchTitle(m))}`,
    `DESCRIPTION:${icsEscape(`${m.league || "Futebol"} — estatísticas descritivas no Football Radar: ${matchUrl(m)}`)}`
  ];
  if (m.venue) lines.push(`LOCATION:${icsEscape(m.venue)}`);
  lines.push("BEGIN:VALARM", "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape(`Daqui a 30 minutos: ${matchTitle(m)}`)}`,
    "TRIGGER:-PT30M", "END:VALARM", "END:VEVENT", "END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
function downloadIcs(m) {
  const blob = new Blob([buildIcs(m)], { type: "text/calendar;charset=utf-8" });
  const a = el("a");
  a.href = URL.createObjectURL(blob);
  a.download = `football-radar-${String(m.id).replace(/[^\w-]+/g, "-")}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function googleCalendarUrl(m) {
  const start = new Date(m.date);
  const end = new Date(start.getTime() + 2 * 3600e3);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: matchTitle(m),
    dates: `${icsDate(start)}/${icsDate(end)}`,
    details: `${m.league || "Futebol"} — estatísticas descritivas no Football Radar: ${matchUrl(m)}`
  });
  if (m.venue) params.set("location", m.venue);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
function remindActions(m) {
  const box = el("div", "modal-actions");
  const icsBtn = el("button", "btn btn-primary", "Baixar lembrete (.ics)");
  icsBtn.type = "button";
  icsBtn.addEventListener("click", () => downloadIcs(m));
  const google = el("a", "btn", "Adicionar ao Google Agenda");
  google.href = googleCalendarUrl(m);
  google.target = "_blank";
  google.rel = "noopener noreferrer";
  google.setAttribute("aria-label", `Adicionar ${matchTitle(m)} ao Google Agenda (abre em nova aba)`);
  box.append(icsBtn, google);
  return box;
}
function openRemind(m) {
  openModal((c) => {
    const h = el("h2", null, "Lembrar do jogo"); h.id = "modalTitle";
    c.append(h,
      el("p", null, `${matchTitle(m)} — ${m.league || "futebol"}, ${kickoffText(m)}.`),
      el("p", "muted", "O arquivo .ics entra no calendário do aparelho já com alarme 30 minutos antes do início. No Google Agenda, confirme o lembrete de 30 minutos na tela do Google antes de salvar."),
      remindActions(m));
  });
}
/* Compartilhar só leva o link público do jogo/tabela: favoritos,
   histórico, e-mail e filtro pessoal nunca entram na URL nem no texto.
   Cancelar a folha de compartilhamento não é erro; sem Web Share e sem
   área de transferência, o link aparece para copiar na mão. */
function shareLink({ text, url }, btn) {
  if (navigator.share) { navigator.share({ title: "Football Radar", text, url }).catch(() => {}); return; }
  const copied = () => {
    if (!btn) return;
    const old = btn.textContent;
    btn.textContent = "Link copiado";
    setTimeout(() => { btn.textContent = old; }, 2000);
  };
  const manual = () => openModal((c) => {
    const h = el("h2", null, "Copiar link"); h.id = "modalTitle";
    const input = el("input"); input.type = "text"; input.readOnly = true; input.value = url;
    input.setAttribute("aria-label", "Link direto para copiar");
    const wrap = el("div", "form-stack"); wrap.append(input);
    c.append(h, el("p", "muted", "Toque no campo, selecione tudo e copie o link direto:"), wrap);
    setTimeout(() => { input.focus(); input.select(); }, 50);
  });
  if (navigator.clipboard?.writeText)
    navigator.clipboard.writeText(`${text} ${url}`).then(copied).catch(manual);
  else manual();
}
function shareMatch(m, btn) {
  if (state.source === "demo") return; // jogo fictício não se compartilha como real
  shareLink({
    text: `${matchTitle(m)} — ${m.league || "futebol"}, ${kickoffText(m)} (Football Radar: estatísticas descritivas do histórico)`,
    url: matchUrl(m)
  }, btn);
}
function shareLeague(leagueId, name, btn) {
  if (state.source === "demo") return;
  shareLink({
    text: `Tabela e jogos de ${name} no Football Radar (estatísticas descritivas do histórico)`,
    url: `${location.origin}${location.pathname}#liga/${encodeURIComponent(leagueId)}`
  }, btn);
}
/* Forma V/E/D derivada dos jogos encerrados já carregados, para o card
   não ficar sem bolinhas quando a fonte não manda estatísticas do time.
   Ordem cronológica, últimos 5, calculada uma vez por carga de dados. */
function derivedForm(teamId) {
  if (!state.formByTeam) {
    state.formByTeam = new Map();
    [...state.matches]
      .filter((m) => m.status === "finished" && hasScore(m))
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .forEach((m) => {
        [["home", "away"], ["away", "home"]].forEach(([side, other]) => {
          const id = String(m[side].id);
          const f = m.score[side], a = m.score[other];
          const seq = state.formByTeam.get(id) || [];
          seq.push(f > a ? "V" : f < a ? "D" : "E");
          state.formByTeam.set(id, seq.slice(-5));
        });
      });
  }
  return state.formByTeam.get(String(teamId)) || [];
}
const cleanForm = (form) => (Array.isArray(form) ? form.filter((r) => ["V", "E", "D"].includes(r)) : []).slice(-5);
const formOf = (team, stats) => {
  const fromSource = cleanForm(stats?.form);
  return fromSource.length ? fromSource : derivedForm(team.id);
};

/* ---------- idade dos dados no aviso da fonte ---------- */
function dataAgeText() {
  const at = state.updatedAt ? new Date(state.updatedAt).getTime() : NaN;
  if (Number.isNaN(at)) return "";
  const mins = Math.max(0, Math.round((Date.now() - at) / 60000));
  const when = new Date(at).toLocaleString("pt-BR",
    { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const age = mins < 1 ? "agora mesmo"
    : mins < 60 ? `há ${mins} min`
    : mins < 1440 ? `há ${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}`
    : `há ${Math.floor(mins / 1440)} dia(s)`;
  return `Consulta ao servidor ${age} (${when}); as fontes têm cache próprio, então placar e horário podem atrasar em relação à fonte.`;
}
function renderDataAge() {
  const banner = $("#sourceBanner");
  if (!banner || !state.sourceLabel) return;
  const label = state.sourceLabel.replace(/\s*·\s*atualizado em [^·]+$/i, "")
    .replace(/\s*·\s*placares podem ter atraso/i, "");
  if (state.source === "demo") {
    banner.textContent = label + " Sem lembrete nem compartilhamento de jogo fictício.";
    banner.classList.remove("ok");
    return;
  }
  const staleSince = (state.sources || []).map((x) => x && x.staleSince).filter(Boolean).sort()[0];
  const staleNote = state.stale
    ? ` Uma fonte falhou na última atualização; mostrando a última cópia boa dela${staleSince ? " (guardada em " + fmtDate(staleSince) + ")" : ""}, então confira o horário antes de confiar no placar.`
    : "";
  const partialNote = state.partial && !/parcial/i.test(label)
    ? " Uma fonte respondeu parcialmente; pode faltar jogo ou liga neste recorte." : "";
  banner.textContent = [label, dataAgeText()].filter(Boolean).join(" · ") + staleNote + partialNote;
  const at = state.updatedAt ? new Date(state.updatedAt).getTime() : NaN;
  const fresh = !Number.isNaN(at) && Date.now() - at <= 60 * 60000;
  banner.classList.toggle("ok", state.source !== "demo" && fresh && !state.stale && !state.partial);
}

/* ---------- instalar como aplicativo (PWA) ---------- */
let deferredInstall = window.__frDeferredInstall || null; // capturado cedo em theme-init.js
const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
function showInstall() {
  if (isStandalone()) return;
  $("#installBtn").hidden = false;
  $("#installHint").hidden = false;
}
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  window.__frDeferredInstall = e;
  showInstall();
});
if (deferredInstall) showInstall();
window.addEventListener("appinstalled", () => {
  deferredInstall = null;
  window.__frDeferredInstall = null;
  $("#installBtn").hidden = true;
  $("#installHint").hidden = true;
});
if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !isStandalone()) showInstall();
$("#installBtn").addEventListener("click", async () => {
  if (deferredInstall) {
    deferredInstall.prompt();
    const choice = await deferredInstall.userChoice.catch(() => null);
    if (choice?.outcome === "accepted") {
      $("#installBtn").hidden = true;
      $("#installHint").hidden = true;
    }
    deferredInstall = null;
    window.__frDeferredInstall = null;
    return;
  }
  const ua = navigator.userAgent || "";
  const how = /iphone|ipad|ipod/i.test(ua)
    ? "Neste aparelho a instalação é pelo navegador: toque em Compartilhar e depois em \"Adicionar à Tela de Início\"."
    : /android/i.test(ua)
      ? "Neste aparelho a instalação é pelo navegador: abra o menu (⋮) e toque em \"Instalar aplicativo\" ou \"Adicionar à tela inicial\"."
      : "Neste navegador a instalação fica no ícone de instalar da barra de endereço ou no menu do navegador, em \"Instalar Football Radar\".";
  openModal((c) => {
    const h = el("h2", null, "Instalar o Football Radar"); h.id = "modalTitle";
    c.append(h, el("p", null,
      how + " O Football Radar passa a abrir como aplicativo, com o mesmo conteúdo do site."));
  });
});

/* ---------- backup sem login: favoritos + histórico ----------
   Exporta só favoritos e histórico deste aparelho (sem nome, e-mail ou
   token, mesmo logado). Importar mostra prévia e só mescla após
   confirmação, sem apagar nem sobrescrever o que já está aqui; o
   histórico do arquivo só entra se a pessoa marcar na prévia. */
function favStatus(text) { $("#favTransferStatus").textContent = text; }
$("#exportFavBtn").addEventListener("click", () => {
  const payload = {
    app: "football-radar", version: 2,
    exportedAt: new Date().toISOString(),
    favorites: state.favorites, history: state.history
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = el("a");
  a.href = URL.createObjectURL(blob);
  a.download = "football-radar-backup.json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  favStatus(`Backup exportado: ${state.favorites.length} item(ns) dos favoritos e ${state.history.length} item(ns) do histórico, sem nome nem e-mail. Guarde o arquivo para importar em outro aparelho.`);
});
$("#importFavBtn").addEventListener("click", () => $("#importFavFile").click());
$("#importFavFile").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  if (file.size > 256 * 1024) { favStatus("Arquivo grande demais para ser um backup do Football Radar. Nada foi importado."); return; }
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { favStatus("Não consegui ler esse arquivo como JSON. Nada foi importado."); return; }
  // Arquivo de outro app ou versão desconhecida é recusado sem tocar
  // nos dados. Lista pura é o formato antigo só de favoritos; objeto
  // antigo da conta pode trazer nome/e-mail, que são ignorados aqui.
  if (!Array.isArray(data) && data && typeof data === "object") {
    if (data.app != null && data.app !== "football-radar") {
      favStatus("Esse arquivo não é um backup do Football Radar. Nada foi importado."); return;
    }
    if (data.version != null && ![1, 2].includes(data.version)) {
      favStatus("Versão de backup não reconhecida. Nada foi importado."); return;
    }
    if ((data.favorites != null && !Array.isArray(data.favorites)) ||
        (data.history != null && !Array.isArray(data.history))) {
      favStatus("Esse arquivo está adulterado ou incompleto. Nada foi importado."); return;
    }
  }
  const rawFav = Array.isArray(data) ? data : data?.favorites;
  const rawHist = Array.isArray(data) ? [] : data?.history;
  if (!Array.isArray(rawFav) && !Array.isArray(rawHist)) {
    favStatus("Esse arquivo não tem favoritos nem histórico do Football Radar. Nada foi importado."); return;
  }
  const cleanFav = [];
  const seenFav = new Set(state.favorites.map((f) => `${f.type}:${f.id}`));
  (rawFav || []).slice(0, 500).forEach((f) => {
    if (!f || !["team", "league"].includes(f.type)) return;
    const id = String(f.id ?? "").slice(0, 80);
    const name = String(f.name ?? "").trim().slice(0, 120);
    if (!id || !name || seenFav.has(`${f.type}:${id}`)) return;
    seenFav.add(`${f.type}:${id}`);
    cleanFav.push({ type: f.type, id, name });
  });
  const cleanHist = [];
  const seenHist = new Set(state.history.map((h) => `${h.kind}:${h.label}`));
  (rawHist || []).slice(0, 200).forEach((h) => {
    if (!h || !["busca", "jogo"].includes(h.kind)) return;
    const label = String(h.label ?? "").trim().slice(0, 160);
    const at = new Date(h.at).getTime();
    if (!label || !Number.isFinite(at) || at > Date.now() + 864e5) return;
    if (seenHist.has(`${h.kind}:${label}`)) return;
    seenHist.add(`${h.kind}:${label}`);
    cleanHist.push({ kind: h.kind, label, at: new Date(at).toISOString() });
  });
  if (!cleanFav.length && !cleanHist.length) {
    favStatus("Nenhum item novo nesse backup: o que ele traz já está aqui. Nada foi alterado."); return;
  }
  openModal((c) => {
    const h = el("h2", null, "Conferir backup antes de importar"); h.id = "modalTitle";
    const form = el("div", "form-stack");
    const includeHistLabel = el("label");
    const includeHist = el("input"); includeHist.type = "checkbox"; includeHist.checked = false;
    includeHistLabel.append(includeHist,
      el("span", null, `Incluir também o histórico (${cleanHist.length} item(ns) novo(s))`));
    if (cleanHist.length) form.append(includeHistLabel);
    const actions = el("div", "modal-actions");
    const confirmBtn = el("button", "btn btn-primary", "Importar e somar aos atuais");
    confirmBtn.type = "button";
    const cancelBtn = el("button", "btn", "Cancelar");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => {
      closeModal();
      favStatus("Importação cancelada na prévia. Nada foi alterado.");
    });
    confirmBtn.addEventListener("click", () => {
      state.favorites = [...state.favorites, ...cleanFav];
      save("fr_favorites", state.favorites);
      let histAdded = 0;
      if (cleanHist.length && includeHist.checked) {
        state.history = [...cleanHist, ...state.history]
          .sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 50);
        save("fr_history", state.history);
        histAdded = cleanHist.length;
      }
      renderAll();
      syncFavorites();
      closeModal();
      favStatus(`${cleanFav.length} item(ns) dos favoritos importado(s) e somado(s) aos atuais` +
        (histAdded ? `, com ${histAdded} item(ns) do histórico somado(s) aos atuais.` :
          cleanHist.length ? ". O histórico do arquivo não foi incluído." : "."));
    });
    actions.append(confirmBtn, cancelBtn);
    c.append(h,
      el("p", null, `Este backup traz ${cleanFav.length} item(ns) novo(s) dos favoritos` +
        (cleanHist.length ? ` e ${cleanHist.length} item(ns) novo(s) do histórico.` : ".")),
      el("p", "muted", "Importar soma aos dados atuais deste aparelho, sem apagar nem sobrescrever favoritos ou histórico que já estão aqui."),
      form, actions);
  });
});

/* ---------- render: jogos ----------
   Busca/liga/status sempre combinam. A data selecionada filtra por dia
   LOCAL, exceto na view de favoritos, que ignora a data para não esconder
   time favoritado (a barra fica atenuada e a contagem avisa). */
function matchFilters(m, { ignoreDate = false, ignoreFavorites = false } = {}) {
  const q = normalizeText($("#searchInput").value.trim());
  const league = $("#leagueFilter").value;
  const status = $("#statusFilter").value;
  if (league && String(m.leagueId) !== league) return false;
  if (status && m.status !== status) return false;
  if (!ignoreDate && state.view !== "favorites" && state.selectedDate &&
      localDayKey(m.date) !== state.selectedDate) return false;
  if (!ignoreFavorites && state.view === "favorites" &&
      !isFav("team", m.home.id) && !isFav("team", m.away.id) && !isFav("league", m.leagueId)) return false;
  const top = topLeague(m.leagueId);
  if (q && !normalizeText(`${m.home.name} ${m.away.name} ${m.league} ${top ? top.name + " " + top.aliases : ""}`).includes(q)) return false;
  return true;
}
function filteredMatches() {
  return state.matches.filter((m) => matchFilters(m))
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

const fmtTime = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

const hasScore = (m) => m.score && m.score.home != null && m.score.away != null;
/* Escudo+nome clicáveis: abre a visão do time (delegação no documento,
   sem disparar o modal da partida nem a estrela ao lado). */
function teamLink(team, variant = "", nameCls = "team-name") {
  const b = el("button", "team-link");
  b.type = "button";
  b.dataset.teamId = String(team.id);
  b.setAttribute("aria-label", `Ver dados de ${team.name}`);
  const name = el("span", nameCls, team.name);
  name.title = team.name;
  b.append(crest(team, variant), name);
  return b;
}
function teamRow(m, side) {
  const team = m[side];
  const row = el("div", "team-row");
  const goals = hasScore(m) ? m.score[side] : null;
  const other = hasScore(m) ? m.score[side === "home" ? "away" : "home"] : null;
  if (hasScore(m) && goals > other) row.classList.add("is-winner");
  if (hasScore(m) && goals < other) row.classList.add("is-loser");
  row.append(teamLink(team));
  if (hasScore(m)) row.append(el("span", "team-score", String(goals)));
  row.append(favButton("team", team.id, team.name, true));
  return row;
}

function infoRow(team, stats) {
  // Fonte nova pode não trazer estatísticas: a forma V/E/D cai para os
  // jogos encerrados já carregados, sem quebrar o card.
  const form = formOf(team, stats);
  const hasAvg = stats && (stats.gfPer != null || stats.gaPer != null);
  if (!form.length && !hasAvg) return null;
  const row = el("div", "info-row");
  row.append(el("span", "info-team", team.short || team.tla || team.name));
  if (form.length) row.append(formEl(form, team.name));
  if (hasAvg) row.append(el("span", "info-avg",
    `méd. ${fmtNum(stats.gfPer)} marcados · ${fmtNum(stats.gaPer)} sofridos`));
  return row;
}

function matchCard(m) {
  const card = el("article", "card");
  card.tabIndex = 0;
  card.dataset.matchId = String(m.id);
  // Sem role="button": o card contém as estrelas (botões) e interativo
  // dentro de interativo quebra leitores de tela. Enter/Espaço abre.
  card.setAttribute("aria-label", `Ver histórico de ${m.home.name} contra ${m.away.name} (Enter para abrir)`);
  const top = el("div", "card-top");
  const status = el("span", "status status-" + m.status);
  if (m.status === "live") status.append(el("span", "live-dot"));
  status.append(document.createTextNode(
    `${statusLabel[m.status] || m.status} · ${kickoffText(m).replace(" às ", " ")}`));
  top.append(status);
  if (m.venue) top.append(el("span", "card-venue", m.venue));
  card.append(top, teamRow(m, "home"), teamRow(m, "away"));
  const infos = [infoRow(m.home, m.homeStats), infoRow(m.away, m.awayStats)].filter(Boolean);
  if (infos.length) {
    const box = el("div", "card-infos");
    infos.forEach((r) => box.append(r));
    card.append(box);
  }
  const actions = el("div", "card-actions");
  if (isRemindable(m)) {
    const remind = el("button", "remind-btn", "Lembrar do jogo");
    remind.type = "button";
    remind.dataset.remindMatch = String(m.id);
    remind.setAttribute("aria-label",
      `Lembrar do jogo: ${m.home.name} contra ${m.away.name}, alarme 30 minutos antes`);
    actions.append(remind);
  }
  if (state.source !== "demo") {
    const share = el("button", "share-btn", "Compartilhar jogo");
    share.type = "button";
    share.dataset.shareMatch = String(m.id);
    share.setAttribute("aria-label", `Compartilhar jogo: ${m.home.name} contra ${m.away.name}`);
    actions.append(share);
  }
  if (actions.childNodes.length) card.append(actions);
  return card;
}

/* Agrupamento por liga: as 10 principais primeiro, na ordem da lista
   fixa; depois as demais na ordem estável da fonte (state.leagues);
   liga fora das duas listas vai para o fim, em ordem alfabética.
   Jogos dentro do grupo por horário (filteredMatches já ordena). */
function groupByLeague(list) {
  const topOrder = new Map(TOP_LEAGUES.map((l, i) => [l.id, i]));
  const order = new Map(state.leagues.map((l, i) => [String(l.id), i]));
  const rank = (id) => {
    const key = String(id);
    if (topOrder.has(key)) return topOrder.get(key);
    return TOP_LEAGUES.length + (order.has(key) ? order.get(key) : Number.MAX_SAFE_INTEGER);
  };
  const groups = new Map();
  list.forEach((m) => {
    const key = String(m.leagueId);
    if (!groups.has(key))
      groups.set(key, { id: m.leagueId, name: topLeague(key)?.name || m.league, matches: [] });
    groups.get(key).matches.push(m);
  });
  return [...groups.values()].sort((a, b) => {
    const ra = rank(a.id), rb = rank(b.id);
    return ra !== rb ? ra - rb : a.name.localeCompare(b.name, "pt-BR");
  });
}

function renderMatches() {
  const list = filteredMatches();
  const grid = $("#matchGrid");
  const frag = document.createDocumentFragment();
  groupByLeague(list).forEach((g) => {
    const section = el("section", "league-group");
    const head = el("div", "league-head");
    const leagueBtn = el("button", "league-link");
    leagueBtn.type = "button";
    leagueBtn.dataset.leagueId = String(g.id);
    leagueBtn.setAttribute("aria-label", `Ver tabela e jogos de ${g.name}`);
    const lname = el("span", "league-name", g.name);
    lname.title = g.name;
    leagueBtn.append(lname, el("span", "league-link-hint", "Tabela ›"));
    head.append(leagueBtn,
      el("span", "league-count", `${g.matches.length} jogo(s)`),
      favButton("league", g.id, g.name, true));
    const cards = el("div", "league-cards");
    g.matches.forEach((m) => cards.append(matchCard(m)));
    section.append(head, cards);
    frag.append(section);
  });
  grid.replaceChildren(frag);
  renderEmptyState(list);
  let suffix;
  if (state.view === "favorites") suffix = " · favoritos, todas as datas";
  else if (!state.selectedDate) suffix = " · todas as datas";
  else if (state.selectedDate === todayKey()) suffix = ` · hoje, ${dayMonth(state.selectedDate)}`;
  else suffix = ` · ${dayMonth(state.selectedDate)}/${parseDayKey(state.selectedDate).getFullYear()}`;
  $("#matchCount").textContent = `${list.length} jogo(s)${suffix}`;
}

/* Estado vazio honesto: mantém a seleção e oferece atalho, sem trocar
   de dia sozinho. O próximo dia considera busca/liga/status atuais. */
function nextMatchOfSelectedLeague() {
  // Próximo jogo da liga selecionada depois do dia atual da tela,
  // respeitando busca/status; null se a janela carregada não tem outro.
  const from = state.selectedDate || todayKey();
  return state.matches
    .filter((m) => matchFilters(m, { ignoreDate: true, ignoreFavorites: true }) &&
      localDayKey(m.date) > from)
    .sort((a, b) => new Date(a.date) - new Date(b.date))[0] || null;
}
function nextDayWithGames() {
  const from = state.selectedDate || todayKey();
  const days = state.matches
    .filter((m) => matchFilters(m, { ignoreDate: true, ignoreFavorites: true }))
    .map((m) => localDayKey(m.date))
    .filter((k) => k > from)
    .sort();
  return days[0] || null;
}
function renderEmptyState(list) {
  const box = $("#emptyState");
  box.hidden = list.length > 0;
  if (list.length) return;
  box.replaceChildren();
  const title = el("p");
  const hint = el("p", "muted");
  const actions = el("div", "empty-actions");
  const addBtn = (label, fn, primary = true) => {
    const b = el("button", "btn" + (primary ? " btn-primary" : ""), label);
    b.type = "button";
    b.addEventListener("click", (e) => {
      fn(); // o botão some com o estado vazio; foco vai ao título da lista
      if (e.detail === 0) $("#jogosTitle").focus({ preventScroll: true });
    });
    actions.append(b);
  };
  const selectedLeagueId = $("#leagueFilter").value;
  const selectedLeague = selectedLeagueId
    ? leagueCatalog().find((l) => l.id === selectedLeagueId) : null;
  if (selectedLeague && state.view !== "favorites") {
    // Liga selecionada (inclusive uma das 10) sem jogo no dia: diz isso
    // com o nome dela, mantém a seleção e mostra o próximo jogo dela
    // na janela carregada, quando houver, sem trocar de dia sozinho.
    title.append(el("strong", null, state.selectedDate
      ? `${selectedLeague.name}: sem jogos neste dia.`
      : `${selectedLeague.name}: sem jogos com esses filtros na janela carregada.`));
    const next = nextMatchOfSelectedLeague();
    if (next) {
      const nextDay = localDayKey(next.date);
      hint.textContent =
        `A seleção continua em ${selectedLeague.name}. Próximo jogo dela na janela: ` +
        `${WEEKDAY_SHORT[parseDayKey(nextDay).getDay()]} ${dayMonth(nextDay)}, ` +
        `${next.kickoffConfirmed === true ? fmtTime(next.date) : "horário a confirmar"} — ${next.home.name} × ${next.away.name}.`;
      addBtn(`Ir para ${dayMonth(nextDay)}`, () => selectDate(nextDay, { center: true }));
    } else {
      hint.textContent =
        `A seleção continua em ${selectedLeague.name}. Nenhum próximo jogo dela ` +
        "na janela carregada com os filtros atuais; ela volta a aparecer aqui " +
        "assim que a fonte trouxer jogos dela.";
    }
    addBtn(state.selectedDate ? "Ver todas as ligas neste dia" : "Ver todas as ligas", () => {
      $("#leagueFilter").value = ""; renderMatches();
    }, !next);
  } else if (state.view === "favorites") {
    title.append(el("strong", null, "Nenhum jogo de favoritos com esses filtros."));
    hint.textContent = "Favoritos mostram todas as datas; confira a busca, a liga e o status, ou favorite um time na estrela do card.";
    addBtn("Ver jogos de hoje", () => selectDate(todayKey(), { center: true }));
  } else if (state.selectedDate) {
    const isToday = state.selectedDate === todayKey();
    title.append(el("strong", null,
      `Nenhum jogo ${isToday ? "hoje" : "em " + dayMonth(state.selectedDate)} com esses filtros.`));
    hint.textContent = "O dia continua selecionado. Toque em outro dia na barra ou use o atalho:";
    const next = nextDayWithGames();
    if (next) addBtn(`Próximo dia com jogos: ${WEEKDAY_SHORT[parseDayKey(next).getDay()]} ${dayMonth(next)}`,
      () => selectDate(next, { center: true }));
    addBtn("Ver todos os jogos", () => selectDate(null), !next);
  } else {
    title.append(el("strong", null, "Nenhum jogo com esses filtros."));
    hint.textContent = "Limpe a busca ou escolha outra liga/status.";
    addBtn("Limpar filtros e voltar para hoje", clearFilters);
  }
  box.append(title, hint, actions);
}

/* Delegação única no documento (home, visão da liga/time e modal):
   estrela > time > liga > resto do card. Clicar num time nunca abre o
   modal da partida; clicar no resto do card abre o detalhe do jogo. */
document.addEventListener("click", (e) => {
  const remindBtn = e.target.closest(".remind-btn[data-remind-match]");
  if (remindBtn) {
    const m = state.matches.find((x) => String(x.id) === remindBtn.dataset.remindMatch);
    if (m) openRemind(m);
    return;
  }
  const shareBtn = e.target.closest(".share-btn[data-share-match]");
  if (shareBtn) {
    const m = state.matches.find((x) => String(x.id) === shareBtn.dataset.shareMatch);
    if (m) shareMatch(m, shareBtn);
    return;
  }
  const fav = e.target.closest(".fav-btn[data-fav-type]");
  if (fav && fav.dataset.delegated === "1") {
    const { favType, favId, favName } = fav.dataset;
    toggleFav(favType, favId, favName); // recria os cards da home
    if (e.detail === 0 && !document.contains(fav)) { // teclado: devolve o foco
      const again = [...document.querySelectorAll(".fav-btn")]
        .find((b) => b.dataset.favType === favType && b.dataset.favId === favId);
      (again || $("#emptyState:not([hidden]) .btn") || $("#jogosTitle")).focus({ preventScroll: true });
    }
    return;
  }
  const back = e.target.closest("[data-action='back']");
  if (back) { goHome(); return; }
  const teamBtn = e.target.closest("[data-team-id]");
  if (teamBtn) {
    if (!$("#modalBackdrop").hidden) closeModal();
    goTeam(teamBtn.dataset.teamId);
    return;
  }
  const leagueBtn = e.target.closest("[data-league-id]");
  if (leagueBtn) {
    if (!$("#modalBackdrop").hidden) closeModal();
    goLeague(leagueBtn.dataset.leagueId);
    return;
  }
  const mini = e.target.closest(".mini-open");
  if (mini) {
    const m = state.matches.find((x) => String(x.id) === mini.dataset.matchId);
    if (m) openMatch(m);
    return;
  }
  const card = e.target.closest(".card");
  if (!card) return;
  const m = state.matches.find((x) => String(x.id) === card.dataset.matchId);
  if (m) openMatch(m);
});
document.addEventListener("keydown", (e) => {
  if ((e.key !== "Enter" && e.key !== " ") || !e.target.classList?.contains("card")) return;
  e.preventDefault();
  const m = state.matches.find((x) => String(x.id) === e.target.dataset.matchId);
  if (m) openMatch(m);
});

/* ---------- tabela sob demanda, visão da liga e do time ----------
   A home não mostra tabela. Ela aparece ao clicar no cabeçalho da liga,
   num time (card, tabela, busca ou favoritos) ou pelo atalho da busca.
   Tudo é derivado dos jogos/tabelas já carregados, sem nova chamada
   além da tabela da liga quando ela ainda não veio. */
const leagueById = (id) => state.leagues.find((l) => String(l.id) === String(id));
function leagueName(id, fallback) {
  return topLeague(id)?.name || leagueById(id)?.name ||
    state.matches.find((m) => String(m.leagueId) === String(id))?.league ||
    fallback || "Liga";
}
function buildTeamIndex() {
  const index = new Map();
  const sorted = [...state.matches].sort((a, b) => new Date(a.date) - new Date(b.date));
  sorted.forEach((m) => {
    [["home", m.homeStats], ["away", m.awayStats]].forEach(([side, stats]) => {
      const team = m[side];
      if (!team || team.id == null) return;
      const key = String(team.id);
      if (!index.has(key)) index.set(key, { team, leagueId: m.leagueId, league: m.league, matches: [], stats: null });
      const entry = index.get(key);
      entry.team = team; // nome/escudo mais recentes
      entry.leagueId = m.leagueId;
      entry.league = m.league;
      entry.matches.push(m);
      if (stats) entry.stats = stats; // estatísticas do jogo mais recente
    });
  });
  Object.entries(state.standings).forEach(([leagueId, rows]) => {
    (rows || []).forEach((r) => {
      if (!r.team || r.team.id == null) return;
      const key = String(r.team.id);
      if (!index.has(key)) {
        index.set(key, { team: r.team, leagueId, league: leagueName(leagueId), matches: [], stats: null });
      }
    });
  });
  return index;
}
const standingsRows = (leagueId) => state.standings[String(leagueId)] || null;
const standingOf = (leagueId, teamId) =>
  (standingsRows(leagueId) || []).find((r) => String(r.team?.id) === String(teamId)) || null;

function buildStandingsTable(rows, highlightTeamId = null) {
  const wrap = el("div", "table-wrap");
  const table = el("table");
  const thead = el("thead");
  const htr = el("tr");
  ["#", "Time", "P", "J", "V", "E", "D", "GP", "GC", "SG", "Forma"].forEach((h) => htr.append(el("th", null, h)));
  const favTh = el("th");
  favTh.append(el("span", "sr-only", "Favoritar"));
  htr.append(favTh);
  thead.append(htr);
  const tbody = el("tbody");
  const cell = (v) => el("td", null, v == null ? "—" : String(v));
  rows.forEach((r) => {
    const tr = el("tr");
    if (highlightTeamId != null && String(r.team?.id) === String(highlightTeamId)) tr.classList.add("is-highlight");
    tr.append(cell(r.position));
    const tc = el("td", "team-cell");
    tc.append(teamLink(r.team, "crest-sm", "team-cell-name"));
    tr.append(tc, cell(r.points), cell(r.played), cell(r.wins), cell(r.draws), cell(r.losses),
      cell(r.goalsFor), cell(r.goalsAgainst), cell(r.goalDifference));
    const fc = el("td");
    fc.append(formEl(formOf(r.team, { form: r.form }), r.team.name));
    tr.append(fc);
    const fav = el("td");
    fav.append(favButton("team", r.team.id, r.team.name, true));
    tr.append(fav);
    tbody.append(tr);
  });
  table.append(thead, tbody);
  wrap.append(table);
  return wrap;
}

/* Seção de tabela que se preenche quando a fonte responde; se a liga
   não tem tabela na fonte, mostra aviso honesto em vez de quadro vazio. */
function tableSection(leagueId, highlightTeamId = null, heading = "Tabela") {
  const section = el("section", "detail-section");
  section.append(el("h3", null, heading));
  const box = el("div");
  section.append(box);
  const fill = () => {
    if (!box.isConnected && document.body.contains(section) === false && section.parentNode) return;
    const rows = standingsRows(leagueId);
    box.replaceChildren();
    if (rows && rows.length) {
      box.append(buildStandingsTable(rows, highlightTeamId));
      const at = state.standingsAt[String(leagueId)];
      if (at) box.append(el("p", "muted",
        `Tabela consultada em ${fmtDate(at)}; a fonte pode ter cache de até 6 h, então ela pode atrasar em relação ao jogo.`));
    } else box.append(el("p", "muted", "Sem tabela para esta liga na fonte atual."));
  };
  if (standingsRows(leagueId)) fill();
  else {
    box.append(el("p", "muted", "Carregando tabela…"));
    loadStandings(leagueId).then(() => { if (section.isConnected) fill(); });
  }
  return section;
}

function backButton() {
  const b = el("button", "btn back-btn", "← Voltar aos jogos");
  b.type = "button";
  b.dataset.action = "back";
  return b;
}
function detailTitle(text) {
  const h = el("h2", "detail-title", text);
  h.id = "detailTitle";
  h.tabIndex = -1;
  return h;
}
function notFoundView(what) {
  const frag = document.createDocumentFragment();
  const head = el("div", "detail-head");
  head.append(backButton(), detailTitle(what),
    el("p", "detail-meta", "Não encontramos esses dados no recorte carregado da fonte. Volte aos jogos e tente por um card ou pela busca."));
  frag.append(head);
  return frag;
}

function renderLeagueView(leagueId) {
  const matches = state.matches
    .filter((m) => String(m.leagueId) === String(leagueId))
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  const known = leagueById(leagueId) || topLeague(leagueId);
  if (!known && !matches.length) return notFoundView("Liga não encontrada");
  const name = leagueName(leagueId);
  const frag = document.createDocumentFragment();
  const head = el("div", "detail-head");
  const actions = el("div", "detail-actions");
  actions.append(favButton("league", leagueId, name, false, true));
  if (state.source !== "demo") {
    const share = el("button", "btn", "Compartilhar tabela");
    share.type = "button";
    share.setAttribute("aria-label", `Compartilhar tabela e jogos de ${name}`);
    share.addEventListener("click", () => shareLeague(leagueId, name, share));
    actions.append(share);
  }
  head.append(backButton(), detailTitle(name),
    el("p", "detail-meta", `${matches.length} jogo(s) no recorte carregado · tabela e jogos da liga`),
    actions);
  frag.append(head, tableSection(leagueId, null, `Tabela — ${name}`));
  const officialLeague = officialLinksSection(leagueId);
  if (officialLeague) frag.append(officialLeague);

  const now = Date.now();
  const upcoming = matches.filter((m) => m.status === "live" || new Date(m.date).getTime() >= now - 3 * 3600e3);
  const past = matches.filter((m) => !upcoming.includes(m)).reverse().slice(0, 20);
  const gamesSection = (title, list) => {
    if (!list.length) return;
    const section = el("section", "detail-section");
    section.append(el("h3", null, title));
    const cards = el("div", "league-cards");
    list.forEach((m) => cards.append(matchCard(m)));
    section.append(cards);
    frag.append(section);
  };
  gamesSection("Próximos jogos", upcoming);
  gamesSection("Jogos recentes", past);
  if (!matches.length) frag.append(el("p", "muted",
    `Sem jogos de ${name} no recorte carregado da fonte agora. ` +
    "A liga continua no filtro e na busca; quando a fonte trouxer jogos dela, eles aparecem aqui."));
  return frag;
}

/* Estatísticas do time: as da fonte quando existem; senão derivadas da
   linha da tabela ou dos jogos encerrados já carregados — sempre com o
   recorte dito na tela, sem inventar número. */
function teamStats(entry) {
  if (entry.stats) {
    return { stats: entry.stats, note: `Médias dos últimos ${entry.stats.played ?? "—"} jogos registrados na fonte.` };
  }
  const row = standingOf(entry.leagueId, entry.team.id);
  if (row && row.played) {
    return {
      stats: {
        played: row.played, wins: row.wins, draws: row.draws, losses: row.losses,
        gfPer: row.goalsFor / row.played, gaPer: row.goalsAgainst / row.played, form: row.form || []
      },
      note: `Médias calculadas da tabela da liga (${row.played} jogos).`
    };
  }
  const finished = entry.matches.filter((m) => m.status === "finished" && hasScore(m));
  if (finished.length) {
    let gf = 0, ga = 0, wins = 0, draws = 0, losses = 0;
    const form = finished.map((m) => {
      const isHome = String(m.home.id) === String(entry.team.id);
      const f = isHome ? m.score.home : m.score.away;
      const a = isHome ? m.score.away : m.score.home;
      gf += f; ga += a;
      if (f > a) { wins++; return "V"; }
      if (f < a) { losses++; return "D"; }
      draws++; return "E";
    });
    return {
      stats: {
        played: finished.length, wins, draws, losses,
        gfPer: gf / finished.length, gaPer: ga / finished.length, form
      },
      note: `Médias calculadas dos ${finished.length} jogo(s) encerrados no recorte carregado.`
    };
  }
  return { stats: null, note: "Sem estatísticas históricas deste time na fonte atual." };
}

function miniMatch(m, teamId) {
  const isHome = String(m.home.id) === String(teamId);
  const opp = isHome ? m.away : m.home;
  const row = el("div", "mini-match");
  row.append(el("span", "mini-date",
      m.status === "scheduled" && m.kickoffConfirmed !== true
        ? `${dayMonth(localDayKey(m.date))} · horário a confirmar`
        : `${dayMonth(localDayKey(m.date))} ${fmtTime(m.date)}`),
    el("span", "mini-venue", isHome ? "casa" : "fora"),
    teamLink(opp, "crest-sm", "team-cell-name"));
  if (m.status === "finished" && hasScore(m)) {
    const f = isHome ? m.score.home : m.score.away;
    const a = isHome ? m.score.away : m.score.home;
    const result = f > a ? "V" : f < a ? "D" : "E";
    const badge = el("span", "result-badge f-" + result, result);
    badge.setAttribute("aria-hidden", "true");
    row.append(badge);
  }
  const open = el("button", "mini-open",
    hasScore(m) ? `${m.score.home} × ${m.score.away}` : (statusLabel[m.status] || m.status));
  open.type = "button";
  open.dataset.matchId = String(m.id);
  open.setAttribute("aria-label", `Ver detalhe da partida ${m.home.name} contra ${m.away.name}`);
  row.append(open);
  return row;
}

function renderTeamView(teamId) {
  const entry = buildTeamIndex().get(String(teamId));
  if (!entry) return notFoundView("Time não encontrado");
  const { team } = entry;
  const name = leagueName(entry.leagueId, entry.league);
  const frag = document.createDocumentFragment();

  const head = el("div", "detail-head");
  const hero = el("div", "team-hero");
  const heroText = el("div", "team-hero-text");
  const meta = el("p", "detail-meta");
  const leagueBtn = el("button", "inline-link", name);
  leagueBtn.type = "button";
  leagueBtn.dataset.leagueId = String(entry.leagueId);
  leagueBtn.classList.add("league-link-inline");
  leagueBtn.setAttribute("aria-label", `Ver tabela e jogos de ${name}`);
  const position = el("span", null, "");
  meta.append(leagueBtn, position);
  heroText.append(detailTitle(team.name), meta);
  hero.append(crest(team, "crest-xl"), heroText);
  const actions = el("div", "detail-actions");
  actions.append(favButton("team", team.id, team.name, false, true));
  const leagueAction = el("button", "btn", "Ver tabela da liga");
  leagueAction.type = "button";
  leagueAction.dataset.leagueId = String(entry.leagueId);
  leagueAction.classList.add("league-link-btn");
  actions.append(leagueAction);
  head.append(backButton(), hero, actions);
  frag.append(head);

  const paintPosition = () => {
    const row = standingOf(entry.leagueId, team.id);
    position.textContent = row
      ? ` · ${row.position}º na tabela · ${row.points} pts em ${row.played} jogos`
      : standingsRows(entry.leagueId) ? " · sem posição na tabela da fonte" : "";
  };
  paintPosition();
  if (!standingsRows(entry.leagueId)) {
    loadStandings(entry.leagueId).then(() => { if (position.isConnected) paintPosition(); });
  }

  const { stats, note } = teamStats(entry);
  const statsSection = el("section", "detail-section");
  statsSection.append(el("h3", null, "Forma e médias recentes"));
  if (stats && (stats.form?.length || stats.gfPer != null || stats.gaPer != null)) {
    const teamForm = formOf(team, stats);
    if (teamForm.length) {
      const formRow = el("div", "detail-form-row");
      formRow.append(formEl(teamForm, team.name),
        el("span", "muted", `V/E/D: ${stats.wins ?? "—"}/${stats.draws ?? "—"}/${stats.losses ?? "—"}`));
      statsSection.append(formRow);
    }
    const kv = el("div", "kv");
    [["Gols marcados por jogo", fmtNum(stats.gfPer)],
     ["Gols sofridos por jogo", fmtNum(stats.gaPer)]].forEach(([label, value]) => {
      const d = el("div");
      d.append(el("span", "kv-label", label), el("strong", null, value));
      kv.append(d);
    });
    statsSection.append(kv, el("p", "muted", note));
  } else {
    statsSection.append(el("p", "muted", note));
  }
  frag.append(statsSection);

  const sorted = [...entry.matches].sort((a, b) => new Date(a.date) - new Date(b.date));
  const recent = sorted.filter((m) => m.status === "finished").reverse().slice(0, 8);
  const next = sorted.filter((m) => m.status !== "finished").slice(0, 8);
  const listSection = (title, list, emptyText) => {
    const section = el("section", "detail-section");
    section.append(el("h3", null, title));
    if (list.length) {
      const box = el("div", "mini-list");
      list.forEach((m) => box.append(miniMatch(m, team.id)));
      section.append(box);
    } else section.append(el("p", "muted", emptyText));
    frag.append(section);
  };
  listSection("Últimos jogos", recent, "Nenhum jogo encerrado deste time no recorte carregado.");
  listSection("Próximos jogos", next, "Nenhum próximo jogo deste time no recorte carregado.");

  frag.append(tableSection(entry.leagueId, team.id, `Tabela — ${name}`));
  const officialTeam = officialLinksSection(entry.leagueId);
  if (officialTeam) frag.append(officialTeam);
  return frag;
}

/* ---------- rotas por hash: #liga/{id}, #time/{id}, resto = home ----------
   Hash de login (tokens do OAuth/recuperação) não é rota: ignora. */
function renderDetail({ focus = true } = {}) {
  const detail = $("#detailView");
  const home = $("#homeView");
  if (state.route.name === "home") {
    detail.hidden = true;
    home.hidden = false;
    $("#detailContent").replaceChildren();
    return;
  }
  home.hidden = true;
  detail.hidden = false;
  const content = state.route.name === "league"
    ? renderLeagueView(state.route.id)
    : renderTeamView(state.route.id);
  $("#detailContent").replaceChildren(content);
  window.scrollTo({ top: 0 });
  if (focus) $("#detailTitle")?.focus({ preventScroll: true });
}
function setHash(hash) {
  if (location.hash === hash) applyRoute();
  else location.hash = hash;
}
const goLeague = (id) => setHash(`#liga/${encodeURIComponent(id)}`);
const goTeam = (id) => setHash(`#time/${encodeURIComponent(id)}`);
function goHome() {
  setHash("#jogos");
  $("#jogosTitle").focus({ preventScroll: true });
}
function applyRoute() {
  const hash = location.hash || "";
  if (hash.includes("=")) return; // retorno de login, não navegação
  const jogo = hash.match(/^#jogo\/(.+)$/);
  if (jogo) {
    state.route = { name: "home" };
    renderDetail({ focus: false });
    let jogoId = "";
    try { jogoId = decodeURIComponent(jogo[1]).slice(0, 160); } catch { jogoId = ""; }
    const match = jogoId ? state.matches.find((x) => String(x.id) === jogoId) : null;
    if (match) openMatch(match);
    else openModal((c) => {
      const h = el("h2", null, "Jogo não encontrado"); h.id = "modalTitle";
      c.append(h, el("p", "muted",
        "Esse jogo não está no recorte carregado da fonte agora. Ele pode ter saído da janela de jogos; volte à lista e procure pelos times."));
    });
    return;
  }
  // Voltar do navegador saindo de #jogo/... fecha o modal do jogo.
  if (state.modalMatchId && !$("#modalBackdrop").hidden) closeModal();
  const m = hash.match(/^#(liga|time)\/(.+)$/);
  if (m) {
    let routeId = "";
    try { routeId = decodeURIComponent(m[2]).slice(0, 160); } catch { routeId = ""; }
    state.route = { name: m[1] === "liga" ? "league" : "team", id: routeId };
    renderDetail();
    return;
  }
  const wasDetail = state.route.name !== "home";
  state.route = { name: "home" };
  renderDetail({ focus: false });
  if (wasDetail && (hash === "#jogos" || hash === "" || hash === "#")) {
    $("#jogos")?.scrollIntoView();
  } else if (["#favoritos", "#historico", "#jogos", "#ao-vivo"].includes(hash)) {
    document.querySelector(hash)?.scrollIntoView();
  }
}
window.addEventListener("hashchange", applyRoute);

/* ---------- atalhos da busca: liga/time direto da pesquisa ---------- */
const normalizeText = (s) => String(s || "").toLowerCase()
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function renderSearchResults() {
  const box = $("#searchResults");
  const q = normalizeText($("#searchInput").value.trim());
  if (q.length < 2) { box.hidden = true; box.replaceChildren(); return; }
  // Catálogo completo: as 10 principais aparecem na busca mesmo sem
  // jogo no dia/janela e mesmo fora do payload, pelo nome canônico
  // ou pelo nome que a fonte usa (aliases). Ordem: as 10 primeiro.
  const leagueHits = leagueCatalog()
    .filter((l) => normalizeText(`${l.name} ${l.aliases || ""}`).includes(q))
    .slice(0, 6)
    .map((l) => [l.id, l.name]);
  const teamHits = [...buildTeamIndex().values()]
    .filter((e) => normalizeText(e.team.name).includes(q) ||
      normalizeText(e.team.short || e.team.tla || "").includes(q))
    .sort((a, b) => a.team.name.localeCompare(b.team.name, "pt-BR"))
    .slice(0, 6);
  box.replaceChildren();
  box.hidden = false;
  box.append(el("p", "search-results-title", "Ir direto para:"));
  if (!leagueHits.length && !teamHits.length) {
    box.append(el("p", "muted", "Nenhuma liga ou time com esse nome. As 10 principais ligas estão sempre no filtro de ligas."));
    return;
  }
  const chips = el("div", "search-chips");
  leagueHits.forEach(([id, name]) => {
    const b = el("button", "search-chip league-link");
    b.type = "button";
    b.dataset.leagueId = id;
    b.setAttribute("aria-label", `Ver tabela e jogos de ${name}`);
    b.append(el("span", null, `Liga: ${name} — ver tabela`));
    chips.append(b);
  });
  teamHits.forEach((e) => {
    const b = el("button", "search-chip team-link");
    b.type = "button";
    b.dataset.teamId = String(e.team.id);
    b.setAttribute("aria-label", `Ver dados de ${e.team.name}`);
    b.append(crest(e.team, "crest-sm"), el("span", null, `Time: ${e.team.name}`));
    chips.append(b);
  });
  box.append(chips);
}

function renderFavorites() {
  const box = $("#favList"); box.replaceChildren();
  if (!state.favorites.length) { box.append(el("p", "muted", "Nenhum item favoritado ainda. Toque na estrela de um time ou liga.")); return; }
  const index = buildTeamIndex();
  state.favorites.forEach((f) => {
    const item = el("div", "list-item");
    let link;
    if (f.type === "league") {
      link = el("button", "league-link");
      link.type = "button";
      link.dataset.leagueId = String(f.id);
      link.setAttribute("aria-label", `Ver tabela e jogos de ${f.name}`);
      link.append(el("span", "league-name", `Liga · ${leagueName(f.id, f.name)}`));
    } else {
      const known = index.get(String(f.id))?.team || { id: f.id, name: f.name };
      link = teamLink(known, "crest-sm", "team-cell-name");
      link.querySelector(".team-cell-name").textContent = `Time · ${f.name}`;
    }
    item.append(link, favButton(f.type, f.id, f.name));
    box.append(item);
  });
}
function renderHistory() {
  const box = $("#historyList"); box.replaceChildren();
  if (!state.history.length) { box.append(el("p", "muted", "Suas buscas e jogos vistos aparecem aqui.")); return; }
  state.history.slice(0, 15).forEach((h) => {
    const item = el("div", "list-item");
    item.append(el("span", null, `${h.kind === "busca" ? "Busca" : "Jogo visto"} · ${h.label}`),
      el("span", "muted", fmtDate(h.at)));
    box.append(item);
  });
}
function renderAll() {
  renderMatches();
  renderFavorites();
  renderHistory();
  renderSearchResults();
  if (state.route.name !== "home") renderDetail({ focus: false });
}

/* ---------- modal genérico ---------- */
let lastFocus = null;
function openModal(build) {
  lastFocus = document.activeElement;
  const content = $("#modalContent"); content.replaceChildren();
  build(content);
  $("#modalBackdrop").hidden = false;
  $("#modalClose").focus();
}
function closeModal() {
  $("#modalBackdrop").hidden = true;
  state.modalMatchId = null;
  if (location.hash.startsWith("#jogo/"))
    history.replaceState(null, "", location.pathname + "#jogos");
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  else if (lastFocus?.dataset?.matchId) { // card recriado (estrela no modal)
    const card = document.querySelector(`#matchGrid .card[data-match-id="${CSS.escape(lastFocus.dataset.matchId)}"]`);
    (card || $("#jogosTitle")).focus({ preventScroll: true });
  } else if (lastFocus) $("#jogosTitle").focus({ preventScroll: true });
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || $("#modalBackdrop").hidden) return;
  const focusables = [...document.querySelectorAll(".modal button, .modal input, .modal select, .modal a[href]")]
    .filter((n) => !n.disabled && n.offsetParent !== null);
  if (!focusables.length) return;
  const first = focusables[0], last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
$("#modalClose").addEventListener("click", closeModal);
$("#modalBackdrop").addEventListener("click", (e) => { if (e.target.id === "modalBackdrop") closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

/* ---------- detalhe da partida (só histórico) ---------- */
function compareRow(label, homeVal, awayVal) {
  const wrap = el("div", "compare-row");
  const lab = el("div", "compare-label");
  lab.append(el("strong", null, fmtNum(homeVal)), el("span", null, label), el("strong", null, fmtNum(awayVal)));
  const bar = el("div", "bar");
  const max = Math.max(homeVal || 0, awayVal || 0, 0.01);
  const left = el("i"); left.style.setProperty("--w", `${((homeVal || 0) / max) * 100}%`);
  const right = el("i", "right"); right.style.setProperty("--w", `${((awayVal || 0) / max) * 100}%`);
  bar.append(left, right); wrap.append(lab, bar);
  return wrap;
}
function openMatch(m) {
  state.modalMatchId = String(m.id);
  pushHistory("jogo", `${m.home.name} × ${m.away.name}`);
  if (location.hash !== `#jogo/${encodeURIComponent(m.id)}`)
    history.pushState(null, "", `#jogo/${encodeURIComponent(m.id)}`);
  openModal((c) => {
    const meta = el("p", "muted");
    const leagueBtn = el("button", "inline-link", leagueName(m.leagueId, m.league));
    leagueBtn.type = "button";
    leagueBtn.dataset.leagueId = String(m.leagueId);
    leagueBtn.setAttribute("aria-label", `Ver tabela e jogos de ${leagueName(m.leagueId, m.league)}`);
    meta.append(leagueBtn, document.createTextNode(
      ` · ${m.status === "scheduled" ? kickoffText(m) : fmtDate(m.date)} · ${statusLabel[m.status] || m.status}${m.venue ? " · " + m.venue : ""}`));
    c.append(meta);
    const h = el("h2", "modal-teams"); h.id = "modalTitle";
    const side = (team) => {
      const d = teamLink(team, "crest-lg", "modal-team-name");
      d.classList.add("modal-team");
      return d;
    };
    // Centro em destaque: placar grande entre os times; sem placar
    // (jogo futuro), horário grande com a data logo abaixo.
    const center = el("span", "modal-score");
    if (hasScore(m)) {
      center.textContent = `${m.score.home} – ${m.score.away}`;
    } else {
      const unconfirmed = m.status === "scheduled" && m.kickoffConfirmed !== true;
      center.append(el("span", "modal-score-main", unconfirmed ? "—" : fmtTime(m.date)),
        el("span", "modal-score-sub",
          dayMonth(localDayKey(m.date)) + (unconfirmed ? " · horário a confirmar" : "")));
    }
    h.append(side(m.home), center, side(m.away));
    c.append(h);
    const favs = el("div", "card-stats");
    favs.append(favButton("team", m.home.id, m.home.name), el("span", null, m.home.name),
      favButton("team", m.away.id, m.away.name), el("span", null, m.away.name),
      favButton("league", m.leagueId, m.league), el("span", null, m.league));
    c.append(favs);
    const matchActions = el("div", "modal-actions");
    if (isRemindable(m)) {
      const remind = el("button", "remind-btn", "Lembrar do jogo");
      remind.type = "button";
      remind.dataset.remindMatch = String(m.id);
      remind.setAttribute("aria-label",
        `Lembrar do jogo: ${m.home.name} contra ${m.away.name}, alarme 30 minutos antes`);
      matchActions.append(remind);
    }
    if (state.source !== "demo") {
      const share = el("button", "btn", "Compartilhar jogo");
      share.type = "button";
      share.dataset.shareMatch = String(m.id);
      share.classList.add("share-btn");
      share.setAttribute("aria-label", `Compartilhar jogo: ${m.home.name} contra ${m.away.name}`);
      matchActions.append(share);
    }
    if (matchActions.childNodes.length) c.append(matchActions);

    if (m.homeStats && m.awayStats) {
      c.append(el("h3", null, "Ataque × defesa no histórico recente"));
      c.append(el("p", "muted",
        `Médias dos últimos jogos registrados de cada time (${m.homeStats.played} do mandante, ${m.awayStats.played} do visitante). Comparação descritiva do passado.`));
      const cmp = el("div", "compare");
      cmp.append(
        compareRow("Gols marcados por jogo", m.homeStats.gfPer, m.awayStats.gfPer),
        compareRow("Gols sofridos por jogo", m.homeStats.gaPer, m.awayStats.gaPer),
        compareRow("Ataque do mandante × defesa do visitante (gols/jogo)", m.homeStats.gfPer, m.awayStats.gaPer),
        compareRow("Ataque do visitante × defesa do mandante (gols/jogo)", m.awayStats.gfPer, m.homeStats.gaPer)
      );
      c.append(cmp);
      const kv = el("div", "kv");
      [[`${m.home.name} — forma`, null, formOf(m.home, m.homeStats)], [`${m.away.name} — forma`, null, formOf(m.away, m.awayStats)],
       [`${m.home.name} — V/E/D`, `${m.homeStats.wins}/${m.homeStats.draws}/${m.homeStats.losses}`],
       [`${m.away.name} — V/E/D`, `${m.awayStats.wins}/${m.awayStats.draws}/${m.awayStats.losses}`]
      ].forEach(([label, value, form]) => {
        const d = el("div"); d.append(el("span", "kv-label", label));
        if (form) d.append(formEl(form, label.replace(/ — forma$/, "")));
        else d.append(el("strong", null, value));
        kv.append(d);
      });
      c.append(kv);
    } else if (m.homeStats || m.awayStats) {
      // Fonte nova pode trazer estatísticas de um lado só: mostra o que
      // existe, em linha, e diz o que falta — sem inventar o outro lado.
      c.append(el("h3", null, "Forma recente"));
      const kv = el("div", "kv");
      [[m.home, m.homeStats], [m.away, m.awayStats]].forEach(([team, stats]) => {
        const d = el("div");
        d.append(el("span", "kv-label", `${team.name} — forma`));
        const form = formOf(team, stats);
        if (form.length) d.append(formEl(form, team.name));
        else d.append(el("strong", null, "sem dados na fonte"));
        kv.append(d);
      });
      c.append(kv);
    } else {
      c.append(el("p", "muted", "Sem estatísticas históricas suficientes na fonte para este jogo."));
    }

    c.append(el("h3", null, "Confrontos anteriores registrados"));
    if (m.h2h && m.h2h.length) {
      const list = el("div", "list");
      m.h2h.forEach((g) => {
        const item = el("div", "list-item");
        item.append(el("span", null, `${g.home} ${g.score.home} × ${g.score.away} ${g.away}`),
          el("span", "muted", fmtDate(g.date)));
        list.append(item);
      });
      c.append(list);
    } else c.append(el("p", "muted", "Nenhum confronto anterior no recorte da fonte."));

    if (m.extraStats) {
      c.append(el("h3", null, "Outras médias da fonte"));
      const cmp = el("div", "compare");
      if (m.extraStats.corners) cmp.append(compareRow("Escanteios por jogo", m.extraStats.corners.home, m.extraStats.corners.away));
      if (m.extraStats.cards) cmp.append(compareRow("Cartões por jogo", m.extraStats.cards.home, m.extraStats.cards.away));
      c.append(cmp);
    }

    if (m.summary) { c.append(el("h3", null, "Resumo estatístico")); c.append(el("p", null, m.summary)); }
    const officialMatch = officialLinksSection(m.leagueId, true);
    if (officialMatch) c.append(officialMatch);
  });
}

/* ---------- conta / Supabase ---------- */
async function getSupabase() {
  if (!authConfigured) return null;
  if (!state.supabase) {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    state.supabase = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  }
  return state.supabase;
}
async function refreshUser() {
  const sb = await getSupabase().catch(() => null);
  if (!sb) return;
  if (!state._authListener) { state._authListener = true; sb.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") openResetPassword(); }); }
  const { data } = await sb.auth.getSession();
  state.user = data.session?.user || null;
  $("#accountBtn").textContent = state.user ? "Minha conta" : "Entrar";
  if (state.user) await pullUserData();
}
async function pullUserData() {
  const sb = state.supabase; if (!sb || !state.user) return;
  const [fav, hist, prof] = await Promise.all([
    sb.from("favorites").select("kind,external_id,name"),
    sb.from("history").select("kind,label,created_at").order("created_at", { ascending: false }).limit(50),
    sb.from("profiles").select("display_name,theme").eq("id", state.user.id).maybeSingle()
  ]);
  const remoteFav = (fav.data || []).map((f) => ({ type: f.kind, id: f.external_id, name: f.name }));
  const seen = new Set(remoteFav.map((f) => f.type + ":" + f.id));
  state.favorites = [...remoteFav, ...state.favorites.filter((f) => !seen.has(f.type + ":" + f.id))];
  save("fr_favorites", state.favorites);
  const remoteHist = (hist.data || []).map((h) => ({ kind: h.kind, label: h.label, at: h.created_at }));
  const seenH = new Set(remoteHist.map((h) => h.kind + ":" + h.label));
  state.history = [...remoteHist, ...state.history.filter((h) => !seenH.has(h.kind + ":" + h.label))]
    .sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 50);
  save("fr_history", state.history);
  syncFavorites();
  if (prof.data?.theme) { document.documentElement.dataset.theme = prof.data.theme; save("fr_theme", prof.data.theme); }
  renderAll();
}
async function syncFavorites() {
  const sb = state.supabase; if (!sb || !state.user) return;
  const rows = state.favorites.map((f) => ({ user_id: state.user.id, kind: f.type, external_id: String(f.id), name: f.name }));
  if (rows.length) {
    const { error } = await sb.from("favorites").upsert(rows, { onConflict: "user_id,kind,external_id" });
    if (error) return;
  }
  const { data: existing } = await sb.from("favorites").select("id,kind,external_id").eq("user_id", state.user.id);
  const keep = new Set(rows.map((r) => r.kind + ":" + r.external_id));
  const stale = (existing || []).filter((r) => !keep.has(r.kind + ":" + r.external_id)).map((r) => r.id);
  if (stale.length) await sb.from("favorites").delete().in("id", stale);
}
async function syncHistory() {
  const sb = state.supabase; if (!sb || !state.user || !state.history.length) return;
  const h = state.history[0];
  await sb.from("history").insert({ user_id: state.user.id, kind: h.kind, label: h.label });
  const { data: old } = await sb.from("history").select("id").eq("user_id", state.user.id)
    .order("created_at", { ascending: false }).range(50, 500);
  if (old?.length) await sb.from("history").delete().in("id", old.map((r) => r.id));
}
async function syncProfile(patch) {
  const sb = state.supabase; if (!sb || !state.user) return;
  await sb.from("profiles").upsert({ id: state.user.id, ...patch });
}

function msgBox(c, text, isError) {
  const m = el("p", "msg" + (isError ? " error" : ""), text); c.prepend(m); return m;
}
function field(label, type, attrs = {}) {
  const wrap = el("label", null, label);
  const input = el("input"); input.type = type;
  Object.entries(attrs).forEach(([k, v]) => input.setAttribute(k, v));
  wrap.append(input); return { wrap, input };
}

function openAccount() {
  openModal((c) => {
    const h = el("h2", null, state.user ? "Minha conta" : "Entrar"); h.id = "modalTitle"; c.append(h);
    if (!authConfigured) {
      c.append(el("p", "msg", "Login em configuração. Por enquanto você usa o Football Radar como visitante: favoritos e histórico ficam salvos neste aparelho."));
      return;
    }
    if (state.user) return renderProfile(c);
    renderLogin(c);
  });
}
function renderLogin(c) {
  const form = el("form", "form-stack");
  const email = field("E-mail", "email", { required: "", autocomplete: "email" });
  const pass = field("Senha", "password", { required: "", autocomplete: "current-password" });
  const submit = el("button", "btn btn-primary", "Entrar"); submit.type = "submit";
  const google = el("button", "btn", "Continuar com Google"); google.type = "button";
  const signup = el("button", "btn", "Criar conta"); signup.type = "button";
  const recover = el("button", "btn", "Esqueci minha senha"); recover.type = "button";
  const resend = el("button", "btn", "Reenviar e-mail de confirmação"); resend.type = "button";
  form.append(email.wrap, pass.wrap, submit, google, signup, recover, resend);
  c.append(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); submit.disabled = true;
    try {
      const sb = await getSupabase();
      const { error } = await sb.auth.signInWithPassword({ email: email.input.value, password: pass.input.value });
      if (error) return msgBox(c, "Não foi possível entrar. Confira e-mail e senha.", true);
      await refreshUser(); closeModal();
    } catch { msgBox(c, "Serviço de conta indisponível no momento. Tente de novo em instantes.", true); }
    finally { submit.disabled = false; }
  });
  google.addEventListener("click", () => {
    // Redirect direto ao endpoint OAuth do Supabase: não depende do SDK
    // carregar da CDN (se ele falhar, o botão continua funcionando).
    google.disabled = true;
    const url = cfg.supabaseUrl + "/auth/v1/authorize?provider=google&redirect_to=" +
      encodeURIComponent(location.origin);
    location.assign(url);
  });
  signup.addEventListener("click", () => { c.replaceChildren(); renderSignup(c); });
  recover.addEventListener("click", async () => {
    if (!email.input.value) return msgBox(c, "Digite seu e-mail acima para receber o link de recuperação.", true);
    const sb = await getSupabase();
    await sb.auth.resetPasswordForEmail(email.input.value, { redirectTo: location.origin });
    msgBox(c, "Se o e-mail estiver cadastrado, o link de recuperação foi enviado.");
  });
  resend.addEventListener("click", async () => {
    if (!email.input.value) return msgBox(c, "Digite seu e-mail acima para reenviar a confirmação.", true);
    const sb = await getSupabase();
    await sb.auth.resend({ type: "signup", email: email.input.value, options: { emailRedirectTo: location.origin } });
    msgBox(c, "Se houver cadastro pendente para esse e-mail, a confirmação foi reenviada.");
  });
}
function openResetPassword() {
  openModal((c) => {
    const h = el("h2", null, "Nova senha"); h.id = "modalTitle"; c.append(h);
    const form = el("form", "form-stack");
    const pass = field("Nova senha (mín. 8 caracteres)", "password", { required: "", minlength: "8", autocomplete: "new-password" });
    const pass2 = field("Repetir nova senha", "password", { required: "", autocomplete: "new-password" });
    const submit = el("button", "btn btn-primary", "Salvar nova senha"); submit.type = "submit";
    form.append(pass.wrap, pass2.wrap, submit); c.append(form);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (pass.input.value !== pass2.input.value) return msgBox(c, "As senhas não conferem.", true);
      const sb = await getSupabase();
      const { error } = await sb.auth.updateUser({ password: pass.input.value });
      if (error) return msgBox(c, "Não foi possível trocar a senha. Peça um novo link de recuperação.", true);
      history.replaceState(null, "", location.pathname);
      await refreshUser(); closeModal();
    });
  });
}
function renderSignup(c) {
  // Cadastro em etapas: 1 dados -> 2 confirmar -> 3 sucesso
  const h = el("h2", null, "Criar conta"); h.id = "modalTitle"; c.append(h);
  const steps = el("div", "steps"); steps.append(el("i", "on"), el("i"), el("i")); c.append(steps);
  const form = el("form", "form-stack");
  const name = field("Nome", "text", { required: "", autocomplete: "name", maxlength: "80" });
  const email = field("E-mail", "email", { required: "", autocomplete: "email" });
  const pass = field("Senha (mín. 8 caracteres)", "password", { required: "", minlength: "8", autocomplete: "new-password" });
  const pass2 = field("Repetir senha", "password", { required: "", autocomplete: "new-password" });
  const termsWrap = el("label");
  const terms = el("input"); terms.type = "checkbox"; terms.required = true;
  termsWrap.append(terms, document.createTextNode(" Li e aceito os termos e a privacidade."));
  const next = el("button", "btn btn-primary", "Continuar"); next.type = "submit";
  form.append(name.wrap, email.wrap, pass.wrap, pass2.wrap, termsWrap, next);
  c.append(form);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (pass.input.value !== pass2.input.value) return msgBox(c, "As senhas não conferem.", true);
    c.replaceChildren();
    const h2 = el("h2", null, "Confirmar dados"); h2.id = "modalTitle"; c.append(h2);
    const st = el("div", "steps"); st.append(el("i", "on"), el("i", "on"), el("i")); c.append(st);
    const kv = el("div", "kv");
    [["Nome", name.input.value], ["E-mail", email.input.value]].forEach(([k, v]) => {
      const d = el("div"); d.append(el("span", "kv-label", k), el("strong", null, v)); kv.append(d);
    });
    c.append(kv);
    const actions = el("div", "form-stack");
    const back = el("button", "btn", "Voltar e corrigir"); back.type = "button";
    const confirm = el("button", "btn btn-primary", "Confirmar e criar conta"); confirm.type = "button";
    actions.append(confirm, back); c.append(actions);
    back.addEventListener("click", () => { c.replaceChildren(); renderSignup(c); });
    confirm.addEventListener("click", async () => {
      confirm.disabled = true;
      let sb, error;
      try { sb = await getSupabase(); } catch { confirm.disabled = false; return msgBox(c, "Serviço de conta indisponível no momento.", true); }
      ({ error } = await sb.auth.signUp({
        email: email.input.value, password: pass.input.value,
        options: { data: { display_name: name.input.value }, emailRedirectTo: location.origin }
      }));
      if (error) { confirm.disabled = false; return msgBox(c, "Não foi possível criar a conta. Tente outro e-mail ou entre se já tiver conta.", true); }
      c.replaceChildren();
      const h3 = el("h2", null, "Conta criada"); h3.id = "modalTitle"; c.append(h3);
      const st3 = el("div", "steps"); st3.append(el("i", "on"), el("i", "on"), el("i", "on")); c.append(st3);
      c.append(el("p", "msg", "Enviamos um e-mail de confirmação. Confirme pelo link e depois entre com seu e-mail e senha."));
      const ok = el("button", "btn btn-primary", "Entendi"); ok.type = "button";
      ok.addEventListener("click", closeModal); c.append(ok);
    });
  });
}
function renderProfile(c) {
  const user = state.user;
  c.append(el("p", "muted", user.email || ""));
  const form = el("form", "form-stack");
  const name = field("Nome", "text", { maxlength: "80", value: user.user_metadata?.display_name || "" });
  const saveName = el("button", "btn", "Salvar nome"); saveName.type = "submit";
  form.append(name.wrap, saveName); c.append(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const sb = await getSupabase();
    await sb.auth.updateUser({ data: { display_name: name.input.value } });
    await syncProfile({ display_name: name.input.value });
    msgBox(c, "Nome atualizado.");
  });
  const actions = el("div", "form-stack");
  const exportBtn = el("button", "btn", "Exportar meus dados (JSON)"); exportBtn.type = "button";
  const wipeBtn = el("button", "btn btn-danger", "Apagar meus favoritos e histórico"); wipeBtn.type = "button";
  const outBtn = el("button", "btn", "Sair da conta"); outBtn.type = "button";
  actions.append(exportBtn, wipeBtn, outBtn); c.append(actions);
  exportBtn.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({
      nome: user.user_metadata?.display_name || "", email: user.email, favorites: state.favorites, history: state.history,
      theme: document.documentElement.dataset.theme
    }, null, 2)], { type: "application/json" });
    const a = el("a"); a.href = URL.createObjectURL(blob); a.download = "football-radar-meus-dados.json"; a.click();
    URL.revokeObjectURL(a.href);
  });
  wipeBtn.addEventListener("click", async () => {
    if (!confirm("Apagar favoritos e histórico desta conta e deste aparelho?")) return;
    state.favorites = []; state.history = [];
    save("fr_favorites", []); save("fr_history", []);
    const sb = await getSupabase();
    await sb.from("favorites").delete().eq("user_id", user.id);
    await sb.from("history").delete().eq("user_id", user.id);
    renderAll(); msgBox(c, "Dados apagados.");
  });
  outBtn.addEventListener("click", async () => {
    const sb = await getSupabase(); await sb.auth.signOut();
    state.user = null; state.favorites = []; state.history = [];
    save("fr_favorites", []); save("fr_history", []); renderAll(); $("#accountBtn").textContent = "Entrar"; closeModal();
  });
  c.append(el("p", "muted", "Para excluir a conta de login por completo, peça ao administrador do site (exclusão do usuário no Supabase)."));
}
$("#accountBtn").addEventListener("click", openAccount);

/* ---------- barra de datas ----------
   Janela de -7 a +14 dias em torno de hoje, todos visíveis.
   A contagem de cada dia considera só a data (sem busca/liga/status),
   para a barra servir de mapa dos dias com jogos.
   Data fora da janela escolhida no input funciona normalmente:
   nenhum item da barra fica selecionado. */
const DATE_BAR_BEFORE = 7, DATE_BAR_AFTER = 14;
function buildDateBar(centerToday = false) {
  const bar = $("#dateBar");
  const prevScroll = bar.scrollLeft;
  const counts = new Map();
  state.matches.forEach((m) => {
    const k = localDayKey(m.date);
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  });
  const today = todayKey();
  const frag = document.createDocumentFragment();
  for (let i = -DATE_BAR_BEFORE; i <= DATE_BAR_AFTER; i++) {
    const key = addDaysKey(today, i);
    const d = parseDayKey(key);
    const n = counts.get(key) || 0;
    const isToday = key === today;
    const b = el("button", "date-day" + (isToday ? " is-today" : ""));
    b.type = "button";
    b.dataset.day = key;
    const yearPart = d.getFullYear() !== parseDayKey(today).getFullYear() ? ` de ${d.getFullYear()}` : "";
    b.setAttribute("aria-label",
      `${isToday ? "hoje, " : ""}${WEEKDAY_FULL[d.getDay()]}, ${d.getDate()} de ${MONTH_FULL[d.getMonth()]}${yearPart}, ` +
      (n === 0 ? "sem jogos" : n === 1 ? "1 jogo" : `${n} jogos`));
    b.append(el("span", "date-dow", isToday ? "Hoje" : WEEKDAY_SHORT[d.getDay()]),
      el("span", "date-num", dayMonth(key)),
      el("span", "date-count" + (n ? "" : " is-empty"), n ? String(n) : "·"));
    b.addEventListener("click", () => selectDate(key));
    frag.append(b);
  }
  bar.replaceChildren(frag);
  syncDateUI();
  if (centerToday) centerInBar(today);
  else bar.scrollLeft = prevScroll;
}
function centerInBar(key) {
  const bar = $("#dateBar");
  const btn = bar.querySelector(`[data-day="${key}"]`);
  if (!btn) return;
  bar.scrollLeft = btn.offsetLeft - (bar.clientWidth - btn.offsetWidth) / 2;
}
/* Sincroniza barra, input de data e chips com state.selectedDate/view.
   Chip ativo é derivado: Hoje = data de hoje; Todos = sem data;
   Favoritos = view de favoritos (que ignora a data). */
function syncDateUI() {
  $("#dateFilter").value = state.selectedDate || "";
  document.querySelectorAll("#dateBar .date-day").forEach((b) => {
    const sel = state.view !== "favorites" && b.dataset.day === state.selectedDate;
    b.classList.toggle("is-selected", sel);
    b.setAttribute("aria-pressed", String(sel));
  });
  $("#dateBar").classList.toggle("is-ignored", state.view === "favorites");
  $("#dateBarNote").textContent = state.view === "favorites"
    ? "favoritos mostram todas as datas"
    : !state.selectedDate ? "todas as datas"
    : state.selectedDate === todayKey() ? "hoje selecionado"
    : `${dayMonth(state.selectedDate)}/${parseDayKey(state.selectedDate).getFullYear()} selecionado`;
  const active = state.view === "favorites" ? "favorites"
    : !state.selectedDate ? "all"
    : state.selectedDate === todayKey() ? "today" : null;
  // Só os chips de filtro (data-view): os chips da tabela ao vivo
  // (.ao-vivo-chip, sem data-view) têm estado próprio.
  document.querySelectorAll(".chip[data-view]").forEach((ch) => {
    ch.classList.toggle("is-active", ch.dataset.view === active);
    ch.setAttribute("aria-pressed", String(ch.dataset.view === active));
  });
}
function selectDate(key, { center = false } = {}) {
  state.view = "all";
  state.selectedDate = key;
  syncDateUI();
  if (center && key) centerInBar(key);
  renderMatches();
}
function clearFilters() {
  $("#searchInput").value = ""; $("#leagueFilter").value = "";
  $("#statusFilter").value = "";
  state.view = "all";
  state.selectedDate = todayKey();
  syncDateUI();
  centerInBar(state.selectedDate);
  renderAll();
}

/* ---------- filtros ---------- */
let searchTimer;
$("#searchInput").addEventListener("input", () => {
  renderMatches();
  renderSearchResults();
  clearTimeout(searchTimer);
  const q = $("#searchInput").value.trim();
  if (q.length >= 3) searchTimer = setTimeout(() => pushHistory("busca", q), 900);
});
$("#leagueFilter").addEventListener("change", renderMatches);
$("#dateFilter").addEventListener("change", (e) => {
  // Vazio = todas as datas; fora da janela da barra também funciona.
  selectDate(e.target.value || null, { center: true });
});
$("#statusFilter").addEventListener("change", renderMatches);
$("#clearFilters").addEventListener("click", clearFilters);
document.querySelectorAll(".chip[data-view]").forEach((ch) =>
  ch.addEventListener("click", () => {
    if (ch.dataset.view === "all") selectDate(null);
    else if (ch.dataset.view === "today") selectDate(todayKey(), { center: true });
    else { state.view = "favorites"; syncDateUI(); renderMatches(); }
  }));
$("#clearHistory").addEventListener("click", () => {
  state.history = []; save("fr_history", []); renderHistory();
  if (state.supabase && state.user) state.supabase.from("history").delete().eq("user_id", state.user.id);
});

/* ---------- atribuição das fontes no rodapé ---------- */
function renderAttribution() {
  const box = $("#sourceAttribution");
  if (!box) return;
  box.replaceChildren();
  const items = [];
  if (state.sourceLabel) items.push(state.sourceLabel);
  (Array.isArray(state.attributions) ? state.attributions : []).forEach((a) => {
    if (typeof a === "string" && a.trim()) items.push(a.trim());
    else if (a && typeof a === "object") {
      const label = a.label || a.name || a.text;
      if (label) items.push({ label: String(label), url: a.url || a.href || null });
    }
  });
  const seen = new Set();
  items.forEach((item) => {
    const label = typeof item === "string" ? item : item.label;
    if (seen.has(label)) return;
    seen.add(label);
    if (box.childNodes.length) box.append(document.createTextNode(" · "));
    if (typeof item === "object" && /^https:\/\//.test(item.url || "")) {
      const a = el("a", null, label);
      a.href = item.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      box.append(a);
    } else box.append(document.createTextNode(label));
  });
}

/* ---------- início ---------- */
(async function init() {
  buildDateBar(true); // hoje selecionado e centralizado desde o carregamento
  let data;
  try { data = await loadData(); }
  catch { $("#sourceBanner").textContent = "Não foi possível carregar os dados agora. Recarregue a página."; return; }
  state.source = data.source || "demo";
  state.sourceLabel = data.sourceLabel || "";
  state.attributions = data.attributions || data.attribution || [];
  state.leagues = data.leagues || [];
  state.matches = data.matches || [];
  state.standings = data.standings || {};
  state.updatedAt = data.updatedAt || data.generatedAt || null;
  state.sources = Array.isArray(data.sources) ? data.sources : [];
  state.stale = Boolean(data.stale) || state.sources.some((s) => s && s.stale);
  state.partial = Boolean(data.partial) || state.sources.some((s) => s && s.partial);
  state.formByTeam = null;
  renderDataAge();
  setInterval(renderDataAge, 60000);
  const select = $("#leagueFilter");
  // As 10 principais sempre no filtro (mesmo sem jogo/payload), depois
  // as demais ligas que a fonte trouxe.
  leagueCatalog().forEach((l) => {
    const o = el("option", null, l.name); o.value = l.id; select.append(o);
  });
  buildDateBar(true); // agora com a contagem de jogos de cada dia
  renderAll();
  renderAttribution();
  applyRoute(); // deep-link #liga/... ou #time/... abre direto na visão
  refreshUser();
  if ("serviceWorker" in navigator) {
    // updateViaCache "none": o navegador sempre busca o sw.js novo.
    // Se um SW novo assume o controle de uma página já aberta (versão
    // antiga no aparelho), recarrega uma vez para pegar HTML/assets
    // novos — nunca durante retorno de login.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloading || location.hash.includes("=")) return;
      reloading = true;
      location.reload();
    });
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .then((reg) => reg.update())
      .catch(() => {});
  }
})();
