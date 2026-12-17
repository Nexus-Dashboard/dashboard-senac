// Valores publicados no relatório que a base não reproduz, mantidos por causa das
// auditorias de arredondamento. Diferenças que elas não citam seguem a base.
//
// Valem SÓ na amostra total (sem recorte nem filtro); em qualquer recorte o
// valor vem da base. Se a base ou os pesos mudarem, revise esta lista.
//
// pesquisa -> coluna -> código -> proporção publicada
export const REPORT_VALUES: Record<string, Record<string, Record<number, number>>> = {
  "senac-populacao": {
    // Top of mind, SESI: slide 1%, base 1,61% (auditoria da População, item 02)
    T_P1_1_CAT: { 16: 0.01 },
  },
  "senac-empresarios": {
    // Conhecimento, Sebrae "conhece muito bem": slide 27%. Dá 26,496% aqui porque a
    // planilha Google guarda os pesos com 2 casas; com os pesos originais, 26,501%.
    // Sem isto, a soma das parcelas levaria o alto conhecimento de 66% (igual ao slide) a 65%
    P3_3: { 1: 0.27 },
  },
}
