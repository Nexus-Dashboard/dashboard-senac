// Cálculos ponderados sobre o Dataset. Regras validadas contra os relatórios:
//  - todo resultado é ponderado (peso da pesquisa);
//  - a base exclui o código 0 (em branco = pergunta não feita) e inclui NS/NR;
//  - indicador e dimensões = média ponderada das colunas prontas.

import type { Codes, Dataset } from "./decode"
import { UF_TO_REGION, type RegionSlug } from "../lib/geo"

export type Mask = Uint8Array

export function fullMask(n: number): Mask {
  return new Uint8Array(n).fill(1)
}

export function andMask(a: Mask, b: Mask): Mask {
  const out = new Uint8Array(a.length)
  for (let i = 0; i < a.length; i++) out[i] = a[i] & b[i]
  return out
}

export function maskFromCodes(column: Codes | undefined, accepted: Iterable<number>, n: number): Mask {
  const out = new Uint8Array(n)
  if (!column) return out
  const set = new Set(accepted)
  for (let i = 0; i < n; i++) if (set.has(column[i])) out[i] = 1
  return out
}

/** Base exibida (n) das linhas da máscara: entrevistas ou base ponderada (Dataset.count) */
export function baseCount(ds: Dataset, mask: Mask) {
  let sum = 0
  for (let i = 0; i < ds.n; i++) if (mask[i]) sum += ds.count[i]
  return Math.round(sum)
}

export function countMask(mask: Mask) {
  let count = 0
  for (let i = 0; i < mask.length; i++) count += mask[i]
  return count
}

// ---------------------------------------------------------------- escopo geográfico

export type ScopeKey = { kind: "brasil" } | { kind: "region"; region: RegionSlug } | { kind: "uf"; uf: string }

export function scopeMask(ds: Dataset, scope: ScopeKey): Mask {
  if (scope.kind === "brasil") return fullMask(ds.n)
  const out = new Uint8Array(ds.n)

  if (ds.geo) {
    // state_user: só existem o próprio estado (2) e a própria região (>= 1)
    const own = ds.scope.level === "state" ? ds.scope : null
    if (!own) return out
    if (scope.kind === "uf" && scope.uf !== own.uf) return out
    if (scope.kind === "region" && scope.region !== own.region) return out
    const min = scope.kind === "uf" ? 2 : 1
    for (let i = 0; i < ds.n; i++) if (ds.geo[i] >= min) out[i] = 1
    return out
  }

  if (ds.uf) {
    const accepted = new Set<number>()
    ds.ufValues.forEach((uf, index) => {
      if (scope.kind === "uf" ? uf === scope.uf : UF_TO_REGION[uf] === scope.region) accepted.add(index + 1)
    })
    for (let i = 0; i < ds.n; i++) if (accepted.has(ds.uf[i])) out[i] = 1
  }
  return out
}

/**
 * Recorte geográfico que a máscara cobre por inteiro: "brasil", o slug da região ou a UF.
 * Null quando há filtro ou quando as linhas não formam um desses recortes.
 */
export function exactScope(ds: Dataset, mask: Mask): string | null {
  if (isTotalSample(ds, mask)) return "brasil"
  const place = ds.uf ?? ds.geo
  if (!place) return null
  const inside = new Set<number>()
  const outside = new Set<number>()
  for (let i = 0; i < ds.n; i++) (mask[i] ? inside : outside).add(place[i])
  // algum lugar pela metade = há filtro
  if (!inside.size || inside.has(0) || [...inside].some((code) => outside.has(code))) return null

  if (ds.uf) {
    const ufOf = (code: number) => ds.ufValues[code - 1]
    const [first] = inside
    if (inside.size === 1) return ufOf(first)
    const region = UF_TO_REGION[ufOf(first)]
    const same = (code: number) => UF_TO_REGION[ufOf(code)] === region
    return [...inside].every(same) && ![...outside].some(same) ? region : null
  }

  // state_user: 2 = o próprio estado; 1 = resto da região
  if (ds.scope.level !== "state" || !inside.has(2)) return null
  return inside.has(1) ? ds.scope.region : ds.scope.uf
}

/** Região de cada linha (só para admin e national_user, que recebem a UF) */
export function regionCodes(ds: Dataset, regions: RegionSlug[]): Uint8Array | null {
  if (!ds.uf) return null
  const byIndex = ds.ufValues.map((uf) => regions.indexOf(UF_TO_REGION[uf]) + 1)
  const out = new Uint8Array(ds.n)
  for (let i = 0; i < ds.n; i++) out[i] = ds.uf[i] ? byIndex[ds.uf[i] - 1] : 0
  return out
}

// ---------------------------------------------------------------- distribuições

export interface Distribution {
  /** soma dos pesos com resposta (código != 0) */
  base: number
  /** base exibida de quem respondeu: entrevistas ou base ponderada (Dataset.count) */
  n: number
  /** peso acumulado por código */
  weights: Float64Array
}

