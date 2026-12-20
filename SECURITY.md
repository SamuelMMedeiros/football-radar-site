# Segurança — Football Radar

- Chave da API de futebol só em variável de ambiente do Netlify, usada pela
  função serverless; nunca no navegador nem no repositório.
- Supabase: o front usa apenas URL + chave pública (anon/publishable). A
  proteção dos dados é o Row Level Security (`supabase/schema.sql`): cada
  usuário só acessa perfil, favoritos e histórico próprios. A chave
  service_role não é usada pelo site.
- CSP restritiva e headers de proteção no `netlify.toml`
  (nosniff, Referrer-Policy, frame-ancestors none, HSTS, Permissions-Policy).
- Renderização sem `innerHTML` com dados externos (DOM via `textContent`),
  para evitar XSS a partir de nomes vindos da fonte de dados.
- Erros de login genéricos, sem revelar se o e-mail existe.
- `npm test` roda a validação local, incluindo varredura de escopo e de
  segredos no código.
