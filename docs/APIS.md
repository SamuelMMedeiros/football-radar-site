# APIs de futebol — fontes, limites e termos (verificado em 20/12/2026)

Escopo: somente estatísticas descritivas (jogos, resultados, tabela, forma,
confronto direto, médias de gols). Nenhuma fonte de cotações é usada, e
campos de modelo de qualquer fonte são descartados na função, nunca
repassados ao front.

A função `netlify/functions/football.mjs` consulta as fontes **em paralelo**,
com timeout, cache de 15 min e **degradação graciosa**: se uma fonte cair ou
não estiver configurada, as outras seguem; se todas caírem, serve a última
cópia boa marcada com `stale: true`. Jogos repetidos entre fontes são
deduplicados por nome de time normalizado + horário (±6h), com prioridade
football-data.org > TheSportsDB > Football Charts > OpenLigaDB. Forma,
médias e confronto direto são calculados dos resultados da janela
(-45/+14 dias); sem histórico, `homeStats`/`awayStats` vão `null` (o front
esconde forma e médias) — nunca número inventado.

## 1. football-data.org (primária, chave gratuita)

- Chave gratuita por cadastro, header `X-Auth-Token` **só na função**
  (variável `FOOTBALL_DATA_API_KEY` no Netlify).
- Limite gratuito: **10 requisições/minuto**, placares **atrasados**.
- Cobertura gratuita: 12 competições — Brasileirão Série A (BSA), Premier
  League (PL), Championship (ELC), La Liga (PD), Bundesliga (BL1), Serie A
  Itália (SA), Ligue 1 (FL1), Eredivisie (DED), Primeira Liga (PPL),
  Champions League (CL), **Euro (EC)** e **Copa do Mundo (WC)**.
  O padrão da função também pede **CLI (Libertadores)**; se a conta não
  liberar esse código e a consulta inteira falhar, a função repete a busca
  só com as 12 do gratuito. Fora do gratuito: Série B e Copa do Brasil.
- Endpoints: `/v4/matches` (janela em blocos de 10 dias) e
  `/v4/competitions/{código}/standings`.
- **Não fornece no gratuito:** xG, escanteios/posse/chutes/cartões,
  escalações/artilheiros, placar ao vivo sem atraso.
- Termos: atribuição obrigatória e visível — "Football data provided by the
  Football-Data.org API" (vai no `sourceLabel` e em `attributions`);
  escudos pertencem aos clubes.

## 2. OpenLigaDB (sem chave, sempre ligada)

- `https://api.openligadb.de`, leitura **sem cadastro nem chave**, dados da
  comunidade sob **licença ODbL** (uso livre com crédito; crédito vai no
  `sourceLabel`/`attributions`). Sem cota publicada; a função usa cache de
  15 min e 5 chamadas por atualização.
- Ligas ligadas: **2. Bundesliga (bl2), 3. Liga (bl3), DFB-Pokal (dfb),
  Europa League (uel\<ano\>) e Conference League (uecl\<ano\>)**.
  Bundesliga e Champions ficam de fora porque o football-data.org já cobre.
  Sobrescrevível com `OPENLIGADB_LEAGUES`. A Áustria (öbl/BLÖ) retornou
  temporada vazia no teste de 20/12/2026 e ficou de fora.
- Endpoints: `/getmatchdata/{atalho}/{temporada}` (temporada inteira;
  filtramos a janela) e `/getbltable/{atalho}/{temporada}` (tabela só para
  bl2/bl3; copa e europeias não têm tabela única, então a ausência é
  honesta: `standings: []`).
- Medido em 20/12/2026: **212 jogos na janela** (54 da 2. Bundesliga, 60 da
  3. Liga, 8 da DFB-Pokal, 36 da Europa League, 54 da Conference) e
  **6 jogos no dia** (3 + 3 nas ligas alemãs). Escudos vêm de imgur e
  Wikimedia e passam pelo proxy de escudos.

## 3. Football Charts (chave gratuita de uso pessoal — pendente)

- `https://api.football-charts.com/api/v1`, 98 ligas. Sem chave: 25
  req/dia por IP. **Chave gratuita: 200 req/dia** (100 até confirmar o
  e-mail), uso pessoal, crédito obrigatório "Data by football-charts.com"
  (já vai em `attributions` quando a fonte responde).
- **Passo exato para ligar:** cadastrar o e-mail em
  https://www.football-charts.com/developers, confirmar pelo link recebido,
  copiar a chave `fc_...` e criar no Netlify a variável
  `FOOTBALLCHARTS_API_KEY` com esse valor. Sem a variável, a fonte fica
  desligada (a função não usa o modo sem chave em produção: 25/dia num IP
  compartilhado do Netlify estouraria e o dado sumiria sem aviso).
- Ligas ligadas com a chave: **Brasileirão Série B (brazil2), MLS (usa1),
  League One (eng1), LaLiga 2 (spain2), Serie B Itália (italy2) e Ligue 2
  (france2)** — sobrescrevível com `FOOTBALLCHARTS_LEAGUES`. Cada liga custa
  2 chamadas (resultados + próximos jogos) por atualização, com subcache de
  2h na função: no máximo ~144 chamadas/dia, dentro das 200.
- Endpoints: `/leagues/{código}/results/?season=`, `/fixtures/` e
  `/table/?season=`. A resposta de próximos jogos e de tabela traz campos
  de modelo; a função **descarta todos** e só repassa jogo, placar e tabela
  descritiva. Times sem escudo nesta fonte (sigla no front).
