# APIs de futebol — fontes, limites e termos (verificado em 20/12/2026)

Escopo: somente estatísticas descritivas (jogos, resultados, tabela, forma,
confronto direto, médias de gols). Nenhuma fonte de cotações é usada, e
campos de modelo de qualquer fonte são descartados na função, nunca
repassados ao front.

A função `netlify/functions/football.mjs` consulta as fontes **em paralelo**,
com timeout, cache de 15 min e **degradação graciosa**: se uma fonte cair ou
não estiver configurada, as outras seguem e a fonte caída serve a **última
cópia boa dela** (`sources[].stale: true`); se todas caírem sem cópia,
serve a última cópia boa do payload com `stale: true`. Jogos repetidos entre fontes são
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
  O padrão da função também pede **CLI (Libertadores)**; só erro de código
  fora do plano (400/403) faz a função repetir a busca com as 12 do
  gratuito. Fora do gratuito: Série B e Copa do Brasil.
- **Robustez (incidente 20/12 21:22):** num deploy sem cache a fonte caiu
  para `ok:false` (hoje foi de 31 para 6 jogos). Causa provável: 6 blocos
  de datas em rajada + repetição da janela inteira em qualquer erro =
  12 requisições no mesmo minuto, acima das 10 do plano (429 em cascata).
  Correções: fila única espaçada (≥1,1 s entre chamadas, jogos e tabelas),
  retry **só do bloco** que falhou (respeita `Retry-After`, teto 6 s),
  dois blocos seguidos falhando interrompe a busca e entrega parcial,
  429/timeout nunca repete a janela, tabela em cache de 6 h e última
  cópia boa por fonte quando ela cai. Validado por simulação: 429 no 1º
  bloco → 7 chamadas e fonte ok; 429 sempre → 4 chamadas e para; fonte
  boa e depois em 429 → serve cópia `stale` dela.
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
  15 min e 7 chamadas por atualização.
- Ligas ligadas: **2. Bundesliga (bl2), 3. Liga (bl3), DFB-Pokal (dfb),
  Frauen-Bundesliga (ffb1), Champions League Feminina (WCL), Europa League
  (uel\<ano\>) e Conference League (uecl\<ano\>)** — ffb1/WCL testadas ao
  vivo em 20/12/2026 (35 e 27 jogos na janela; WCL sem futuros carregados).
  Áustria e Suíça seguem vazias; Premier/Champions/Bundesliga/Eredivisie
  existem lá mas duplicariam o football-data.org com nomes em alemão.
  Bundesliga e Champions ficam de fora porque o football-data.org já cobre.
  Sobrescrevível com `OPENLIGADB_LEAGUES`. A Áustria (öbl/BLÖ) retornou
  temporada vazia no teste de 20/12/2026 e ficou de fora.
- Endpoints: `/getmatchdata/{atalho}/{temporada}` (temporada inteira;
  filtramos a janela) e `/getbltable/{atalho}/{temporada}` (tabela só para
  bl2/bl3/ffb1; copa e europeias não têm tabela única, então a ausência é
  honesta: `standings: []`).
- Medido em 20/12/2026: **212 jogos na janela** (54 da 2. Bundesliga, 60 da
  3. Liga, 8 da DFB-Pokal, 36 da Europa League, 54 da Conference) e
  **6 jogos no dia** (3 + 3 nas ligas alemãs). Escudos vêm de imgur e
  Wikimedia e passam pelo proxy de escudos.

## 3. Football Charts (chave gratuita de uso pessoal)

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
- Ligas ligadas com a chave (**14**): as 6 originais — Brasileirão Série B
  (brazil2), MLS (usa1), League One (eng1), LaLiga 2 (spain2), Serie B
  Itália (italy2), Ligue 2 (france2) — mais **Super Lig Turquia (turkey1),
  Jupiler Pro League Bélgica (belgium1), Premiership Escócia
  (scot-premier), Saudi Pro League (saudi1), Liga Portugal 2 (portugal2),
  J1 League Japão (japan1), Bundesliga Áustria (austria1) e Superliga
  Dinamarca (denmark1)** — sobrescrevível com `FOOTBALLCHARTS_LEAGUES`.
  Códigos confirmados no endpoint público `/leagues/` (99 ligas).
  **Argentina, México, Colômbia, Chile, Copa do Brasil, Libertadores e
  Sudamericana não existem nesta fonte** (América do Sul = só Brasil).