export function distributionOf(codes: Codes | undefined, maxCode: number, ds: Dataset, mask: Mask): Distribution {
  const weights = new Float64Array(maxCode + 1)
  let base = 0
  let n = 0
  if (codes) {
    const w = ds.weight
    for (let i = 0; i < ds.n; i++) {
      if (!mask[i]) continue
      const code = codes[i]
      if (code === 0) continue
      weights[code] += w[i]
      base += w[i]
      n += ds.count[i]
    }
  }
  return { base, n: Math.round(n), weights }
}

export function distribution(ds: Dataset, column: string, mask: Mask): Distribution {
  return distributionOf(ds.codes[column], ds.maxCode[column] ?? 0, ds, mask)
}

export function share(dist: Distribution, codes: Iterable<number>) {
  if (!dist.base) return NaN
  let sum = 0
  for (const code of codes) sum += dist.weights[code] ?? 0
  return sum / dist.base
}

/** Proporção como aparece na tela, em percentual inteiro (0,5579 -> 0,56) */
export function roundShare(value: number) {
  return Math.round(value * 100) / 100
}

/** Soma de parcelas já arredondadas, como o relatório faz (55,79 + 25,71 -> 56 + 26 = 82%, não 81,50%) */
export function sumRounded(parts: number[]) {
  return roundShare(parts.reduce((sum, part) => sum + roundShare(part), 0))
}

/** Amostra inteira, sem recorte nem filtro: é o que o relatório chama de "amostra total" */
export function isTotalSample(ds: Dataset, mask: Mask) {
  return countMask(mask) === ds.n
}

export interface MultiDistribution extends Distribution {
  byMention: Float64Array[]
}

// Pergunta de múltipla menção (P15_O1/O2, P36_O1..O3): cada linha conta uma
// vez por código mencionado; base = quem respondeu a 1ª menção
export function multiDistribution(ds: Dataset, columns: string[], mask: Mask): MultiDistribution {
  const max = Math.max(0, ...columns.map((column) => ds.maxCode[column] ?? 0))
  const weights = new Float64Array(max + 1)
  const byMention = columns.map(() => new Float64Array(max + 1))
  const first = ds.codes[columns[0]]
  const seen = new Uint8Array(max + 1)
  let base = 0
  let n = 0
  if (first) {
    for (let i = 0; i < ds.n; i++) {
      if (!mask[i] || first[i] === 0) continue
      const w = ds.weight[i]
      base += w
      n += ds.count[i]
      seen.fill(0)
      columns.forEach((column, mention) => {
        const code = ds.codes[column]?.[i] ?? 0
        if (code === 0 || seen[code]) return
        seen[code] = 1
        weights[code] += w
        byMention[mention][code] += w
      })
    }
  }
  return { base, n: Math.round(n), weights, byMention }
}

export interface MeanResult {
  mean: number
  base: number
  n: number
}

// Média de escala (ex.: concordância 1-5), ignorando brancos e NS/NR
export function codeMean(ds: Dataset, column: string, mask: Mask, min = 1, max = 5): MeanResult {
  const codes = ds.codes[column]
  let sum = 0
  let base = 0
  let n = 0
  if (codes) {
    for (let i = 0; i < ds.n; i++) {
      const code = codes[i]
      if (!mask[i] || code < min || code > max) continue
      sum += code * ds.weight[i]
      base += ds.weight[i]
      n += ds.count[i]
    }
  }
  return { mean: base ? sum / base : NaN, base, n: Math.round(n) }
}

export function numMean(ds: Dataset, column: string, mask: Mask): MeanResult {
  const values = ds.nums[column]
  let sum = 0
  let base = 0
  let n = 0
  if (values) {
    for (let i = 0; i < ds.n; i++) {
      const value = values[i]
      if (!mask[i] || Number.isNaN(value)) continue
      sum += value * ds.weight[i]
      base += ds.weight[i]
      n += ds.count[i]
    }
  }
  return { mean: base ? sum / base : NaN, base, n: Math.round(n) }
}

export function fold(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toUpperCase()
}

// Resposta aberta: códigos cujo rótulo casa com o termo (sem caixa/acentos)
export function textCodesMatching(ds: Dataset, column: string, term: string) {
  const wanted = fold(term)
  const out: number[] = []
  ;(ds.texts[column] ?? []).forEach((label, index) => {
    if (fold(label) === wanted) out.push(index + 1)
  })
  return out
}

// ---------------------------------------------------------------- indicador por itens

export interface IndexResult {
  /** 0-100 */
  value: number
  dims: number[]
  base: number
  n: number
}

