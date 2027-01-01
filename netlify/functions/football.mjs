// Proxy/cache das APIs de futebol. Chaves só em variáveis de ambiente do
// Netlify — nunca no front. Somente estatísticas descritivas (histórico).
//
// Fontes (detalhes, limites e termos em docs/APIS.md):
//  1. football-data.org — primária, chave em FOOTBALL_DATA_API_KEY.
//     Plano gratuito: 10 req/min, placares atrasados, 12 competições
//     (incl. Brasileirão Série A, Euro e Copa do Mundo) + Libertadores
//     quando a conta libera. Atribuição obrigatória exibida no site.
//  2. OpenLigaDB — sem chave, licença ODbL. 2./3. Bundesliga, DFB-Pokal,
//     Europa League e Conference League. Sempre ligada.
//  3. Football Charts — só com FOOTBALLCHARTS_API_KEY (chave gratuita de
//     uso pessoal, 200 req/dia). Brasileirão Série B, MLS e divisões
//     menores da Europa. Campos de modelo da fonte nunca são repassados.
//  4. TheSportsDB — só com THESPORTSDB_API_KEY (chave premium; a chave
//     gratuita é só para desenvolvimento/teste e tem tetos de 1-15
//     linhas por chamada). Série B, Copa do Brasil, Libertadores,
//     Sudamericana, Argentina e MLS.
//
// Contrato do payload (o front depende; campos novos são opcionais):
// {source, sourceLabel, attributions:[{source,label,url}], sources:[...],
//  generatedAt, updatedAt, leagues:[{id,name}],
//  matches:[{id,league,leagueId,date,status,venue,source,
//            home:{id,name,short,crest,crestProxy},away:{...},
//            score,homeStats,awayStats,h2h,summary,extraStats}],
//  standings:{}}
// crest continua sendo a URL https original; crestProxy é o caminho
// same-origin (/.netlify/functions/crest?...) que o front deve preferir.
// homeStats/awayStats podem ser null quando a fonte não tem histórico na
// janela — o front já trata null escondendo forma e médias.

const DAY = 864e5;
const WINDOW_FROM = -45, WINDOW_TO = 14;
const TTL_MS = 15 * 60 * 1000;
const FC_TTL_MS = 12 * 3600 * 1000; // fonte atualiza 1x/dia; 12h protege a cota de 200/dia
const FC_PARTIAL_RETRY_MS = 2 * 3600 * 1000; // falha transitória: nova tentativa só em 2h

const FD_FREE = ["BSA", "PL", "PD", "BL1", "SA", "FL1", "DED", "PPL", "ELC", "CL", "EC", "WC"];
const FD_COMPETITIONS = (process.env.FOOTBALL_COMPETITIONS ||
  "BSA,CLI,PL,PD,BL1,SA,FL1,DED,PPL,ELC,CL,EC,WC").split(",").map((s) => s.trim()).filter(Boolean);

const cache = new Map(); // chave -> {at, body}
const inflight = new Map();
let lastGood = null;
const lastGoodBySource = new Map(); // fonte -> último resultado bom dela

function json(status, body, cacheable = false) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cacheable ? "public, s-maxage=900, stale-while-revalidate=3600" : "no-store"
    }
  });
}

async function cached(key, producer, ttl = TTL_MS, onStaleError = null) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.body;
  if (inflight.has(key)) return inflight.get(key);
  const promise = producer()
    .then((body) => { cache.set(key, { at: Date.now(), body }); return body; })
    .catch((err) => {
      // Nunca some o que já funcionou: com cópia anterior (mesmo vencida),
      // serve a cópia em vez de propagar o erro. Quem chamou pode reagendar
      // a próxima tentativa (cache negativo) para a falha total não virar
      // repetição a cada expiração do cache de cima.
      if (hit) {
        onStaleError?.(err, hit);
        // Cópia vencida servida por falha é declarada stale: a idade na
        // tela nunca finge que a consulta acabou de acontecer.
        return hit.body && typeof hit.body === "object" ? { ...hit.body, stale: true } : hit.body;
      }
      throw err;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

async function fetchJson(url, headers = {}, timeout = 9000) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) {
    const err = new Error(`HTTP ${r.status}`);
    err.status = r.status;
    const ra = Number(r.headers.get("retry-after"));
    if (Number.isFinite(ra) && ra > 0) err.retryAfterMs = ra * 1000;
    throw err;
  }
  return r.json();
}
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

const isoDay = (d) => d.toISOString().slice(0, 10);
const inWindow = (iso) => {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && t >= Date.now() + WINDOW_FROM * DAY && t <= Date.now() + (WINDOW_TO + 1) * DAY;
};
const httpsOnly = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);