- **Conta de cota:** a fonte atualiza 1×/dia (~06:00 UTC), então o
  subcache é de **12 h** (2 atualizações/dia): 14 ligas × 2 chamadas
  (resultados + fixtures) × 2 = **56/dia por instância quente**, dentro
  das 200 com folga para tabelas sob demanda (cache de 12 h, no pior
  caso +28/dia = 84/dia). A folga é necessária porque o cache é em
  memória: instâncias frias/paralelas do Netlify podem repetir a busca.
  Em 20/12/2026, na estreia da fonte, a cota de 200/dia estourou ainda
  à noite (e-mail da Football Charts às 23h42 -03). A causa exata não
  foi provada; os mecanismos prováveis são a conta antiga de 112/dia
  pressupor um único cache quente e o resultado parcial expirar em
  30 min, repetindo 28 chamadas por tentativa (liga sem jogo na janela
  contava como parcial). Correção: liga vazia não conta como parcial,
  erro de temporada/configuração (400/401/403/404) espera o subcache
  normal, falha transitória tenta de novo com backoff de 2 h → 4 h →
  8 h → 12 h e 429 (cota esgotada) só tenta após a virada da
  meia-noite UTC, quando a cota renova. Falha total também agenda a
  próxima tentativa (cache negativo), servindo a cópia anterior sem
  repetir a busca a cada expiração do cache de matches.
  Fixtures cobrem só poucos dias à frente e vêm com `match_date`+`time`
  (sem `kickoff_utc`); resultados e fixtures são buscados de forma
  independente para erro de temporada não derrubar a liga.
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

## As 10 principais — garantia

Lista fixa no front (`TOP_LEAGUES` em `src/js/app.js`, travada no
validador): Brasileirão Série A (BSA), Premier League (PL), La Liga (PD),
Bundesliga (BL1), Serie A Itália (SA), Ligue 1 (FL1), Champions League
(CL), Libertadores (CLI), Copa do Mundo (WC) e Euro (EC). Elas aparecem
sempre no filtro e na busca, vêm primeiro nos grupos do dia e, sem jogo
no dia, mostram estado honesto + próximo jogo na janela. Fonte primária
de todas: football-data.org (CLI depende da liberação da conta; WC/EC só
têm jogos em ano de torneio). Reserva possível no Football Charts para
BSA/PL/PD/BL1/SA/FL1/CL (`brazil1/premier/spain1/germany1/italy1/
france1/ucl`), não ligada por padrão para não gastar cota duplicando —
a proteção no dia a dia é a última cópia boa por fonte. Libertadores,
Copa do Mundo e Euro não têm reserva gratuita conhecida.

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
subcache de 12h por causa da cota diária; tabelas com cache externo de
6 h e subcache Football Charts de 12 h; cache
com stale-on-error (cópia vencida é servida se a atualização falhar). Visitantes nunca chamam as APIs
direto. Sem nenhuma fonte respondendo (e sem cópia boa anterior), a função
responde 502/503 e o front mostra a demonstração rotulada.

## Pesquisa 20/12/2026 — GitHub, sites oficiais e placar ao vivo

### GitHub: nada legítimo supera as fontes atuais em jogos de hoje/futuros
Busca real em listas e repos (openfootball/awesome-football, football.json,
datasets históricos): datasets do GitHub são fortes em **histórico** e fracos
em hoje/futuro. Comparativo resumido (stars em 20/12/2026):

| Candidato | Volume | Atualização | Licença | Veredito |
|---|---|---|---|---|
| openfootball/football.json (1.090★) | ~13 ligas, quase tudo já coberto | 1x/dia, placar pode atrasar dias | CC0 | Redundância barata possível; ganho pequeno |
| schochastics/football-data (71★) | 1,24M jogos, 207 ligas, 1888–2023 | Parado em 2023 | ODC-By | Só H2H histórico offline |
| martj42/international_results (534★) | 50 mil jogos de seleções desde 1872 | Comunitária, atraso | CC0 | H2H de seleções offline |
| hudl/open-data StatsBomb (3.899★) | ~3.961 jogos de eventos | Releases espaçados | Pesquisa/não-comercial, sem redistribuir | Fora do escopo |
| marksixdata (0★, dez/2026) | 50 competições, só encerrados (~5/dia) | Diária declarada | CC BY 4.0 | Novo demais; monitorar |

