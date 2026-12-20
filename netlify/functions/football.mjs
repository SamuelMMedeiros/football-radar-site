// Proxy/cache das APIs de futebol. Chaves só em variáveis de ambiente do
// Netlify — nunca no front. Somente estatísticas descritivas (histórico).
//
// Fonte primária: football-data.org (plano gratuito: 10 req/min, placares
// atrasados, 12 competições incl. Brasileirão Série A; atribuição obrigatória
// exibida no site). Sem FOOTBALL_DATA_API_KEY, responde 503 {configured:false}
// e o front mostra os dados de demonstração rotulados.

const COMPETITIONS = (process.env.FOOTBALL_COMPETITIONS ||
  "BSA,CLI,PL,PD,BL1,SA,FL1,DED,PPL,ELC,CL").split(",").map((s) => s.trim()).filter(Boolean);

const cache = new Map(); // chave -> {at, body}
const TTL_MS = 15 * 60 * 1000;

function json(status, body, cacheable = false) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cacheable ? "public, s-maxage=900, stale-while-revalidate=3600" : "no-store"
    }
  });
}

const inflight = new Map();
async function cached(key, producer) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.body;
  if (inflight.has(key)) return inflight.get(key);
  const promise = producer()
    .then((body) => { cache.set(key, { at: Date.now(), body }); return body; })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

async function fdFetch(path) {
  const r = await fetch(`https://api.football-data.org/v4${path}`, {
    headers: { "X-Auth-Token": process.env.FOOTBALL_DATA_API_KEY }, signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) throw new Error(`football-data ${r.status}`);
  return r.json();
}

const isoDay = (d) => d.toISOString().slice(0, 10);
const statusMap = (s) =>
  ["IN_PLAY", "PAUSED"].includes(s) ? "live" :
  s === "FINISHED" ? "finished" :
  ["POSTPONED", "CANCELLED", "SUSPENDED"].includes(s) ? "postponed" : "scheduled";
const httpsOnly = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);

function teamStats(matches, teamId) {
  const played = matches
    .filter((m) => m.status === "finished" && m.score &&
      (String(m.home.id) === String(teamId) || String(m.away.id) === String(teamId)))
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 10);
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

const num = (n) => Number(n).toFixed(2).replace(".", ",").replace(/0$/, "");
function summary(m) {
  if (!m.homeStats || !m.awayStats) return null;
  return `Nos últimos ${m.homeStats.played} jogos registrados, ${m.home.name} marcou em média ` +
    `${num(m.homeStats.gfPer)} gol(s) por jogo e sofreu ${num(m.homeStats.gaPer)}; ` +
    `${m.away.name} marcou ${num(m.awayStats.gfPer)} e sofreu ${num(m.awayStats.gaPer)} ` +
    `por jogo nos últimos ${m.awayStats.played}. Resumo apenas descritivo do histórico.`;
}

async function matchesPayload() {
  // A API limita cada consulta a um período de no máximo 10 dias, então a
  // janela de histórico (-45/+14 dias) vai em blocos sequenciais. Com o cache
  // de 15 min, são ~6 requisições por atualização, dentro do limite gratuito.
  const raw = [];
  const seen = new Set();
  for (let start = -45; start <= 14; start += 10) {
    const from = new Date(Date.now() + start * 864e5);
    const to = new Date(Date.now() + Math.min(start + 9, 14) * 864e5);
    const data = await fdFetch(
      `/matches?competitions=${COMPETITIONS.join(",")}&dateFrom=${isoDay(from)}&dateTo=${isoDay(to)}`);
    for (const m of data.matches || []) {
      if (!seen.has(m.id)) { seen.add(m.id); raw.push(m); }
    }
  }
  const leagues = new Map();
  const matches = raw.map((m) => {
    leagues.set(m.competition.code, m.competition.name);
    return {
      id: String(m.id), league: m.competition.name, leagueId: m.competition.code,
      date: m.utcDate, status: statusMap(m.status), venue: m.venue || null,
      home: { id: String(m.homeTeam.id), name: m.homeTeam.name, short: m.homeTeam.tla || "", crest: httpsOnly(m.homeTeam.crest) },
      away: { id: String(m.awayTeam.id), name: m.awayTeam.name, short: m.awayTeam.tla || "", crest: httpsOnly(m.awayTeam.crest) },
      score: m.score?.fullTime?.home == null ? null :
        { home: m.score.fullTime.home, away: m.score.fullTime.away }
    };
  });
  for (const m of matches) {
    m.homeStats = teamStats(matches, m.home.id);
    m.awayStats = teamStats(matches, m.away.id);
    m.h2h = matches
      .filter((g) => g.id !== m.id && g.status === "finished" && g.score &&
        ((g.home.id === m.home.id && g.away.id === m.away.id) ||
         (g.home.id === m.away.id && g.away.id === m.home.id)))
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, 5)
      .map((g) => ({ date: g.date, home: g.home.name, away: g.away.name, score: g.score }));
    m.summary = summary(m);
    m.extraStats = null; // plano gratuito não fornece xG/escanteios/cartões
  }
  return {
    source: "football-data",
    sourceLabel: "Football data provided by the Football-Data.org API · placares do plano gratuito podem ter atraso · atualizado em " +
      new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
    generatedAt: new Date().toISOString(),
    leagues: [...leagues].map(([id, name]) => ({ id, name })),
    matches, standings: {}
  };
}

async function standingsPayload(code) {
  if (!COMPETITIONS.includes(code)) return { standings: [] };
  const data = await fdFetch(`/competitions/${encodeURIComponent(code)}/standings`);
  const table = (data.standings || []).find((s) => s.type === "TOTAL")?.table || [];
  return {
    standings: table.map((r) => ({
      position: r.position,
      team: { id: String(r.team.id), name: r.team.name, short: r.team.tla || "", crest: httpsOnly(r.team.crest) },
      played: r.playedGames, wins: r.won, draws: r.draw, losses: r.lost,
      goalsFor: r.goalsFor, goalsAgainst: r.goalsAgainst,
      goalDifference: r.goalDifference, points: r.points,
      form: (r.form || "").split(",").filter(Boolean)
        .map((x) => ({ W: "V", D: "E", L: "D" }[x] || x)).slice(-5)
    }))
  };
}

export default async (req) => {
  if (req.method !== "GET") return json(405, { error: "Método não permitido." });
  const url = new URL(req.url);
  const resource = url.searchParams.get("resource") || "matches";
  if (!["matches", "standings"].includes(resource)) return json(400, { error: "Recurso inválido." });
  if (!process.env.FOOTBALL_DATA_API_KEY) {
    return json(503, { configured: false, error: "Fonte de dados ainda não configurada." });
  }
  try {
    if (resource === "standings") {
      const league = url.searchParams.get("league") || "";
      if (!COMPETITIONS.includes(league)) return json(400, { error: "Liga inválida." });
      return json(200, await cached(`standings:${league}`, () => standingsPayload(league)), true);
    }
    return json(200, await cached("matches", matchesPayload), true);
  } catch (err) {
    // Falha da fonte: front cai para a demonstração rotulada, sem inventar dado.
    return json(502, { configured: true, error: "Fonte de dados indisponível no momento." });
  }
};