// URL original -> caminho do proxy de escudos (allowlist fechada, ver
// crest.mjs). Sem encaixe, crestProxy é null e o front usa a URL direta.
function crestProxy(url) {
  if (!url) return null;
  let m = url.match(/^https:\/\/crests\.football-data\.org\/(\d{1,7})\.(?:png|svg)$/);
  if (m) return `/.netlify/functions/crest?id=${m[1]}`;
  m = url.match(/^https:\/\/(?:r2|www)\.thesportsdb\.com\/images\/media\/team\/badge\/([a-z0-9]{6,40}\.(?:png|jpe?g))$/i);
  if (m) return `/.netlify/functions/crest?src=sdb&file=${m[1]}`;
  m = url.match(/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/(wikipedia\/(?:commons|[a-z]{2,3})\/(?:thumb\/)?[a-z0-9]\/[a-z0-9]{2}\/[\p{L}\p{N}_.\-()%–]+\.(?:svg|png|jpg)(?:\/[0-9]{2,4}px-[\p{L}\p{N}_.\-()%–]+\.(?:svg|png|jpg))?)(?:\?.*)?$/u);
  if (m) return `/.netlify/functions/crest?src=wiki&file=${encodeURIComponent(m[1])}`;
  m = url.match(/^https:\/\/i\.imgur\.com\/([A-Za-z0-9]{5,12}\.(?:png|jpe?g|gif))$/);
  if (m) return `/.netlify/functions/crest?src=imgur&file=${m[1]}`;
  return null;
}
const team = (id, name, short, crest) => {
  const c = httpsOnly(crest);
  return { id: String(id), name: name || "?", short: short || "", crest: c, crestProxy: crestProxy(c) };
};

/* ---------------- estatísticas descritivas (calculadas) ---------------- */

function teamStats(playedByTeam, teamId) {
  const played = (playedByTeam.get(String(teamId)) || []).slice(0, 10);
  if (!played.length) return null;
  let gf = 0, ga = 0, wins = 0, draws = 0, losses = 0;
  const form = [];
  for (const m of [...played].reverse()) {
    const isHome = String(m.home.id) === String(teamId);
    const f = isHome ? m.score.home : m.score.away;
    const a = isHome ? m.score.away : m.score.home;
    gf += f; ga += a;
    const r = f > a ? "V" : f === a ? "E" : "D";
    form.push(r);
    if (r === "V") wins++; else if (r === "E") draws++; else losses++;
  }
  const n = played.length;
  return { played: n, wins, draws, losses, gfPer: gf / n, gaPer: ga / n, form: form.slice(-5) };
}

const num = (n) => Number(n).toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
function summary(m) {
  if (!m.homeStats || !m.awayStats) return null;
  return `Nos últimos ${m.homeStats.played} jogos registrados, ${m.home.name} marcou em média ` +
    `${num(m.homeStats.gfPer)} gol(s) por jogo e sofreu ${num(m.homeStats.gaPer)}; ` +
    `${m.away.name} marcou ${num(m.awayStats.gfPer)} e sofreu ${num(m.awayStats.gaPer)} ` +
    `por jogo nos últimos ${m.awayStats.played}. Resumo apenas descritivo do histórico.`;
}

function enrich(matches) {
  const playedByTeam = new Map();
  const finished = matches
    .filter((m) => m.status === "finished" && m.score)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  for (const m of finished) {
    for (const id of [m.home.id, m.away.id]) {
      if (!playedByTeam.has(id)) playedByTeam.set(id, []);
      playedByTeam.get(id).push(m);
    }
  }
  for (const m of matches) {
    m.homeStats = teamStats(playedByTeam, m.home.id);
    m.awayStats = teamStats(playedByTeam, m.away.id);
    m.h2h = finished
      .filter((g) => g.id !== m.id &&
        ((g.home.id === m.home.id && g.away.id === m.away.id) ||
         (g.home.id === m.away.id && g.away.id === m.home.id)))
      .slice(0, 5)
      .map((g) => ({ date: g.date, home: g.home.name, away: g.away.name, score: g.score }));
    m.summary = summary(m);
    if (m.extraStats === undefined) m.extraStats = null;
  }
  return matches;
}

/* ---------------- deduplicação entre fontes ---------------- */

