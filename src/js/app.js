// Football Radar — estatísticas descritivas de futebol (somente histórico).
const $ = (s) => document.querySelector(s);
const cfg = window.FOOTBALL_RADAR_CONFIG || {};
const authConfigured = Boolean(cfg.supabaseAnonKey && /^https:\/\/[^\s]+\.supabase\.co$/.test(cfg.supabaseUrl || ""));

const state = {
  source: "demo", sourceLabel: "", leagues: [], matches: [], standings: {},
  view: "all", selectedDate: null, user: null, supabase: null,
  favorites: load("fr_favorites", []),       // [{type:'team'|'league', id, name}]
  history: load("fr_history", [])            // [{kind:'busca'|'jogo', label, at}]
};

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

async function loadStandings(leagueId) {
  if (!leagueId || state.standings[leagueId]) return;
  if (state.source === "demo") return;
  try {
    const r = await fetch(`/.netlify/functions/football?resource=standings&league=${encodeURIComponent(leagueId)}`);
    if (r.ok) {
      const data = await r.json();
      if (Array.isArray(data.standings)) state.standings[leagueId] = data.standings;
    }
  } catch { /* tabela fica vazia com aviso */ }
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
function favButton(type, id, name, delegated = false) {
  const b = el("button", "fav-btn" + (isFav(type, id) ? " is-fav" : ""));
  b.type = "button";
  b.setAttribute("aria-pressed", String(isFav(type, id)));
  b.setAttribute("aria-label", (isFav(type, id) ? "Remover dos favoritos: " : "Favoritar: ") + name);
  b.append(starSvg());
  b.dataset.favType = type; b.dataset.favId = String(id); b.dataset.favName = name;
  if (!delegated) { // no #matchGrid o clique é tratado por delegação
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
// variant: "" (card, 44px), "crest-lg" (modal, 52px), "crest-sm" (tabela, 28px)
function crest(team, variant = "") {
  const c = el("span", "crest" + (variant ? " " + variant : ""));
  c.setAttribute("aria-hidden", "true"); // nome do time está em texto ao lado
  const fallback = () => c.replaceChildren(el("span", "crest-fallback", teamInitials(team)));
  if (team.crest && /^https:\/\//.test(team.crest)) {
    const img = el("img");
    img.src = team.crest; img.alt = ""; img.loading = "lazy"; img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    const px = variant === "crest-lg" ? 52 : variant === "crest-sm" ? 28 : 44;
    img.width = px; img.height = px;
    img.addEventListener("error", fallback);
    c.append(img);
  } else fallback();
  return c;
}
function formEl(form, teamName) {
  const wrap = el("span", "form");
  const labels = { V: "vitória", E: "empate", D: "derrota" };
  const seq = (form || []).slice(-5);
  wrap.setAttribute("role", "img");
  wrap.setAttribute("aria-label",
    `Forma recente${teamName ? " de " + teamName : ""}: ` + (seq.map((r) => labels[r] || r).join(", ") || "sem jogos registrados"));
  seq.forEach((r) => { const b = el("span", "f-" + r, r); b.setAttribute("aria-hidden", "true"); wrap.append(b); });
  return wrap;
}

/* ---------- render: jogos ----------
   Busca/liga/status sempre combinam. A data selecionada filtra por dia
   LOCAL, exceto na view de favoritos, que ignora a data para não esconder
   time favoritado (a barra fica atenuada e a contagem avisa). */
function matchFilters(m, { ignoreDate = false, ignoreFavorites = false } = {}) {
  const q = $("#searchInput").value.trim().toLowerCase();
  const league = $("#leagueFilter").value;
  const status = $("#statusFilter").value;
  if (league && m.leagueId !== league) return false;
  if (status && m.status !== status) return false;
  if (!ignoreDate && state.view !== "favorites" && state.selectedDate &&
      localDayKey(m.date) !== state.selectedDate) return false;
  if (!ignoreFavorites && state.view === "favorites" &&
      !isFav("team", m.home.id) && !isFav("team", m.away.id) && !isFav("league", m.leagueId)) return false;
  if (q && !`${m.home.name} ${m.away.name} ${m.league}`.toLowerCase().includes(q)) return false;
  return true;
}
function filteredMatches() {
  return state.matches.filter((m) => matchFilters(m))
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

const fmtTime = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

const hasScore = (m) => m.score && m.score.home != null && m.score.away != null;
function teamRow(m, side) {
  const team = m[side];
  const row = el("div", "team-row");
  const goals = hasScore(m) ? m.score[side] : null;
  const other = hasScore(m) ? m.score[side === "home" ? "away" : "home"] : null;
  if (hasScore(m) && goals > other) row.classList.add("is-winner");
  if (hasScore(m) && goals < other) row.classList.add("is-loser");
  const name = el("span", "team-name", team.name);
  name.title = team.name;
  row.append(crest(team), name);
  if (hasScore(m)) row.append(el("span", "team-score", String(goals)));
  row.append(favButton("team", team.id, team.name, true));
  return row;
}

function infoRow(team, stats) {
  if (!stats) return null;
  const row = el("div", "info-row");
  row.append(el("span", "info-team", team.short || team.tla || team.name));
  if (stats.form && stats.form.length) row.append(formEl(stats.form, team.name));
  row.append(el("span", "info-avg",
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
    `${statusLabel[m.status] || m.status} · ${dayMonth(localDayKey(m.date))} ${fmtTime(m.date)}`));
  top.append(status);
  if (m.venue) top.append(el("span", "card-venue", m.venue));
  card.append(top, teamRow(m, "home"), teamRow(m, "away"));
  const infos = [infoRow(m.home, m.homeStats), infoRow(m.away, m.awayStats)].filter(Boolean);
  if (infos.length) {
    const box = el("div", "card-infos");
    infos.forEach((r) => box.append(r));
    card.append(box);
  }
  return card;
}

/* Agrupamento por liga: ordem estável da lista de ligas da fonte
   (state.leagues); liga fora da lista vai para o fim, em ordem alfabética.
   Jogos dentro do grupo por horário (filteredMatches já ordena). */
function groupByLeague(list) {
  const order = new Map(state.leagues.map((l, i) => [String(l.id), i]));
  const groups = new Map();
  list.forEach((m) => {
    const key = String(m.leagueId);
    if (!groups.has(key)) groups.set(key, { id: m.leagueId, name: m.league, matches: [] });
    groups.get(key).matches.push(m);
  });
  return [...groups.values()].sort((a, b) => {
    const oa = order.has(String(a.id)) ? order.get(String(a.id)) : Infinity;
    const ob = order.has(String(b.id)) ? order.get(String(b.id)) : Infinity;
    return oa !== ob ? oa - ob : a.name.localeCompare(b.name, "pt-BR");
  });
}

function renderMatches() {
  const list = filteredMatches();
  const grid = $("#matchGrid");
  const frag = document.createDocumentFragment();
  groupByLeague(list).forEach((g) => {
    const section = el("section", "league-group");
    const head = el("div", "league-head");
    head.append(el("h3", "league-name", g.name),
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
  if (state.view === "favorites") {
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

/* Delegação: um listener para todos os cards/estrelas da lista. */
$("#matchGrid").addEventListener("click", (e) => {
  const fav = e.target.closest(".fav-btn");
  if (fav) {
    const { favType, favId, favName } = fav.dataset;
    toggleFav(favType, favId, favName); // recria os cards
    if (e.detail === 0) { // teclado: devolve o foco à estrela equivalente
      const again = [...document.querySelectorAll("#matchGrid .fav-btn")]
        .find((b) => b.dataset.favType === favType && b.dataset.favId === favId);
      (again || $("#emptyState:not([hidden]) .btn") || $("#jogosTitle")).focus({ preventScroll: true });
    }
    return;
  }
  const card = e.target.closest(".card");
  if (!card) return;
  const m = state.matches.find((x) => String(x.id) === card.dataset.matchId);
  if (m) openMatch(m);
});
$("#matchGrid").addEventListener("keydown", (e) => {
  if ((e.key !== "Enter" && e.key !== " ") || !e.target.classList?.contains("card")) return;
  e.preventDefault();
  const m = state.matches.find((x) => String(x.id) === e.target.dataset.matchId);
  if (m) openMatch(m);
});

/* ---------- render: tabela, favoritos, histórico ---------- */
async function renderStandings() {
  const leagueId = $("#leagueFilter").value || state.leagues[0]?.id;
  await loadStandings(leagueId);
  // Troca rápida de liga: a resposta antiga não sobrescreve a nova.
  if (leagueId !== ($("#leagueFilter").value || state.leagues[0]?.id)) return;
  const rows = state.standings[leagueId] || [];
  const league = state.leagues.find((l) => l.id === leagueId);
  $("#tableLeague").textContent = league ? league.name : "";
  const tbody = $("#standingsTable tbody"); tbody.replaceChildren();
  rows.forEach((r) => {
    const tr = el("tr");
    tr.append(el("td", null, r.position));
    const tc = el("td", "team-cell");
    const inner = el("div", "team-cell-inner");
    const tname = el("span", "team-cell-name", r.team.name); tname.title = r.team.name;
    inner.append(crest(r.team, "crest-sm"), tname);
    tc.append(inner);
    tr.append(tc, el("td", null, r.points), el("td", null, r.played), el("td", null, r.wins),
      el("td", null, r.draws), el("td", null, r.losses), el("td", null, r.goalsFor),
      el("td", null, r.goalsAgainst), el("td", null, r.goalDifference));
    const fc = el("td"); fc.append(formEl(r.form, r.team.name)); tr.append(fc);
    const fav = el("td"); fav.append(favButton("team", r.team.id, r.team.name)); tr.append(fav);
    tbody.append(tr);
  });
  $("#tableEmpty").hidden = rows.length > 0;
}
function renderFavorites() {
  const box = $("#favList"); box.replaceChildren();
  if (!state.favorites.length) { box.append(el("p", "muted", "Nenhum item favoritado ainda. Toque na estrela de um time ou liga.")); return; }
  state.favorites.forEach((f) => {
    const item = el("div", "list-item");
    item.append(el("span", null, `${f.type === "league" ? "Liga" : "Time"} · ${f.name}`), favButton(f.type, f.id, f.name));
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
function renderAll() { renderMatches(); renderStandings(); renderFavorites(); renderHistory(); }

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
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  else if (lastFocus?.dataset?.matchId) { // card recriado (estrela no modal)
    const card = document.querySelector(`#matchGrid .card[data-match-id="${CSS.escape(lastFocus.dataset.matchId)}"]`);
    (card || $("#jogosTitle")).focus({ preventScroll: true });
  }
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
  pushHistory("jogo", `${m.home.name} × ${m.away.name}`);
  openModal((c) => {
    c.append(el("p", "muted", `${m.league} · ${fmtDate(m.date)} · ${statusLabel[m.status] || m.status}${m.venue ? " · " + m.venue : ""}`));
    const h = el("h2", "modal-teams"); h.id = "modalTitle";
    const side = (team) => {
      const d = el("span", "modal-team");
      d.append(crest(team, "crest-lg"), el("span", "modal-team-name", team.name));
      return d;
    };
    h.append(side(m.home), el("span", "vs", "×"), side(m.away));
    c.append(h);
    if (hasScore(m)) c.append(el("p", null, `Placar: ${m.score.home} × ${m.score.away}`));
    const favs = el("div", "card-stats");
    favs.append(favButton("team", m.home.id, m.home.name), el("span", null, m.home.name),
      favButton("team", m.away.id, m.away.name), el("span", null, m.away.name),
      favButton("league", m.leagueId, m.league), el("span", null, m.league));
    c.append(favs);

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
      [[`${m.home.name} — forma`, null, m.homeStats.form], [`${m.away.name} — forma`, null, m.awayStats.form],
       [`${m.home.name} — V/E/D`, `${m.homeStats.wins}/${m.homeStats.draws}/${m.homeStats.losses}`],
       [`${m.away.name} — V/E/D`, `${m.awayStats.wins}/${m.awayStats.draws}/${m.awayStats.losses}`]
      ].forEach(([label, value, form]) => {
        const d = el("div"); d.append(el("span", null, label));
        if (form) d.append(formEl(form)); else d.append(el("strong", null, value));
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
      if (m.extraStats.xg) cmp.append(compareRow("xG por jogo", m.extraStats.xg.home, m.extraStats.xg.away));
      c.append(cmp);
    }

    if (m.summary) { c.append(el("h3", null, "Resumo estatístico")); c.append(el("p", null, m.summary)); }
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
      const d = el("div"); d.append(el("span", null, k), el("strong", null, v)); kv.append(d);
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
  document.querySelectorAll(".chip").forEach((ch) => {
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
  clearTimeout(searchTimer);
  const q = $("#searchInput").value.trim();
  if (q.length >= 3) searchTimer = setTimeout(() => pushHistory("busca", q), 900);
});
$("#leagueFilter").addEventListener("change", () => { renderMatches(); renderStandings(); });
$("#dateFilter").addEventListener("change", (e) => {
  // Vazio = todas as datas; fora da janela da barra também funciona.
  selectDate(e.target.value || null, { center: true });
});
$("#statusFilter").addEventListener("change", renderMatches);
$("#clearFilters").addEventListener("click", clearFilters);
document.querySelectorAll(".chip").forEach((ch) =>
  ch.addEventListener("click", () => {
    if (ch.dataset.view === "all") selectDate(null);
    else if (ch.dataset.view === "today") selectDate(todayKey(), { center: true });
    else { state.view = "favorites"; syncDateUI(); renderMatches(); }
  }));
$("#clearHistory").addEventListener("click", () => {
  state.history = []; save("fr_history", []); renderHistory();
  if (state.supabase && state.user) state.supabase.from("history").delete().eq("user_id", state.user.id);
});

/* ---------- início ---------- */
(async function init() {
  buildDateBar(true); // hoje selecionado e centralizado desde o carregamento
  let data;
  try { data = await loadData(); }
  catch { $("#sourceBanner").textContent = "Não foi possível carregar os dados agora. Recarregue a página."; return; }
  state.source = data.source || "demo";
  state.sourceLabel = data.sourceLabel || "";
  state.leagues = data.leagues || [];
  state.matches = data.matches || [];
  state.standings = data.standings || {};
  const banner = $("#sourceBanner");
  banner.textContent = state.sourceLabel || "Dados carregados.";
  banner.classList.toggle("ok", state.source !== "demo");
  const select = $("#leagueFilter");
  state.leagues.forEach((l) => {
    const o = el("option", null, l.name); o.value = l.id; select.append(o);
  });
  buildDateBar(true); // agora com a contagem de jogos de cada dia
  renderAll();
  refreshUser();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
