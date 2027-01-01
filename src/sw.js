// Service worker do Football Radar.
//
// Objetivo: o aparelho nunca fica preso numa versão antiga.
// - HTML (navegação e *.html): network-first com revalidação sempre
//   (cache: "no-cache"); o cache só entra se a rede falhar (offline).
// - Assets versionados (?v=...): cache-first — a URL muda a cada versão,
//   então o conteúdo daquela URL nunca muda.
// - Cross-origin (escudos diretos de outra fonte, CDN do Supabase etc.):
//   NÃO intercepta; o navegador trata direto.
// - /.netlify/* (API de jogos e proxy de escudos): NÃO intercepta;
//   dados e escudos vêm sempre da rede/cache HTTP normal.
// - install com skipWaiting e activate com clients.claim + limpeza dos
//   caches antigos: a versão nova assume na hora, sem esperar fechar a aba.
const CACHE = "football-radar-v10";
const SHELL = [
  "/",
  "/css/styles.css?v=20270101a",
  "/js/app.js?v=20270101a",
  "/js/config.js?v=20270101a",
  "/js/theme-init.js?v=20270101a",
  "/manifest.webmanifest",
  "/assets/icon.svg",
  "/data/demo.json"
];

self.addEventListener("install", (e) => {
  // cache: "reload" ignora o cache HTTP ao precachear: o shell guardado
  // é o recém-publicado, nunca uma cópia velha do aparelho.
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});

function putInCache(request, response) {
  if (!response || !response.ok) return;
  const copy = response.clone();
  caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  let url;
  try { url = new URL(request.url); } catch { return; }
  // Cross-origin: não interceptar (escudos de outra fonte, CDN, Supabase).
  if (url.origin !== self.location.origin) return;
  // API e proxy de escudos da mesma origem: sempre rede, sem SW no meio.
  if (url.pathname.startsWith("/.netlify/")) return;

  const isHtml = request.mode === "navigate" ||
    url.pathname === "/" || url.pathname.endsWith(".html") ||
    (request.headers.get("accept") || "").includes("text/html");
  const isVersionedAsset = url.searchParams.has("v");

  if (isVersionedAsset && !isHtml) {
    // Cache-first: URL versionada é imutável.
    e.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((r) => {
        putInCache(request, r);
        return r;
      }))
    );
    return;
  }

  // HTML e demais arquivos da mesma origem: network-first revalidando.
  // Nunca serve HTML velho havendo rede; cache é só reserva offline.
  e.respondWith(
    fetch(request.url, { cache: "no-cache", credentials: "same-origin" })
      .then((r) => {
        putInCache(request, r);
        return r;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match("/")))
  );
});