const normName = (name) => (name || "")
  .normalize("NFD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/&/g, " e ").replace(/[^a-z0-9 ]/g, " ")
  .split(/\s+/)
  .filter((w) => w && !["fc", "cf", "sc", "ec", "ac", "afc", "clube", "club", "de", "do", "da",
    "the", "fk", "sk", "if", "1", "ca", "cd", "ud", "sd", "rc", "real"].includes(w))
  .join(" ");

// Mesmos times (nome normalizado) com início a até 6h de distância contam
// como o mesmo jogo; fica o da fonte de maior prioridade (ordem do array).
function dedup(matches) {
  const kept = [];
  const index = new Map(); // "home|away" -> [timestamps]
  for (const m of matches) {
    const fem = /feminin|women|frauen/i.test(m.league || "") ? "|f" : "";
    const key = `${normName(m.home.name)}|${normName(m.away.name)}${fem}`;
    const t = new Date(m.date).getTime();
    const times = index.get(key) || [];
    const dupAt = times.findIndex((x) => Math.abs(x - t) <= 6 * 3600 * 1000);
    if (dupAt >= 0) {
      // Mesmo jogo em outra fonte com horário confirmado confirma o mantido.
      const keptMatch = kept.find((k) =>
        `${normName(k.home.name)}|${normName(k.away.name)}${/feminin|women|frauen/i.test(k.league || "") ? "|f" : ""}` === key &&
        Math.abs(new Date(k.date).getTime() - t) <= 6 * 3600 * 1000);
      if (keptMatch && m.kickoffConfirmed && !keptMatch.kickoffConfirmed) {
        // Horário confirmado da outra fonte substitui o placeholder do
        // mantido; confirmar sem adotar a data criaria alarme errado.
        keptMatch.date = m.date;
        keptMatch.kickoffConfirmed = true;
      }
      continue;
    }
    times.push(t);
    index.set(key, times);
    kept.push(m);
  }
  return kept;
}

/* ---------------- fonte 1: football-data.org ---------------- */

// Plano gratuito: 10 req/min. Todas as chamadas à football-data.org
// (jogos e tabelas) passam por uma fila única espaçada, para um cache
// frio nunca disparar rajada que estoure o limite e derrube a fonte.
let fdQueue = Promise.resolve();
let fdLastCall = 0;
const FD_MIN_GAP_MS = 700;
function fdFetch(path, timeout = 8000) {
  const run = async () => {
    const wait = fdLastCall + FD_MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    fdLastCall = Date.now();
    return fetchJson(`https://api.football-data.org/v4${path}`,
      { "X-Auth-Token": process.env.FOOTBALL_DATA_API_KEY }, timeout);
  };
  const p = fdQueue.then(run, run);
  fdQueue = p.catch(() => {});
  return p;
}

const fdStatus = (s) =>
  ["IN_PLAY", "PAUSED"].includes(s) ? "live" :
  s === "FINISHED" ? "finished" :
  ["POSTPONED", "CANCELLED", "SUSPENDED"].includes(s) ? "postponed" : "scheduled";

async function fdMatches(competitions) {
  // A API limita cada consulta a um período de no máximo 10 dias, então a
  // janela vai em blocos sequenciais (~6 requisições por atualização,
  // dentro do limite gratuito de 10/min com o cache de 15 min).
  const raw = [];
  const seen = new Set();
  let firstError = null;
  let failedBlocks = 0;
  let partial = false;
  const deadline = Date.now() + 7000; // não estourar o timeout da função
  // Ordem de prioridade: bloco que contém HOJE primeiro, depois futuros
  // próximos, depois passados do mais recente ao mais antigo. Se o
  // deadline/429 cortar a busca, o parcial perde histórico antigo —
  // nunca os jogos de hoje/amanhã (incidente de 20/12: ordem antiga
  // crescente + corte no deadline deixou hoje sem as ligas grandes).
  const starts = [];
  for (let s = WINDOW_FROM; s <= WINDOW_TO; s += 10) starts.push(s);
  const rank = (s) => (s <= 0 && s + 9 >= 0) ? 0 : s > 0 ? s : 100 - s;
  starts.sort((a, b) => rank(a) - rank(b));
  for (const start of starts) {
    if (Date.now() > deadline) { partial = true; break; }
    const from = new Date(Date.now() + start * DAY);
    const to = new Date(Date.now() + Math.min(start + 9, WINDOW_TO) * DAY);
    const path = `/matches?competitions=${competitions.join(",")}` +
      `&dateFrom=${isoDay(from)}&dateTo=${isoDay(to)}`;
    let data;
    try {
      data = await fdFetch(path, Math.max(1000, deadline - Date.now()));
    } catch (err) {
      // 429/timeout/5xx: espera (Retry-After quando houver, teto curto
      // para não estourar o tempo da função) e tenta SÓ este bloco uma
      // vez — nunca refaz a janela inteira, que dobraria as requisições
      // e aprofundaria o 429. Erro de código fora do plano (400/403)
      // sobe na hora para o fallback de competições decidir.
      if (err.status === 400 || err.status === 403) throw err;
      if (Date.now() > deadline) { partial = true; firstError = firstError || err; break; }
      await sleep(Math.min(err.retryAfterMs || 2000, 4000, Math.max(0, deadline - Date.now())));
      try { data = await fdFetch(path, Math.max(1000, deadline - Date.now())); }
      catch (err2) {
        if (err2.status === 400 || err2.status === 403) throw err2;
        firstError = firstError || err2;
        // Dois blocos seguidos falhando = limite/fonte fora: para de
        // insistir (protege a cota) e entrega o parcial/stale.
        partial = true;
        if (++failedBlocks >= 2) break;
        continue; // bloco perdido não derruba os demais
      }
    }
    failedBlocks = 0; // contador é de blocos SEGUIDOS
    for (const m of data.matches || []) {
      if (!seen.has(m.id)) { seen.add(m.id); raw.push(m); }
    }
  }
  if (!raw.length && firstError) throw firstError;
  return { raw, partial };
}

async function footballDataSource() {
  if (!process.env.FOOTBALL_DATA_API_KEY) return null;
  let raw, partial;
  try {
    ({ raw, partial } = await fdMatches(FD_COMPETITIONS));
  } catch (err) {
    // Só código fora do plano (400/403, ex.: CLI sem liberação) justifica
    // repetir a consulta com as 12 gratuitas. 429/timeout NÃO repete a
    // janela: isso dobraria as requisições dentro do mesmo minuto.
    const planError = err.status === 400 || err.status === 403;
    if (!planError || FD_COMPETITIONS.every((c) => FD_FREE.includes(c))) throw err;
    ({ raw, partial } = await fdMatches(FD_FREE));
  }
  const leagues = new Map();
  const matches = raw.map((m) => {
    leagues.set(m.competition.code, m.competition.name);
    return {
      id: String(m.id), league: m.competition.name, leagueId: m.competition.code,
      date: m.utcDate, status: fdStatus(m.status), venue: m.venue || null,
      kickoffConfirmed: m.status === "TIMED",
      source: "football-data",
      home: team(m.homeTeam.id, m.homeTeam.name, m.homeTeam.tla, m.homeTeam.crest),
      away: team(m.awayTeam.id, m.awayTeam.name, m.awayTeam.tla, m.awayTeam.crest),
      score: m.score?.fullTime?.home == null ? null :
        { home: m.score.fullTime.home, away: m.score.fullTime.away }
    };
  });
  return { leagues, matches, partial };
}

async function fdStandings(code) {
  const data = await fdFetch(`/competitions/${encodeURIComponent(code)}/standings`);
  const table = (data.standings || []).find((s) => s.type === "TOTAL")?.table || [];
  return table.map((r) => ({
    position: r.position,
    team: team(r.team.id, r.team.name, r.team.tla, r.team.crest),
    played: r.playedGames, wins: r.won, draws: r.draw, losses: r.lost,
    goalsFor: r.goalsFor, goalsAgainst: r.goalsAgainst,
    goalDifference: r.goalDifference, points: r.points,
    form: (r.form || "").split(",").filter(Boolean)
      .map((x) => ({ W: "V", D: "E", L: "D" }[x] || x)).slice(-5)
  }));
}

/* ---------------- fonte 2: OpenLigaDB (sem chave, ODbL) ---------------- */

const seasonStartYear = () => {
  const now = new Date();
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
};
const OLDB_NAMES = {
  bl2: "2. Bundesliga (Alemanha)", bl3: "3. Liga (Alemanha)",
  dfb: "DFB-Pokal (Copa da Alemanha)",
  ffb1: "Frauen-Bundesliga (Alemanha)", WCL: "Champions League Feminina"
};
const oldbLeagues = () => {
  const season = seasonStartYear();
  const fromEnv = (process.env.OPENLIGADB_LEAGUES || "").split(",")
    .map((s) => s.trim()).filter((s) => /^[a-z0-9]{2,12}$/i.test(s));
  const shortcuts = fromEnv.length ? fromEnv :
    ["bl2", "bl3", "dfb", "ffb1", "WCL", `uel${season}`, `uecl${season}`];
  return shortcuts.map((shortcut) => ({
    shortcut,
    id: `OLDB-${shortcut}`,
    name: OLDB_NAMES[shortcut] ||
      (shortcut.startsWith("uel") ? "Europa League" :
       shortcut.startsWith("uecl") ? "Conference League" : shortcut.toUpperCase())
  }));
};

function oldbMatch(m, league) {
  const results = [...(m.matchResults || [])]
    .sort((a, b) => (a.resultOrderID || 0) - (b.resultOrderID || 0));
  const final = results.filter((r) => r.resultTypeID === 2).pop() || results.pop();
  const kickoff = new Date(m.matchDateTimeUTC).getTime();
  const status = m.matchIsFinished ? "finished" :
    (final && Date.now() > kickoff && Date.now() < kickoff + 3 * 3600 * 1000) ? "live" : "scheduled";
  return {
    id: `oldb-${m.matchID}`, league: league.name, leagueId: league.id,
    date: m.matchDateTimeUTC, status,
    kickoffConfirmed: Boolean(m.matchDateTimeUTC) && !/T00:00(:00)?(\.\d+)?Z?$/.test(m.matchDateTimeUTC),
    venue: m.location?.locationStadium || null, source: "openligadb",
    home: team(`oldb-${m.team1.teamId}`, m.team1.teamName, m.team1.shortName, m.team1.teamIconUrl),
    away: team(`oldb-${m.team2.teamId}`, m.team2.teamName, m.team2.shortName, m.team2.teamIconUrl),
    score: (status === "finished" || status === "live") && final ?
      { home: final.pointsTeam1, away: final.pointsTeam2 } : null
  };
}

async function openLigaSource() {
  const season = seasonStartYear();
  const leagues = new Map();
  const perLeague = await Promise.allSettled(oldbLeagues().map(async (league) => {
    const data = await fetchJson(
      `https://api.openligadb.de/getmatchdata/${encodeURIComponent(league.shortcut)}/${season}`);
    if (!Array.isArray(data)) throw new Error("resposta inesperada");
    return data.filter((m) => m.team1 && m.team2 && inWindow(m.matchDateTimeUTC))
      .map((m) => oldbMatch(m, league));
  }));
  const matches = [];
  perLeague.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value.length) {
      const league = oldbLeagues()[i];
      leagues.set(league.id, league.name);
      matches.push(...r.value);
    }
  });
  if (!matches.length) throw new Error("openligadb sem jogos na janela");
  return { leagues, matches };
}

