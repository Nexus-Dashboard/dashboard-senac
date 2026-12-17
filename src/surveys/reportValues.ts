// O que os relatórios publicam e a regra geral de arredondamento não reproduz,
// conforme as auditorias. Diferenças que elas não citam seguem a base.
//
// Cada item vale SÓ no recorte exato em que está (sem filtro): "brasil", a região
// (slug de lib/geo.ts) ou a UF. Se a base ou os pesos mudarem, revise esta lista.

export interface ReportCut {
  /** coluna -> código -> proporção publicada */
  shares?: Record<string, Record<number, number>>
  /**
   * Colunas em que o total somado é o valor direto da base, e não a soma das parcelas
   * arredondadas: é o que o PDF destes estados traz e a auditoria mandou manter.
   */
  directNets?: string[]
  /** Indicador de Reputação & Imagem (0 a 100) */
  index?: number
  /** NPS = promotores − detratores, os dois já arredondados (72% − 9% = 63, e não 62,8) */
  npsByGroup?: boolean
  /** NPS publicado, quando nenhuma regra de arredondamento o reproduz */
  nps?: number
}

// pesquisa -> recorte -> ajustes
export const REPORT_VALUES: Record<string, Record<string, ReportCut>> = {
  "senac-populacao": {
    // Top of mind, SESI: slide 1%, base 1,61% (auditoria da População, item 02)
    brasil: { shares: { T_P1_1_CAT: { 16: 0.01 } } },
    // Top of mind, NS/NR: base 28,58%. As 14 barras somavam 102%
    AM: { shares: { T_P1_1_CAT: { 8: 0.28 } } },
    // Peso do certificado, "faz alguma diferença": base 8,06% (total pedido: 89%)
    MA: { shares: { P17: { 2: 0.09 } } },
    // Conhecimento, Senac "conhece bem": slides 32 e 33 trazem 15%, base 15,53%
    TO: { shares: { P3_1: { 2: 0.15 } } },
    // Indicador de RO, PB e RS: slide 130. A planilha Google guarda os pesos com 2 casas
    // e dá 75,74, 74,24 e 72,56; com os pesos originais, 75,77, 74,25 e 72,55 (72,548)
    RO: { index: 75.8 },
    PB: { index: 74.3 },
    RS: { index: 72.5, directNets: ["P4_1", "P6_1", "P11", "P18"] },
    PR: { directNets: ["P6_1"] },
    RJ: { directNets: ["P22"] },
  },
  "senac-empresarios": {
    // Os ajustes por UF só aparecem se a pesquisa voltar a abrir por estado (geoLevel em empresarios.ts)
    brasil: {
      shares: {
        // Conhecimento, Senai "não conhece nada": slide 2%, base 1,497%
        P3_2: { 5: 0.02 },
        // Conhecimento, Sebrae "conhece muito bem": slide 27%. Dá 26,496% aqui porque a
        // planilha Google guarda os pesos com 2 casas; com os pesos originais, 26,501%.
        // Sem isto, a soma das parcelas levaria o alto conhecimento de 66% (igual ao slide) a 65%
        P3_3: { 1: 0.27 },
        // Conhecimento, Descomplica NS/NR: slide 1%, base 1,56%
        P3_6: { 6: 0.01 },
      },
    },
    // Slides 132 (indicador) e 140 (NPS). Base: NPS 68,55 e 61,62; indicador 87,59
    nordeste: { nps: 68.6 },
    "centro-oeste": { nps: 62.0, index: 87.7 },
    sudeste: {
      shares: {
        // Confiança: slides 81, 83 e 87. Base: 71,46%, 26,48% e 33,52%
        P4_1: { 1: 0.72 },
        P4_3: { 2: 0.27 },
        P4_7: { 6: 0.33 },
        // Pesquisa aplicada, "não conhece e não tem interesse": slide 163, base 45,51%
        P20_9: { 4: 0.45 },
      },
    },
    RO: { npsByGroup: true },
    PA: { npsByGroup: true },
    AM: { npsByGroup: true },
    MG: { npsByGroup: true },
    MA: { npsByGroup: true },
    CE: { npsByGroup: true },
    AL: { npsByGroup: true },
    TO: { npsByGroup: true },
    RN: { npsByGroup: true },
    PB: { npsByGroup: true },
    DF: { npsByGroup: true },
    MS: { npsByGroup: true },
    MT: { npsByGroup: true },
    PR: { directNets: ["P3_1"] },
    RJ: { directNets: ["P4_1", "P10_1", "P10_4"] },
  },
}
