// Football Radar — estatísticas descritivas de futebol (somente histórico).
const $ = (s) => document.querySelector(s);
const cfg = window.FOOTBALL_RADAR_CONFIG || {};
const authConfigured = Boolean(cfg.supabaseAnonKey && /^https:\/\/[^\s]+\.supabase\.co$/.test(cfg.supabaseUrl || ""));

const state = {
  source: "demo", sourceLabel: "", leagues: [], matches: [], standings: {},
  view: "all", user: null, supabase: null,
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
function toggleFav(type, id, name) {
  if (isFav(type, id)) state.favorites = state.favorites.filter((f) => !(f.type === type && String(f.id) === String(id)));
  else state.favorites.push({ type, id: String(id), name });
  save("fr_favorites", state.favorites);
  renderAll(); syncFavorites();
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
function favButton(type, id, name) {
  const b = el("button", "fav-btn" + (isFav(type, id) ? " is-fav" : ""));
  b.type = "button";
  b.setAttribute("aria-label", (isFav(type, id) ? "Remover dos favoritos: " : "Favoritar: ") + name);
  b.append(starSvg());
  b.addEventListener("click", (e) => { e.stopPropagation(); toggleFav(type, id, name); });
  return b;
}
function crest(team) {
  const c = el("span", "crest");
  if (team.crest && /^https:\/\//.test(team.crest)) {
    const img = el("img"); img.src = team.crest; img.alt = ""; img.loading = "lazy";
    img.addEventListener("error", () => { c.textContent = team.short || "?"; });
    c.append(img);
  } else c.textContent = team.short || (team.name || "?").slice(0, 3).toUpperCase();
  return c;
}
function formEl(form) {
  const wrap = el("span", "form");
  (form || []).slice(-5).forEach((r) => wrap.append(el("span", "f-" + r, r)));
  return wrap;
}

/* ---------- render: jogos ---------- */
function filteredMatches() {
  const q = $("#searchInput").value.trim().toLowerCase();
  const league = $("#leagueFilter").value;
  const date = $("#dateFilter").value;
  const status = $("#statusFilter").value;
  const today = new Date().toDateString();
  return state.matches.filter((m) => {
    if (league && m.leagueId !== league) return false;
    if (status && m.status !== status) return false;
    if (date && m.date.slice(0, 10) !== date) return false;
    if (state.view === "today" && new Date(m.date).toDateString() !== today) return false;
    if (state.view === "favorites" &&
        !isFav("team", m.home.id) && !isFav("team", m.away.id) && !isFav("league", m.leagueId)) return false;
    if (q && !`${m.home.name} ${m.away.name} ${m.league}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => new Date(a.date) - new Date(b.date));
}

function matchCard(m) {
  const card = el("article", "card");
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `Ver histórico de ${m.home.name} contra ${m.away.name}`);
  card.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target === card) { e.preventDefault(); openMatch(m); }
  });
  const top = el("div", "card-top");
  top.append(el("span", null, m.league), el("span", "status status-" + m.status,
    `${statusLabel[m.status] || m.status} · ${fmtDate(m.date)}`));
  const teams = el("div", "teams");
  const home = el("div", "team"); home.append(crest(m.home), el("span", "team-name", m.home.name));
  const away = el("div", "team away"); away.append(el("span", "team-name", m.away.name), crest(m.away));
  const middle = m.score ? el("span", "score", `${m.score.home} × ${m.score.away}`) : el("span", "vs", "×");
  teams.append(home, middle, away);
  const stats = el("div", "card-stats");
  if (m.homeStats && m.awayStats) {
    const s1 = el("span"); s1.append("Gols/jogo: ", Object.assign(el("strong"), { textContent: `${fmtNum(m.homeStats.gfPer)} × ${fmtNum(m.awayStats.gfPer)}` }));
    const s2 = el("span"); s2.append("Sofridos/jogo: ", Object.assign(el("strong"), { textContent: `${fmtNum(m.homeStats.gaPer)} × ${fmtNum(m.awayStats.gaPer)}` }));
    stats.append(s1, s2);
  }
  const favs = el("div", "card-stats");
  favs.append(favButton("team", m.home.id, m.home.name), favButton("team", m.away.id, m.away.name),
    el("span", "muted", "Toque para ver o histórico"));
  card.append(top, teams, stats, favs);
  card.addEventListener("click", () => openMatch(m));
  return card;
}

function renderMatches() {
  const list = filteredMatches();
  const grid = $("#matchGrid"); grid.replaceChildren(...list.map(matchCard));
  $("#emptyState").hidden = list.length > 0;
  $("#matchCount").textContent = `${list.length} jogo(s)`;
}

/* ---------- render: tabela, favoritos, histórico ---------- */
async function renderStandings() {
  const leagueId = $("#leagueFilter").value || state.leagues[0]?.id;
  await loadStandings(leagueId);
  const rows = state.standings[leagueId] || [];
  const league = state.leagues.find((l) => l.id === leagueId);
  $("#tableLeague").textContent = league ? league.name : "";
  const tbody = $("#standingsTable tbody"); tbody.replaceChildren();
  rows.forEach((r) => {
    const tr = el("tr");
    tr.append(el("td", null, r.position));
    const tc = el("td", "team-cell"); tc.append(r.team.name);
    tr.append(tc, el("td", null, r.points), el("td", null, r.played), el("td", null, r.wins),
      el("td", null, r.draws), el("td", null, r.losses), el("td", null, r.goalsFor),
      el("td", null, r.goalsAgainst), el("td", null, r.goalDifference));
    const fc = el("td"); fc.append(formEl(r.form)); tr.append(fc);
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
    const h = el("h2", null, `${m.home.name} × ${m.away.name}`); h.id = "modalTitle"; c.append(h);
    if (m.score) c.append(el("p", null, `Placar: ${m.score.home} × ${m.score.away}`));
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
  google.addEventListener("click", async () => {
    const sb = await getSupabase();
    await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin } });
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

/* ---------- filtros ---------- */
let searchTimer;
$("#searchInput").addEventListener("input", () => {
  renderMatches();
  clearTimeout(searchTimer);
  const q = $("#searchInput").value.trim();
  if (q.length >= 3) searchTimer = setTimeout(() => pushHistory("busca", q), 900);
});
$("#leagueFilter").addEventListener("change", () => { renderMatches(); renderStandings(); });
$("#dateFilter").addEventListener("change", renderMatches);
$("#statusFilter").addEventListener("change", renderMatches);
$("#clearFilters").addEventListener("click", () => {
  $("#searchInput").value = ""; $("#leagueFilter").value = "";
  $("#dateFilter").value = ""; $("#statusFilter").value = "";
  setView("all"); renderAll();
});
function setView(view) {
  state.view = view;
  document.querySelectorAll(".chip").forEach((ch) => ch.classList.toggle("is-active", ch.dataset.view === view));
}
document.querySelectorAll(".chip").forEach((ch) =>
  ch.addEventListener("click", () => { setView(ch.dataset.view); renderMatches(); }));
$("#clearHistory").addEventListener("click", () => {
  state.history = []; save("fr_history", []); renderHistory();
  if (state.supabase && state.user) state.supabase.from("history").delete().eq("user_id", state.user.id);
});

/* ---------- início ---------- */
(async function init() {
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
  renderAll();
  refreshUser();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