async function oldbStandings(shortcut) {
  if (!["bl2", "bl3", "ffb1"].includes(shortcut)) return []; // copa/europeias: sem tabela única honesta
  const data = await fetchJson(
    `https://api.openligadb.de/getbltable/${shortcut}/${seasonStartYear()}`);
  if (!Array.isArray(data)) return [];
  return data.map((r, i) => ({
    position: i + 1,
    team: team(`oldb-${r.teamId}`, r.teamName, r.shortName, r.teamIconUrl),
    played: r.matches, wins: r.won, draws: r.draw, losses: r.lost,
    goalsFor: r.goals, goalsAgainst: r.opponentGoals,
    goalDifference: r.goalDiff, points: r.points, form: []
  }));
}

/* ---------------- fonte 3: Football Charts (chave gratuita) ---------------- */

// 14 ligas x 2 chamadas x 2 atualizações/dia (subcache 12h) = 56/dia
// por instância quente, dentro da cota gratuita de 200/dia com folga
// para tabelas sob demanda (também em subcache de 12h; pior caso
// +28/dia = 84/dia). A folga importa: o cache é em memória, então
// instâncias frias/paralelas do Netlify podem repetir a busca, e a
// conta antiga (112/dia) provavelmente não absorvia isso quando a cota
// estourou na estreia. Códigos confirmados no endpoint público /leagues/ da fonte
// (99 ligas; Argentina/México/copas sul-americanas não existem nela).
// Conta completa em docs/APIS.md.
const FC_NAMES = {
  brazil2: "Brasileirão Série B", usa1: "MLS (EUA)", eng1: "League One (Inglaterra)",
  spain2: "LaLiga 2 (Espanha)", italy2: "Serie B (Itália)", france2: "Ligue 2 (França)",
  turkey1: "Super Lig (Turquia)", belgium1: "Jupiler Pro League (Bélgica)",
  "scot-premier": "Premiership (Escócia)", saudi1: "Saudi Pro League (Arábia Saudita)",
  portugal2: "Liga Portugal 2", japan1: "J1 League (Japão)",
  austria1: "Bundesliga (Áustria)", denmark1: "Superliga (Dinamarca)"
};
const FC_CALENDAR = new Set(["brazil2", "usa1"]); // temporada = ano civil
const fcLeagues = () => {
  const fromEnv = (process.env.FOOTBALLCHARTS_LEAGUES || "").split(",")
    .map((s) => s.trim()).filter((s) => /^[a-z0-9-]{2,20}$/.test(s));
  return (fromEnv.length ? fromEnv : Object.keys(FC_NAMES))
    .map((code) => ({ code, id: `FC-${code}`, name: FC_NAMES[code] || code }));
};
const fcSeason = (code) => {
  const now = new Date();
  if (FC_CALENDAR.has(code)) return String(now.getUTCMonth() <= 1 ? now.getUTCFullYear() - 1 : now.getUTCFullYear());
  const y = seasonStartYear();
  return `${y}-${y + 1}`;
};
const fcFetch = (path) => fetchJson(`https://api.football-charts.com/api/v1/${path}`,
  { authorization: `Bearer ${process.env.FOOTBALLCHARTS_API_KEY}` }, 12000);