/**
 * Indicador de reputação a partir de itens de concordância. Cada item vale a
 * nota do seu código (4-5 -> 1; 3 -> 0,5; demais -> 0); a dimensão é a média
 * dos itens e o indicador combina as dimensões (soma ponderada) ou os itens
 * (média simples). Quem não respondeu nenhum item fica fora da base; dentro
 * dela, item em branco vale 0, como NS/NR.
 */
export function indexScores(
  ds: Dataset,
  def: { dims: { columns: string[]; weight?: number }[]; itemScores: Record<number, number>; combine: "weightedDims" | "equalItems" },
  mask: Mask,
): IndexResult {
  const dims = def.dims.map((dim) => dim.columns.map((column) => ds.codes[column]))
  const totalItems = def.dims.reduce((sum, dim) => sum + dim.columns.length, 0)
  const weights = def.dims.map((dim) => dim.weight ?? 0)
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1
  const score = (code: number) => def.itemScores[code] ?? 0

  const dimSums = new Float64Array(def.dims.length)
  let totalSum = 0
  let base = 0
  let n = 0

  for (let i = 0; i < ds.n; i++) {
    if (!mask[i]) continue
    let answered = false
    let itemSum = 0
    const rowDims: number[] = []
    for (const columns of dims) {
      let dimSum = 0
      for (const column of columns) {
        const code = column?.[i] ?? 0
        if (code !== 0) answered = true
        dimSum += score(code)
      }
      itemSum += dimSum
      rowDims.push(columns.length ? dimSum / columns.length : 0)
    }
    if (!answered) continue

    const w = ds.weight[i]
    const total =
      def.combine === "equalItems"
        ? itemSum / totalItems
        : rowDims.reduce((sum, value, index) => sum + value * weights[index], 0) / weightSum
    rowDims.forEach((value, index) => (dimSums[index] += value * w))
    totalSum += total * w
    base += w
    n += ds.count[i]
  }

  return {
    value: base ? (totalSum / base) * 100 : NaN,
    dims: Array.from(dimSums, (sum) => (base ? (sum / base) * 100 : NaN)),
    base,
    n: Math.round(n),
  }
}

// ---------------------------------------------------------------- NPS

export interface NpsResult {
  promoters: number
  passives: number
  detractors: number
  /** promotores - detratores, em pontos (-100 a 100) */
  nps: number
  base: number
  n: number
}

/**
 * Como o relatório arredonda o NPS:
 *  - "grades": soma as notas já arredondadas (amostra total: 71 - 7 = 64, e não 65,6);
 *  - "groups": arredonda promotores e detratores (72 - 9 = 63, e não 62,8);
 *  - "none": valor direto da base.
 */
export type NpsRounding = "grades" | "groups" | "none"

/** Notas 0-10 gravadas como código = nota + offset; códigos excluídos (NS/NR) ficam fora da base. */
export function npsScores(
  ds: Dataset,
  def: { column: string; offset: number; excludeCodes: number[] },
  mask: Mask,
  rounding: NpsRounding = "none",
): NpsResult {
  const codes = ds.codes[def.column]
  const excluded = new Set(def.excludeCodes)
  const grades = new Float64Array(11)
  let base = 0
  let n = 0
  if (codes) {
    for (let i = 0; i < ds.n; i++) {
      const code = codes[i]
      if (!mask[i] || code === 0 || excluded.has(code)) continue
      const w = ds.weight[i]
      grades[code - def.offset] += w
      base += w
      n += ds.count[i]
    }
  }
  const group = (from: number, to: number) => {
    if (!base) return NaN
    const parts = Array.from(grades.slice(from, to + 1), (weight) => weight / base)
    if (rounding === "grades") return sumRounded(parts)
    const sum = parts.reduce((total, part) => total + part, 0)
    return rounding === "groups" ? roundShare(sum) : sum
  }
  const promoters = group(9, 10)
  const detractors = group(0, 6)
  return { promoters, passives: group(7, 8), detractors, nps: (promoters - detractors) * 100, base, n: Math.round(n) }
}

// ---------------------------------------------------------------- múltipla resposta por coluna

/**
 * Uma coluna por opção, preenchida com o código da opção quando marcada.
 * Base = quem marcou ao menos uma opção (ou seja, quem recebeu a pergunta).
 * Retorna o peso de quem marcou cada coluna, na ordem das colunas.
 */
export function checkboxDistribution(ds: Dataset, columns: string[], mask: Mask) {
  const marked = new Float64Array(columns.length)
  const data = columns.map((column) => ds.codes[column])
  let base = 0
  let n = 0
  for (let i = 0; i < ds.n; i++) {
    if (!mask[i]) continue
    let any = false
    data.forEach((column, index) => {
      if (column && column[i] !== 0) {
        marked[index] += ds.weight[i]
        any = true
      }
    })
    if (any) {
      base += ds.weight[i]
      n += ds.count[i]
    }
  }
  return { marked, base, n: Math.round(n) }
}