Descartados por termos/fragilidade: open-matchday (147 competições, mas
redistribui ESPN/FotMob/Flashscore/Soccerway), soccerdata/worldfootballR
(scraping), wrappers não oficiais de Sofascore/LiveScore/Flashscore,
football-data.co.uk (termos: uso pessoal/acadêmico, sem bots/IA) e
transfermarkt-datasets (raspagem, pausado). Nenhum foi integrado.

### Sites oficiais das 10 principais: 0 feed gratuito, 10 para linkar
Nenhuma das 10 (Premier League, La Liga, Bundesliga, Serie A, Ligue 1,
CBF, Champions, Libertadores, Copa do Mundo, Euro) oferece API/feed
público licenciado gratuito nem widget oficial para terceiros — direitos
de dados são B2B (Stats Perform/Opta e congêneres). Endpoints internos
dos sites oficiais são **descartados** (termos limitam a uso
pessoal/não comercial e proíbem reprodução/base de dados/mineração).
O caminho legítimo é linkar as páginas oficiais de estatísticas na visão
da liga/time (mapa `OFFICIAL_LINKS` no front). Ressalva: os termos da
Premier League permitem link só para a home (deep-link exige aprovação),
então o Radar linka a home oficial da PL.

### Placar ao vivo legítimo (sem wrapper)
"Live wrapper" de Sofascore/LiveScore não é caminho: o Sofascore declara
oficialmente que não pode compartilhar dados via API (acordos com
fornecedores) e os termos do LiveScore restringem uso a fins privados
sem licença. Alternativas verificadas em 20/12/2026:
- **Widget oficial do Sofascore — INTEGRADO em 20/12/2026** (aprovação
  do Samuel), na seção "Ao vivo agora" da home. Termos verificados na
  página oficial (corporate.sofascore.com/widgets): "Using widgets is
  completely free and without any limitations", uso em site público
  incentivado, incorporação por iframe copiado do configurador oficial
  e marca/logo mantidos. Usamos o widget de **tabela (standings)**,
  que a página oficial diz refletir os resultados ao vivo
  imediatamente — e não o de fixtures, que exige `eventIds` fixos e
  envelhece a cada rodada. O widget Power Rankings é baseado em odds
  e segue **proibido** aqui. Ligas e ids do configurador (URLs
  conferidas com HTTP 200 em 20/12/2026, em `SOFASCORE_LEAGUES` no
  `src/js/app.js`):

  | Liga | tournament | season |
  |---|---|---|
  | Brasileirão Série A | 83 | 87678 |
  | Premier League (padrão; Brasileirão 2026 já encerrado) | 1 | 96668 |
  | La Liga | 36 | 97268 |
  | Serie A (Itália) | 33 | 95836 |
  | UEFA Champions League | 138314 | 96518 |

  Implementação: iframe sem `src` inicial, carregado só quando a seção
  se aproxima da tela (`IntersectionObserver`) ou num clique num chip
  de liga; `widgetTheme` (parâmetro oficial light/dark) acompanha o
  tema do site e troca junto; atribuição "Tabela ao vivo fornecida
  por Sofascore" e link manual sempre visíveis, com destaque se o
  quadro não carregar em ~10 s. CSP ganhou só
  `frame-src https://widgets.sofascore.com`. Privacidade/termos
  avisam do terceiro (IP/cookies só após rolar até a seção).
  **Manutenção:** o `season` id muda a cada temporada — a cada virada,
  gerar as URLs novas no configurador oficial
  (corporate.sofascore.com/widgets), conferir HTTP 200, trocar em
  `SOFASCORE_LEAGUES`, subir a versão dos assets/cache do SW e rodar
  `npm test` (o validador trava host, lazy, CSP e atribuição).
- **Highlightly**: free 100 req/dia com live (~1/min); Pro US$ 9,49/mês.
- **football-data.org**: live nas 12 competições por € 12/mês.
- **API-Football**: free só temporadas passadas (sem live atual);
  Pro US$ 16–19/mês com live a cada 15 s e Brasil completo.
- **TheSportsDB premium**: US$ 9/mês, live a cada 2 min (adaptador pronto).