const slug = (name) => normName(name).replace(/\s+/g, "-") || "time";

function fcMatch(m, league, finished) {
  const day = m.match_date || m.date;
  const date = m.kickoff_utc || (day ? `${day}T${m.time_utc || m.time || "00:00:00"}Z` : null);
  if (!date || !inWindow(date)) return null;
  const homeName = m.homeTeam || m.home_team;
  const awayName = m.awayTeam || m.away_team;
  if (!homeName || !awayName) return null;
  let score = null;
  const parsed = typeof m.score === "string" && m.score.match(/^(\d+):(\d+)/); // aceita sufixo (ex.: "1:2AfP")
  if (finished && parsed) score = { home: Number(parsed[1]), away: Number(parsed[2]) };
  // Só campos descritivos entram: qualquer campo de modelo da fonte é
  // descartado aqui e nunca chega ao payload.
  return {
    id: `fc-${league.code}-${m.id ?? `${date}-${slug(homeName)}-${slug(awayName)}`}`,
    league: league.name, leagueId: league.id, date,
    status: finished ? "finished" : "scheduled",
    kickoffConfirmed: Boolean(m.kickoff_utc || m.time_utc || m.time) &&
      !/T00:00(:00)?Z?$/.test(date),
    venue: null, source: "football-charts",
    home: team(`fc-${league.code}-${slug(homeName)}`, homeName, "", null),
    away: team(`fc-${league.code}-${slug(awayName)}`, awayName, "", null),
    score
  };
}

