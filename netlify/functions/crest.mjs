// Proxy de escudos pela mesma origem.
//
// Por que existe: no celular os escudos servidos direto do CDN de origem
// falhavam (o service worker intercepta GET cross-origin e, numa falha de
// rede, devolve o HTML do app no lugar da imagem; além disso a resposta
// opaca nunca entra em cache). Servindo por /.netlify/functions/crest, o
// service worker não intercepta (ele ignora /.netlify/), a imagem é
// same-origin e o navegador/CDN guardam em cache por 7 dias.
//
// Anti-SSRF: nunca aceita URL livre. Só três formatos fechados:
//   ?id=1776                      -> https://crests.football-data.org/1776.png
//                                    (se der 404, tenta 1776.svg)
//   ?src=sdb&file=abc123.png      -> https://r2.thesportsdb.com/images/media/team/badge/abc123.png
//   ?src=wiki&file=wikipedia/commons/9/9d/X.svg
//                                 -> https://upload.wikimedia.org/wikipedia/commons/9/9d/X.svg
//   ?src=imgur&file=AbC1234.png   -> https://i.imgur.com/AbC1234.png
//                                     (teamIconUrl do OpenLigaDB)
// Redirecionamentos são seguidos manualmente, no máximo 3, e cada destino
// precisa continuar dentro da allowlist da fonte. Erros são genéricos.

const WIKI_PATH = /^wikipedia\/(commons|[a-z]{2,3})\/(thumb\/)?[a-z0-9]\/[a-z0-9]{2}\/[\p{L}\p{N}_.\-()%–]+\.(svg|png|jpg)(\/[0-9]{2,4}px-[\p{L}\p{N}_.\-()%–]+\.(svg|png|jpg))?$/u;

const SOURCES = {
  fd: {
    // id só dígitos, 1 a 7 (ids de time do football-data.org).
    build: (p) => (/^\d{1,7}$/.test(p.get("id") || "")
      ? [`https://crests.football-data.org/${p.get("id")}.png`,
         `https://crests.football-data.org/${p.get("id")}.svg`]
      : null),
    allow: (u) => u.protocol === "https:" && u.hostname === "crests.football-data.org" &&
      /^\/\d{1,7}\.(png|svg)$/.test(u.pathname)
  },
  sdb: {
    build: (p) => (/^[a-z0-9]{6,40}\.(png|jpg|jpeg)$/i.test(p.get("file") || "")
      ? [`https://r2.thesportsdb.com/images/media/team/badge/${p.get("file")}`]
      : null),
    allow: (u) => u.protocol === "https:" &&
      (u.hostname === "r2.thesportsdb.com" || u.hostname === "www.thesportsdb.com") &&
      /^\/images\/media\/team\/badge\/[a-z0-9]{6,40}\.(png|jpg|jpeg)$/i.test(u.pathname)
  },
  wiki: {
    // teamIconUrl do OpenLigaDB também aponta para a Wikimedia
    // (incl. variantes /thumb/.../960px-... e nomes com acento).
    build: (p) => (WIKI_PATH.test(p.get("file") || "")
      ? [`https://upload.wikimedia.org/${p.get("file")}`]
      : null),
    allow: (u) => u.protocol === "https:" &&
      (u.hostname === "upload.wikimedia.org" || u.hostname === "thumb.wikimedia.org") &&
      WIKI_PATH.test(u.pathname.slice(1))
  },
  imgur: {
    build: (p) => (/^[A-Za-z0-9]{5,12}\.(png|jpg|jpeg|gif)$/.test(p.get("file") || "")
      ? [`https://i.imgur.com/${p.get("file")}`]
      : null),
    allow: (u) => u.protocol === "https:" && u.hostname === "i.imgur.com" &&
      /^\/[A-Za-z0-9]{5,12}\.(png|jpg|jpeg|gif)$/.test(u.pathname)
  }
};

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/svg+xml", "image/webp", "image/gif"]);
const MAX_BYTES = 2 * 1024 * 1024;
const CACHE = new Map(); // url -> {at, type, bytes}
const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;
const CACHE_MAX = 300;

function fail(status, message) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

async function fetchAllowed(url, allow) {
  let current = url;
  for (let hop = 0; hop <= 3; hop++) {
    const r = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { accept: "image/png,image/svg+xml,image/jpeg,image/webp,image/gif" }
    });
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      const location = r.headers.get("location");
      if (!location) return null;
      let next;
      try { next = new URL(location, current); } catch { return null; }
      if (!allow(next)) return null; // destino fora da allowlist: não segue
      current = next.toString();
      continue;
    }
    return r;
  }
  return null;
}

export default async (req) => {
  if (req.method !== "GET") return fail(405, "Método não permitido.");
  const params = new URL(req.url).searchParams;
  const source = SOURCES[params.get("src") || "fd"];
  if (!source) return fail(400, "Fonte de escudo inválida.");
  const candidates = source.build(params);
  if (!candidates) return fail(400, "Escudo inválido.");

  for (const url of candidates) {
    const hit = CACHE.get(url);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return image(hit.type, hit.bytes);
    let r;
    try { r = await fetchAllowed(url, source.allow); }
    catch { return fail(502, "Escudo indisponível no momento."); }
    if (!r || r.status === 404) continue; // tenta o próximo formato (png -> svg)
    if (!r.ok) return fail(502, "Escudo indisponível no momento.");
    const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!IMAGE_TYPES.has(type)) return fail(404, "Escudo não encontrado.");
    const declared = Number(r.headers.get("content-length") || 0);
    if (declared > MAX_BYTES) return fail(404, "Escudo não encontrado.");
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) return fail(404, "Escudo não encontrado.");
    if (CACHE.size >= CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
    CACHE.set(url, { at: Date.now(), type, bytes });
    return image(type, bytes);
  }
  return fail(404, "Escudo não encontrado.");
};

function image(type, bytes) {
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": type,
      "cache-control": "public, max-age=604800, immutable",
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
      // SVG de terceiro nunca executa script no nosso domínio.
      "content-security-policy": "default-src 'none'; sandbox"
    }
  });
}
