# Dashboard Senac · Reputação & Imagem 2026

Painel das pesquisas de Reputação & Imagem do Senac: População geral (5.549 casos) e Empresários (861 casos, base ponderada 1.000), com login individual por UF.

Mesma infraestrutura do dashboard do Sesc (`Nexus/Sesc/dashboard-sesc`).

## Como funciona

- **Login:** `/api/clients/auth/*` da API Nexus, com JWT de 8h em `sessionStorage`.
  - No primeiro acesso o usuário é obrigado a trocar a senha provisória.
  - Contas de outro cliente (ex.: `sesc-sp`) são recusadas. O admin da Nexus entra.
  - Acesso geral (`national_user`, login `senac-geral`): vê os mesmos dados, telas e filtros do admin, só do Senac e sem a gestão de acessos.
- **Dados:** vêm só de `GET /api/clients/surveys/{senac-populacao|senac-empresarios}/data`.
  - A API lê a planilha Google e aplica a máscara de escopo no servidor: o usuário estadual recebe só o marcador Brasil / sua região / seu estado.
  - Contrato em `Nexus/api/docs/CLIENT_SURVEYS.md`.
- **Recorte geográfico:** a População abre por Brasil, região e estado; os Empresários, só por Brasil e região (`geoLevel: "region"` em `src/surveys/empresarios.ts`).
  - O recorte escolhido é compartilhado: quem está em um estado na População vê a região dele nos Empresários (`scopeIn`).
- **Bases (n):** a População mostra o número de entrevistas; os Empresários, a base ponderada (total de 1.000, como no relatório: "Base: 444" = já se relacionou), configurada em `weightedBase`. Os pesos da planilha somam 998,54 e são reescalados para 1.000, o que não muda nenhum percentual (`Dataset.count`).
- **Rótulos:** `npm run dictionary` lê os dicionários do SPSS na pasta do cliente (`../Senac Dash.xlsx`, `../Senac Empresários.xlsx`) e gera `src/surveys/dictionary/*.json`.
  - Nenhuma base, relatório ou dicionário fica dentro deste repositório.
  - Itens que o dicionário não nomeia vêm do questionário, em `src/surveys/dictionary/index.ts`.
- **Cálculos:** `src/data/engine.ts`. Tudo ponderado (`weights.rf` / `weights`); a base exclui brancos e inclui NS/NR.
  - **Indicador da População:** 19 atributos (4–5 = 1; 3 = 0,5) em 6 dimensões, somadas com os pesos de importância dos temas (.103 / .151 / .125 / .168 / .118 / .335).
  - **Indicador dos Empresários:** média simples dos 19 atributos.
  - **Arredondamento (igual ao relatório):** percentual somado = soma das parcelas já arredondadas (56% + 26% = 82%, e não 81,50%). Vale para os KPIs e para a coluna de destaque das escalas (`columnShares`), em qualquer recorte.
    - Temas (P13.1 / P11.1): a soma das menções arredondadas vale só na amostra total; nos recortes o relatório usa o valor direto da base. Na P11.1, "Nenhum" e NS/NR contam só a 1ª menção.
    - P27, P29 e P33: valor direto da base, como nos slides.
    - Ranking: ordena pelo percentual exibido; empate fica na ordem do questionário.
    - Excel: grava o percentual inteiro, para o `=SOMA` fechar com os slides.
    - Ajustes por recorte: `src/surveys/reportValues.ts` lista o que as auditorias fixaram e a regra geral não reproduz, no Brasil, na região ou na UF. Cada item vale só no recorte exato, sem filtro (`exactScope`). Se a base mudar, revise essa lista.
      - `shares`: células em que o relatório traz 1 p.p. a mais ou a menos do que a base (ex.: SESI no top of mind, 1% no slide e 1,61% na base).
      - `directNets`: totais de RS, PR e RJ que ficam com o valor do PDF do estado mesmo sem fechar com as parcelas (RS, imagem do Senac: 57% + 24%, total 82%). Decisão da auditoria dos estados, não é erro.
      - `index` e `nps`: valores publicados que nenhuma regra reproduz (Indicador de RO, PB e RS na População; NPS do Nordeste e do Centro-Oeste e Indicador do Centro-Oeste nos Empresários).
  - **NPS:** 64 na amostra total, como no relatório, que soma as notas já arredondadas (71 − 7); sem esse arredondamento daria 65,6. Nos 13 estados com `npsByGroup` (auditoria dos estados), promotores e detratores são arredondados antes da conta (72 − 9 = 63). Nos demais recortes, valor direto da base.
  - Validados contra o relatório: 76,2 (com todos os estados e regiões), 88,4 (com dimensões e portes) e NPS por segmento.
- **Perguntas e seções:** `src/surveys/populacao.ts` e `src/surveys/empresarios.ts`.
- **Marca:** `src/lib/brand.ts`, `tailwind.config.js` e `src/components/charts/palette.ts`.

## Rodar localmente

```bash
npm install
cp .env.example .env.local   # ajuste VITE_API_URL
npm run dev                  # http://localhost:5174
```

Em modo dev, a tela de troca de senha tem o botão "Pular (apenas dev)", para navegar sem gravar senha nas contas reais. Ele não existe no build de produção.

## Publicar (Vercel)

- Build: `npm run build`. Saída: `dist/`.
- Variável: `VITE_API_URL=https://api-nexus-dashboard.vercel.app`.
- `vercel.json` traz o rewrite de SPA e os headers de segurança.