// Cache negativo da fonte: sem ele, falha total no retry servia a cópia
// velha mas tentava de novo a cada expiração do cache de matches (15 min),
// queimando 28 chamadas por tentativa. fcNextRetryAt segura qualquer nova
// busca até o horário certo; transitório persistente usa backoff
// 2h -> 4h -> 8h -> 12h (teto), para nem o pior dia passar da cota.
let fcNextRetryAt = 0;
let fcQuotaRetryAt = 0;
let fcTransientRetries = 0;
const nextUtcMidnight = () => {
  const now = new Date(Date.now());
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) +
    5 * 60 * 1000;
};
function scheduleFcRetry(failures) {
  if (failures.includes(429)) {
    // Cota do dia esgotada: a fonte volta à meia-noite UTC.
    fcQuotaRetryAt = nextUtcMidnight();
    fcNextRetryAt = fcQuotaRetryAt;
  } else if (failures.some((s) => s === 0 || s >= 500)) {
    fcTransientRetries++;
    const delay = Math.min(
      FC_PARTIAL_RETRY_MS * 2 ** (fcTransientRetries - 1), FC_TTL_MS);
    fcNextRetryAt = Date.now() + delay;
  } else {
    // Sem falha, ou só erro de temporada/configuração (400/401/403/404):
    // próximo ciclo normal de 12h, sem encurtar.
    fcTransientRetries = 0;
    fcNextRetryAt = Date.now() + FC_TTL_MS;
  }
  const entry = cache.get("football-charts");
  if (entry) entry.at = fcNextRetryAt - FC_TTL_MS;
}

async function footballChartsSource() {
  if (!process.env.FOOTBALLCHARTS_API_KEY) return null;
  if (Date.now() < fcNextRetryAt) {
    const entry = cache.get("football-charts");
    if (entry) return entry.body; // cópia anterior, sem gastar cota
    const err = new Error("football-charts aguardando janela de retry");
    err.status = Date.now() < fcQuotaRetryAt ? 429 : 503;
    throw err;
  }
  let staleServed = false;
  let result;
  try {
    result = await cached("football-charts", async () => {
    const leagues = new Map();
    const leaguesList = fcLeagues();
    const perLeague = [];
    for (let i = 0; i < leaguesList.length; i += 4) { // máx. 8 chamadas simultâneas
      perLeague.push(...await Promise.allSettled(leaguesList.slice(i, i + 4).map(async (league) => {
      // Resultados e fixtures independentes: erro de temporada num lado
      // (HTTP 400) não derruba o outro nem a liga inteira.
      const [results, fixtures] = await Promise.allSettled([
        fcFetch(`leagues/${league.code}/results/?season=${fcSeason(league.code)}`),
        fcFetch(`leagues/${league.code}/fixtures/`)
      ]);
      const out = [];
      const failures = [];
      if (results.status === "fulfilled")
        out.push(...(results.value.matches || []).map((m) => fcMatch(m, league, true)));
      else failures.push(results.reason?.status || 0);
      if (fixtures.status === "fulfilled")
        out.push(...(fixtures.value.matches || []).map((m) => fcMatch(m, league, false)));
      else failures.push(fixtures.reason?.status || 0);
      return { matches: out.filter(Boolean), failures };
      })));
    }
    const matches = [];
    const failures = [];
    perLeague.forEach((r, i) => {
      // Liga sem jogo na janela (ex.: temporada encerrada) NÃO é parcial:
      // tratar vazio como falha fazia o subcache expirar em 30 min e
      // repetir 28 chamadas até estourar a cota diária.
      if (r.status !== "fulfilled") { failures.push(0); return; }
      failures.push(...r.value.failures);
      if (r.value.matches.length) {
        const league = leaguesList[i];
        leagues.set(league.id, league.name);
        matches.push(...r.value.matches);
      }
    });
    if (!matches.length) {
      const err = new Error("football-charts sem jogos na janela");
      err.failures = failures;
      throw err;
    }
    return { leagues, matches, partial: failures.length > 0, failures };
    }, FC_TTL_MS, (err) => {
      staleServed = true;
      scheduleFcRetry(err.failures || [err.status || 0]);
    });
  } catch (err) {
    scheduleFcRetry(err.failures || [err.status || 0]);
    throw err;
  }
  if (!staleServed) scheduleFcRetry(result.failures || []);
  return result;
}

async function fcStandings(code) {
  const league = fcLeagues().find((l) => l.code === code);
  if (!league || !process.env.FOOTBALLCHARTS_API_KEY) return [];
  const noteQuota = (err) => {
    if (err.status === 429) {
      fcQuotaRetryAt = nextUtcMidnight();
      fcNextRetryAt = Math.max(fcNextRetryAt, fcQuotaRetryAt);
    }
  };
  let data;
  if (Date.now() < fcQuotaRetryAt) {
    // Cota esgotada conhecida: serve a cópia da tabela (mesmo vencida)
    // sem gastar chamada; sem cópia, erro honesto sem ir à fonte.
    const entry = cache.get(`fc-table:${code}`);
    if (!entry) {
      const err = new Error("football-charts cota diária esgotada");
      err.status = 429;
      throw err;
    }
    data = entry.body;
  } else {
    try {
      data = await cached(`fc-table:${code}`,
        () => fcFetch(`leagues/${code}/table/?season=${fcSeason(code)}`),
        FC_TTL_MS, noteQuota);
    } catch (err) {
      noteQuota(err);
      throw err;
    }
  }
  return (data.table || []).map((r) => ({
    position: r.position,
    team: team(`fc-${code}-${slug(r.team)}`, r.team, "", null),
    played: r.played, wins: r.won, draws: r.drawn, losses: r.lost,
    goalsFor: r.goals_for, goalsAgainst: r.goals_against,
    goalDifference: r.goal_difference, points: r.points,
    form: (r.last_5_form || "").split("").filter(Boolean)
      .map((x) => ({ W: "V", D: "E", L: "D" }[x] || x)).slice(-5)
  }));
}

