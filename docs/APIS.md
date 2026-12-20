# APIs de futebol — pesquisa e escolha (verificado em 20/12/2026)

Escopo: somente estatísticas descritivas (jogos, resultados, tabela, forma,
confronto direto, médias de gols). Nenhuma fonte de cotações foi pesquisada
para uso no site.

## Escolha: football-data.org (plano gratuito) como fonte primária

- Chave gratuita por cadastro, enviada no header `X-Auth-Token` **só pela
  função serverless** (variável `FOOTBALL_DATA_API_KEY` no Netlify).
- Limite gratuito: **10 requisições/minuto**, sem teto diário publicado;
  placares **atrasados** (duração do atraso não publicada).
- Cobertura gratuita: 12 competições, incluindo **Brasileirão Série A**,
  Premier League, Championship, La Liga, Bundesliga, Serie A (Itália),
  Ligue 1, Eredivisie, Primeira Liga, Champions League, Copa do Mundo e Euro.
  Fora do gratuito: Libertadores, Série B e Copa do Brasil.
- Endpoints usados: `/v4/matches` (janela de -45 a +14 dias, competições em
  `FOOTBALL_COMPETITIONS`) e `/v4/competitions/{código}/standings`.
  Forma, médias de gols marcados/sofridos e confronto direto são **calculados**
  dos jogos encerrados da janela — o plano gratuito não traz isso pronto.
- **Não fornece no gratuito:** xG; escanteios/posse/chutes/cartões (add-on
  pago); escalações/artilheiros (plano pago); placar ao vivo sem atraso.
  Por isso o site só mostra essas seções se a fonte um dia fornecer.
- Termos: atribuição obrigatória e visível — "Football data provided by the
  Football-Data.org API" (já exibida no banner de fonte); 1 chave por
  aplicação/domínio; escudos pertencem aos clubes.
- Confirmar após o cadastro: códigos das competições via `/v4/competitions`
  (o padrão embutido usa BSA, PL, PD, BL1, SA, FL1, DED, PPL, ELC, CL) e a
  profundidade histórica do plano gratuito.

Fontes: https://www.football-data.org/pricing ·
https://www.football-data.org/coverage ·
https://www.football-data.org/documentation/quickstart ·
https://www.football-data.org/about

## Alternativas avaliadas

| Fonte | Gratuito | Por que não é a primária |
|---|---|---|
| API-Football (API-Sports/RapidAPI) | 100 req/dia, todas as ligas | Plano gratuito só tem temporadas antigas (em 2026: 2022–2024); temporada atual é paga. Fica como opção documentada se um dia houver plano pago (tem escanteios/cartões por jogo). |
| TheSportsDB | Chave pública, 30 req/min | Free é para desenvolvimento/teste; tabela gratuita retorna só os 5 primeiros (testado com o Brasileirão); uso público contínuo pede plano pago. |
| OpenLigaDB | Sem chave, 60 req/min/IP, dados ODbL | Forte na Alemanha/Europa, mas **sem Brasileirão nem Libertadores**. Útil como fallback europeu sem chave. |
| ESPN (não-oficial) | Sem chave | Sem programa de desenvolvedor; termos proíbem extração automatizada. Não usar. |

## Cache e cota

A função guarda respostas em memória por 15 min e manda
`Cache-Control: s-maxage=900, stale-while-revalidate=3600` para a CDN do
Netlify. Visitantes nunca chamam a API direto: 1 chamada de jogos por janela
de cache + 1 por tabela de liga consultada — muito abaixo de 10/min.
Se a fonte falhar ou a chave não estiver configurada, o front mostra os
dados de demonstração **rotulados como demonstração** (times fictícios),
nunca dado inventado como se fosse real.