- Medido sem chave em 20/12/2026 (teste): Série B 2026 encerrada em 28/11,
  com **23 resultados na janela** de -45 dias e tabela completa de 20 times;
  nenhum jogo da Série B no dia (temporada acabou).

## 4. TheSportsDB (só com chave premium — pendente)

- Chave gratuita atual é `123` (a antiga `3` não é mais a documentada),
  30 req/min, mas os **termos limitam o uso gratuito a desenvolvimento e
  teste** e os tetos por chamada inviabilizam produção. Medido em
  20/12/2026 com a chave gratuita: `eventsday` = **3 jogos** no dia inteiro,
  `eventspastleague` = **1 jogo**, `eventsseason` = **15 primeiros jogos da
  temporada** (inútil para a janela atual), tabela = 5 linhas, e a chave
  compartilhada ainda respondeu **429** após ~18 chamadas. Por isso a fonte
  **não** é ligada com a chave gratuita no site público.
- **Passo exato para ligar:** assinar o Premium em https://www.thesportsdb.com
  (página de upgrade/Patreon), pegar a chave no perfil e criar no Netlify a
  variável `THESPORTSDB_API_KEY`. Com ela entram **Série B (4404), Copa do
  Brasil (4725), Libertadores (4501), Sudamericana (4724), Argentina (4406)
  e MLS (4346)** via `lookupleague` + `eventsseason` (temporada atual da
  fonte) e `lookuptable` para a tabela. Atribuição não é exigida pelos
  termos, mas creditamos mesmo assim. Escudos (r2.thesportsdb.com) passam
  pelo proxy; a licença de cada arte segue os termos deles.

## Proxy de escudos (`netlify/functions/crest.mjs`)

Escudos direto do CDN de origem falhavam no celular: o service worker
intercepta GET cross-origin e, numa falha de rede, devolve o HTML do app no
lugar da imagem; a resposta opaca também nunca entra em cache. O proxy serve
pela mesma origem (o service worker ignora `/.netlify/`), com
`Cache-Control: public, max-age=604800, immutable`.

Allowlist fechada, sem URL livre (anti-SSRF), só GET, erro genérico:

| Chamada | Origem |
|---|---|
| `/.netlify/functions/crest?id=1776` | `crests.football-data.org/1776.png` (404 → tenta `.svg`) |
| `/.netlify/functions/crest?src=sdb&file=abc123.png` | `r2.thesportsdb.com/images/media/team/badge/abc123.png` |
| `/.netlify/functions/crest?src=wiki&file=wikipedia/commons/9/9d/X.svg` | `upload.wikimedia.org/wikipedia/commons/9/9d/X.svg` |
| `/.netlify/functions/crest?src=imgur&file=AbC1234.png` | `i.imgur.com/AbC1234.png` |

Redirecionamentos são seguidos manualmente (máx. 3) e cada destino precisa
continuar na allowlist; content-type precisa ser imagem; teto de 2 MB.
Testado em 20/12/2026: id 1776 → 200 PNG; id inexistente → 404; traversal e
formatos inválidos → 400; sdb/wiki/imgur → 200.

No payload, cada time traz `crest` (URL https original, contrato antigo) e
`crestProxy` (caminho same-origin ou `null`). **O front deve preferir
`crestProxy`** e só cair para `crest`/sigla se a imagem falhar.

## Contrato e IDs de liga

- IDs do football-data.org continuam os códigos (`BSA`, `PL`, ...). Ligas
  novas têm prefixo da fonte: `OLDB-bl2`, `FC-brazil2`, `SDB-4404` — o
  endpoint de tabela (`resource=standings&league=...`) roteia pelo prefixo
  e devolve 400 para liga desconhecida, `standings: []` quando a fonte não
  tem tabela para aquela liga.
- Campos opcionais novos: `match.source`, `team.crestProxy`,
  `attributions: [{source, label, url}]`, `sources: [{id, ok, configured,
  matches}]`, `updatedAt` (alias de `generatedAt`) e `stale` quando a cópia
  servida é a última boa. `source` vira a lista de fontes ativas separada
  por `+` (ex.: `football-data+openligadb`); `source` continua `"demo"` só
  nos dados de demonstração.

## Alternativas avaliadas e não integradas

| Fonte | Gratuito | Por que não |
|---|---|---|
| API-Football (API-Sports) | 100 req/dia, chave por cadastro | Plano gratuito só tem temporadas antigas; temporada atual é paga. |
| API-Futebol (api-futebol.com.br) | Plano gratuito limitado, token por cadastro | Cobre Série A/B e Copa do Brasil; fica como candidata se um dia houver cadastro — variável seria `API_FUTEBOL_KEY`, header `Authorization: Bearer`. Não integrada sem a chave. |
| API Ninjas (football) | 3.000 chamadas/mês, chave por cadastro | Gratuito é só avaliação/demo, sem uso comercial e sem cache — incompatível com o site público. |
| ESPN (não-oficial) | Sem chave | Sem programa de desenvolvedor; termos proíbem extração automatizada. Não usar. |
| OpenFootball / football-data.co.uk | Arquivos abertos | Atualização irregular / licença restritiva para uso público. Não usar. |

## Cache e cota

Resposta combinada em memória por 15 min + `s-maxage=900,
stale-while-revalidate=3600` na CDN do Netlify; Football Charts com
subcache de 2h por causa da cota diária. Visitantes nunca chamam as APIs
direto. Sem nenhuma fonte respondendo (e sem cópia boa anterior), a função
responde 502/503 e o front mostra a demonstração rotulada.