/* ---------------- fonte 4: TheSportsDB (chave premium) ---------------- */

const SDB_LEAGUES = [
  { idLeague: "4404", name: "Brasileirão Série B" },
  { idLeague: "4725", name: "Copa do Brasil" },
  { idLeague: "4501", name: "Copa Libertadores" },
  { idLeague: "4724", name: "Copa Sudamericana" },
  { idLeague: "4406", name: "Campeonato Argentino" },
  { idLeague: "4346", name: "MLS (EUA)" }
];
const sdbFetch = (path) => fetchJson(
  `https://www.thesportsdb.com/api/v1/json/${encodeURIComponent(process.env.THESPORTSDB_API_KEY)}/${path}`);

function sdbMatch(e, league) {
  const date = e.strTimestamp ? `${e.strTimestamp.replace(/Z?$/, "")}Z` : null;
  if (!date || !inWindow(date)) return null;
  const st = (e.strStatus || "").toUpperCase();
  const status = ["FT", "AET", "PEN", "MATCH FINISHED"].includes(st) ? "finished" :
    ["1H", "2H", "HT", "ET", "LIVE", "IN PLAY"].includes(st) ? "live" :
    ["PST", "POSTPONED", "CANC", "CANCELLED"].includes(st) ? "postponed" : "scheduled";
  const hasScore = e.intHomeScore != null && e.intAwayScore != null;
  return {
    id: `sdb-${e.idEvent}`, league: league.name, leagueId: `SDB-${league.idLeague}`,
    date, status, venue: e.strVenue || null, source: "thesportsdb",
    kickoffConfirmed: Boolean(e.strTime) && !/^00:00/.test(e.strTime),
    home: team(`sdb-${e.idHomeTeam}`, e.strHomeTeam, e.strHomeTeamShort, e.strHomeTeamBadge),
    away: team(`sdb-${e.idAwayTeam}`, e.strAwayTeam, e.strAwayTeamShort, e.strAwayTeamBadge),
    score: hasScore && status !== "scheduled" ?
      { home: Number(e.intHomeScore), away: Number(e.intAwayScore) } : null
  };
}

async function sportsDbSource() {
  if (!process.env.THESPORTSDB_API_KEY) return null;
  const leagues = new Map();
  const perLeague = await Promise.allSettled(SDB_LEAGUES.map(async (league) => {
    const info = await sdbFetch(`lookupleague.php?id=${league.idLeague}`);
    const season = info.leagues?.[0]?.strCurrentSeason;
    if (!season) throw new Error("temporada desconhecida");
    const data = await sdbFetch(
      `eventsseason.php?id=${league.idLeague}&s=${encodeURIComponent(season)}`);
    return (data.events || []).map((e) => sdbMatch(e, league)).filter(Boolean);
  }));
  const matches = [];
  perLeague.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value.length) {
      leagues.set(`SDB-${SDB_LEAGUES[i].idLeague}`, SDB_LEAGUES[i].name);
      matches.push(...r.value);
    }
  });
  if (!matches.length) throw new Error("thesportsdb sem jogos na janela");
  return { leagues, matches };
}

async function sdbStandings(idLeague) {
  if (!process.env.THESPORTSDB_API_KEY) return [];
  const info = await sdbFetch(`lookupleague.php?id=${idLeague}`);
  const season = info.leagues?.[0]?.strCurrentSeason;
  const data = await sdbFetch(
    `lookuptable.php?l=${idLeague}${season ? `&s=${encodeURIComponent(season)}` : ""}`);
  return (data.table || []).map((r) => ({
    position: Number(r.intRank),
    team: team(`sdb-${r.idTeam}`, r.strTeam, "", r.strBadge),
    played: Number(r.intPlayed), wins: Number(r.intWin), draws: Number(r.intDraw),
    losses: Number(r.intLoss), goalsFor: Number(r.intGoalsFor),
    goalsAgainst: Number(r.intGoalsAgainst),
    goalDifference: Number(r.intGoalDifference), points: Number(r.intPoints),
    form: (r.strForm || "").split("").filter(Boolean)
      .map((x) => ({ W: "V", D: "E", L: "D" }[x] || x)).slice(-5)
  }));
}

/* ---------------- montagem do payload ---------------- */

const ATTRIBUTIONS = {
  "football-data": { source: "football-data", label: "Football data provided by the Football-Data.org API", url: "https://www.football-data.org" },
  "openligadb": { source: "openligadb", label: "Dados de OpenLigaDB (licença ODbL)", url: "https://www.openligadb.de" },
  "football-charts": { source: "football-charts", label: "Data by football-charts.com", url: "https://www.football-charts.com" },
  "thesportsdb": { source: "thesportsdb", label: "Dados de TheSportsDB", url: "https://www.thesportsdb.com" }
};

