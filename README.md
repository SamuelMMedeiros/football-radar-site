# Football Radar

Painel web (pt-BR, mobile-first, dark por padrão + tema claro) de
**estatísticas descritivas de futebol**: ligas, jogos, tabela, forma recente,
confronto direto e comparação histórica de ataque × defesa (médias de gols
marcados/sofridos nos últimos jogos registrados). Os números descrevem o
passado; o site não faz previsão de resultado.

## Arquitetura

```
src/                    front estático (publish do Netlify)
  index.html            dashboard: busca, filtros, cards, tabela, favoritos, histórico
  privacidade.html / termos.html
  css/styles.css        temas claro/escuro, ícones SVG com tamanho fixo
  js/app.js             UI, modal de detalhes, conta (Supabase Auth), favoritos/histórico
  js/config.js          URL + chave pública do Supabase (preencher na publicação)
  js/theme-init.js      aplica o tema salvo antes da pintura
  data/demo.json        dados de DEMONSTRAÇÃO rotulados (times fictícios)
  manifest.webmanifest / sw.js / assets/   PWA
netlify/functions/
  football.mjs          proxy/cache multi-fonte (chaves só em env vars)
  crest.mjs             proxy de escudos same-origin (allowlist anti-SSRF)
supabase/schema.sql     profiles + favorites + history, com RLS por usuário
scripts/validate.mjs    validação local (npm test)
docs/APIS.md            pesquisa de APIs gratuitas e limites verificados
netlify.toml            publish, functions, CSP e headers de segurança
.env.example            nomes das variáveis (sem valores)
```

- **Visitante:** funciona sem conta; favoritos/histórico/tema ficam no aparelho.
- **Lembrar do jogo (01/01/2027):** em jogo agendado futuro (card, favoritos
  e modal), gera .ics no navegador com alarme de 30 min (só com horário confirmado
  pela fonte; placeholder aparece como "horário a confirmar") ou link de modelo do
  Google Agenda — sem API extra. Compartilhar usa link direto `#jogo/{id}`.
  Botão de instalar (PWA, captura cedo do convite), compartilhar jogo e
  tabela com link direto sem dado pessoal, backup em JSON sem login com
  favoritos + histórico (prévia antes de mesclar, histórico só se marcado,
  sem nome/e-mail), forma V/E/D derivada dos encerrados quando a fonte não
  manda (amostra rotulada) e idade dos dados no aviso da fonte (consulta,
  cache, parcial e cópia antiga datada; demonstração sem lembrete nem
  compartilhamento de jogo fictício).
- **Logado (Supabase Auth, Google ou e-mail/senha):** favoritos, histórico e
  tema sincronizam na conta. Cadastro em etapas (dados → confirmar → sucesso),
  recuperar senha, Meus dados (nome, exportar JSON, apagar dados, sair).
- **Sem projeto Supabase configurado:** o login aparece como "em configuração"
  e nada quebra.
- **Sem chave da API de futebol:** entram só as ligas do OpenLigaDB (sem
  chave); se nenhuma fonte responder, o site mostra a demonstração rotulada.

## Rodar localmente

```bash
npm test     # valida sintaxe, links, escopo, schema, headers
npm run serve  # http://localhost:4173 (modo demonstração; funções não rodam)
```

Para testar a função com chave real, use `netlify dev` com
`FOOTBALL_DATA_API_KEY` no ambiente.

## Checklist exato de publicação

1. **football-data.org:** criar conta gratuita e gerar a chave da API.
2. **Supabase:** criar projeto novo (ex.: `football-radar`, região São Paulo).
   - SQL Editor → colar e rodar `supabase/schema.sql` inteiro.
   - Authentication → Providers: habilitar **Email** (com confirmação) e
     **Google** (exige Client ID/Secret de um app OAuth no Google Cloud,
     com a página de privacidade do site e o callback
     `https://<projeto>.supabase.co/auth/v1/callback`).
   - Authentication → URL Configuration: Site URL = domínio do Netlify;
     Redirect URLs incluem o mesmo domínio.
   - Project Settings → API: copiar **Project URL** e **anon/publishable key**
     para `src/js/config.js` (`supabaseUrl`, `supabaseAnonKey`). São públicas
     por design; a proteção é o RLS. **Nunca** usar a service_role no site.
3. **GitHub:** criar repositório (ex.: `football-radar-site`) e subir esta
   pasta. Conferir que `.env` não entrou (o `.gitignore` já bloqueia).
4. **Netlify:** importar o repositório (publish `src`, functions
   `netlify/functions` já vêm do `netlify.toml`).
   - Environment variables: `FOOTBALL_DATA_API_KEY` = chave do passo 1.
     Opcional: `FOOTBALL_COMPETITIONS` para mudar as ligas.
   - Deploy e conferir: banner mostra a atribuição da fonte (não mais
     "demonstração"), jogos reais carregam, tabela abre por liga.
5. **Pós-deploy:**
   - Trocar `/` pelo domínio final em `src/sitemap.xml` e no canonical/OG de
     `src/index.html` se quiser SEO completo.
   - Testar cadastro por e-mail (confirmação), login Google, favoritar,
     sair/entrar e ver favoritos sincronizados; exportar e apagar dados.
   - Confirmar os códigos de competição do plano gratuito via
     `/v4/competitions` e ajustar `FOOTBALL_COMPETITIONS` se algum código
     não estiver liberado.

## Variáveis

| Variável | Onde | Obrigatória |
|---|---|---|
| `FOOTBALL_DATA_API_KEY` | Netlify (env) | Para a fonte primária |
| `FOOTBALL_COMPETITIONS` | Netlify (env) | Não (padrão embutido) |
| `FOOTBALLCHARTS_API_KEY` | Netlify (env) | Não (liga Série B, MLS e divisões menores) |
| `THESPORTSDB_API_KEY` | Netlify (env) | Não (chave premium; liga Copa do Brasil, Sudamericana etc.) |
| `FOOTBALLCHARTS_LEAGUES` / `OPENLIGADB_LEAGUES` | Netlify (env) | Não (padrão embutido) |
| `supabaseUrl` / `supabaseAnonKey` | `src/js/config.js` | Para login |

## Fontes de dados e limites

Quatro fontes combinadas com deduplicação e degradação graciosa (detalhes,
termos e números medidos em `docs/APIS.md`):

1. **football-data.org** (chave gratuita): 10 req/min, placares atrasados,
   12 competições do plano gratuito (incl. Brasileirão, Euro e Copa do
   Mundo) + Libertadores quando a conta libera. Sem xG/escanteios/cartões.
2. **OpenLigaDB** (sem chave, ODbL): 2./3. Bundesliga, DFB-Pokal, Europa e
   Conference League — sempre ligada.
3. **Football Charts** (chave gratuita de uso pessoal, pendente de
   cadastro): Brasileirão Série B, MLS e divisões menores da Europa.
4. **TheSportsDB** (só chave premium; a gratuita é só para teste): Copa do
   Brasil, Sudamericana, Argentina etc.

Escudos são servidos pelo proxy same-origin `/.netlify/functions/crest`
(allowlist fechada), porque direto do CDN de origem eles falhavam no
celular.