async function matchesPayload() {
  // Ordem = prioridade na deduplicação. Uma fonte fora do ar não derruba
  // as outras (degradação graciosa).
  const defs = [
    ["football-data", footballDataSource],
    ["thesportsdb", sportsDbSource],
    ["football-charts", footballChartsSource],
    ["openligadb", openLigaSource]
  ];
  const results = await Promise.allSettled(defs.map(([, fn]) => fn()));
  const leagues = new Map();
  const sources = [];
  let matches = [];
  results.forEach((r, i) => {
    const id = defs[i][0];
    if (r.status === "fulfilled" && r.value) {
      const prev = lastGoodBySource.get(id)?.value;
      if (!r.value.partial || !prev || r.value.matches.length >= prev.matches.length)
        lastGoodBySource.set(id, { value: r.value, at: Date.now() });
      for (const [lid, name] of r.value.leagues) if (!leagues.has(lid)) leagues.set(lid, name);
      matches.push(...r.value.matches);
      sources.push({ id, ok: true, ...(r.value.partial ? { partial: true } : {}), matches: r.value.matches.length });
    } else if (r.status === "fulfilled") {
      sources.push({ id, ok: false, configured: false, matches: 0 });
    } else if (lastGoodBySource.has(id)) {
      // Fonte caiu (ex.: 429 da football-data.org): serve a última cópia
      // boa DELA, marcada stale — as ligas dela não somem da tela.
      const staleEntry = lastGoodBySource.get(id);
      const stale = staleEntry.value;
      for (const [lid, name] of stale.leagues) if (!leagues.has(lid)) leagues.set(lid, name);
      matches.push(...stale.matches);
      sources.push({ id, ok: true, stale: true, staleSince: new Date(staleEntry.at).toISOString(), matches: stale.matches.length });
    } else {
      sources.push({ id, ok: false, configured: true, matches: 0 });
    }
  });
  const active = sources.filter((s) => s.ok);
  if (!active.length) throw new Error("nenhuma fonte respondeu");
  matches = enrich(dedup(matches))
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  const attributions = active.map((s) => ATTRIBUTIONS[s.id]);
  const now = new Date();
  return {
    source: active.map((s) => s.id).join("+"),
    sourceLabel: attributions.map((a) => a.label).join(" · ") +
      (sources.some((x) => x.stale) ? " · uma fonte está fora do ar: exibindo a última cópia dela" : "") +
      (sources.some((x) => x.partial) ? " · uma fonte respondeu parcialmente" : "") +
      " · placares podem ter atraso · atualizado em " +
      now.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
    attributions, sources,
    partial: sources.some((x) => x.partial),
    generatedAt: now.toISOString(), updatedAt: now.toISOString(),
    leagues: [...leagues].map(([id, name]) => ({ id, name })),
    matches, standings: {}
  };
}

async function standingsPayload(leagueId) {
  if (FD_COMPETITIONS.includes(leagueId) && process.env.FOOTBALL_DATA_API_KEY) {
    return { standings: await fdStandings(leagueId) };
  }
  if (leagueId.startsWith("OLDB-") &&
      oldbLeagues().some((l) => l.id === leagueId)) {
    return { standings: await oldbStandings(leagueId.slice(5)) };
  }
  if (leagueId.startsWith("FC-") && fcLeagues().some((l) => l.id === leagueId)) {
    return { standings: await fcStandings(leagueId.slice(3)) };
  }
  if (leagueId.startsWith("SDB-") && SDB_LEAGUES.some((l) => l.idLeague === leagueId.slice(4))) {
    return { standings: await sdbStandings(leagueId.slice(4)) };
  }
  return null; // liga desconhecida
}

export default async (req) => {
  if (req.method !== "GET") return json(405, { error: "Método não permitido." });
  const url = new URL(req.url);
  const resource = url.searchParams.get("resource") || "matches";
  if (!["matches", "standings"].includes(resource)) return json(400, { error: "Recurso inválido." });
  try {
    if (resource === "standings") {
      const league = url.searchParams.get("league") || "";
      const payload = await cached(`standings:${league}`, async () => {
        const p = await standingsPayload(league);
        if (!p) throw Object.assign(new Error("liga inválida"), { invalidLeague: true });
        return { ...p, generatedAt: new Date().toISOString() };
      }, 6 * 3600 * 1000); // tabela muda devagar; TTL longo protege as cotas
      return json(200, payload, true);
    }
    const payload = await cached("matches", matchesPayload);
    lastGood = payload;
    return json(200, payload, true);
  } catch (err) {
    if (err.invalidLeague) return json(400, { error: "Liga inválida." });
    if (resource === "matches" && lastGood) {
      // Todas as fontes caíram: serve a última cópia boa, marcada como tal.
      return json(200, { ...lastGood, stale: true }, false);
    }
    const configured = Boolean(process.env.FOOTBALL_DATA_API_KEY);
    return json(configured ? 502 : 503, {
      configured,
      error: configured ? "Fonte de dados indisponível no momento."
        : "Fonte de dados ainda não configurada."
    });
  }
};
