// Transforma (pergunta + séries) em linhas prontas para os gráficos.
// Toda proporção usa a base da própria série (código 0 = fora da base).

import type { Dataset } from "../../data/decode"
import {
  andMask,
  checkboxDistribution,
  codeMean,
  indexScores,
  isTotalSample,
  npsScores,
  distribution,
  exactScope,
  maskFromCodes,
  multiDistribution,
  numMean,
  regionCodes,
  roundShare,
  share,
  sumRounded,
  textCodesMatching,
  fold,
  type Mask,
} from "../../data/engine"
import { REGIONS, REGION_LABELS } from "../../lib/geo"
import { valueCodes, valueLabel, variableLabel } from "../../surveys/dictionary"
import { REPORT_VALUES, type ReportCut } from "../../surveys/reportValues"
import type {
  BreakdownDef,
  GridQuestion,
  Kpi,
  CheckboxQuestion,
  IndexQuestion,
  MeansQuestion,
  NpsQuestion,
  MultiQuestion,
  ScaleRole,
  ScoreQuestion,
  SingleQuestion,
  SurveyConfig,
  TextQuestion,
} from "../../surveys/types"
import type { Series } from "../../view/analysis"
import { filterOptions } from "../../view/analysis"
import { ROLE_COLORS } from "../charts/palette"
import type { LegendItem, StackRow, StackSegment } from "../charts/StackedBars"
import type { RankRow } from "../charts/RankBars"
import type { MeanGroup } from "../charts/MeanBars"
import type { ScoreSeries } from "../charts/ScorePanel"

const NOMINAL = ["#0E5A8A", "#3F8FCB", "#8CC3EA", "#F2A964", "#D5641B", "#6B4C9A", "#B28DD6"]

/** Ajustes do relatório que valem neste recorte (surveys/reportValues.ts) */
function reportCut(ds: Dataset, mask: Mask): ReportCut {
  const cuts = REPORT_VALUES[ds.id]
  const scope = cuts ? exactScope(ds, mask) : null
  return (scope && cuts[scope]) || {}
}

/** Proporções de uma coluna. O valor publicado no relatório tem prioridade sobre o calculado. */
function columnShares(ds: Dataset, column: string, mask: Mask) {
  const dist = distribution(ds, column, mask)
  const report = reportCut(ds, mask)
  const published = report.shares?.[column] ?? {}
  const direct = report.directNets?.includes(column)
  const of = (code: number) => (dist.base ? (published[code] ?? (dist.weights[code] ?? 0) / dist.base) : NaN)
  return {
    dist,
    of,
    /** percentual somado (ex.: muito positiva + positiva): fecha com as parcelas exibidas, salvo em directNets */
    net: (codes: number[]) => (direct ? share(dist, codes) : sumRounded(codes.map(of))),
  }
}

function reportNps(ds: Dataset, def: NpsQuestion["nps"], mask: Mask) {
  const report = reportCut(ds, mask)
  const rounding = isTotalSample(ds, mask) ? "grades" : report.npsByGroup ? "groups" : "none"
  const result = npsScores(ds, def, mask, rounding)
  return { ...result, nps: report.nps ?? result.nps }
}

function reportIndex(ds: Dataset, def: IndexQuestion["index"], mask: Mask) {
  const result = indexScores(ds, def, mask)
  return { ...result, value: reportCut(ds, mask).index ?? result.value }
}

interface ScaleSpec {
  codes: number[]
  roles: ScaleRole[]
  colors?: (string | undefined)[]
}

/** escala nominal para perguntas de ranking exibidas empilhadas (quebra por perfil) */
function nominalScale(codes: number[], residual: number[] = []): ScaleSpec {
  const main = codes.filter((code) => !residual.includes(code))
  const tail = codes.filter((code) => residual.includes(code))
  return {
    codes: [...main, ...tail],
    roles: [...main.map(() => "neu" as ScaleRole), ...tail.map(() => "ns" as ScaleRole)],
    colors: [...main.map((_, index) => NOMINAL[index % NOMINAL.length]), ...tail.map(() => undefined)],
  }
}

export function legendFor(config: SurveyConfig, column: string, scale: ScaleSpec): LegendItem[] {
  return scale.codes.map((code, index) => ({
    label: valueLabel(config.dictionary, column, code),
    color: scale.colors?.[index] ?? ROLE_COLORS[scale.roles[index]],
  }))
}

function stackRow(
  ds: Dataset,
  config: SurveyConfig,
  column: string,
  mask: Mask,
  scale: ScaleSpec,
  topCodes: number[] | undefined,
  base: Omit<StackRow, "segments" | "n" | "top">,
): StackRow {
  const { dist, of, net } = columnShares(ds, column, mask)
  const segments: StackSegment[] = scale.codes.map((code, index) => ({
    code,
    label: valueLabel(config.dictionary, column, code),
    role: scale.roles[index],
    color: scale.colors?.[index],
    value: dist.base ? of(code) : 0,
  }))
  return { ...base, segments, n: dist.n, top: topCodes ? net(topCodes) : undefined }
}

// ---------------------------------------------------------------- quebra por perfil

export interface BreakdownSegment {
  key: string
  label: string
  mask: Mask
}

export function availableBreakdowns(config: SurveyConfig, ds: Dataset, exclude?: string) {
  return config.breakdowns.filter((def) => (def.special === "region" ? Boolean(ds.uf) : def.column !== exclude))
}

export function breakdownSegments(config: SurveyConfig, ds: Dataset, def: BreakdownDef): BreakdownSegment[] {
  if (def.special === "region") {
    const regions = regionCodes(ds, REGIONS)
    if (!regions) return []
    return REGIONS.map((region, index) => ({
      key: region,
      label: REGION_LABELS[region],
      mask: maskFromCodes(regions, [index + 1], ds.n),
    }))
  }
  return filterOptions(ds, config, def).map((option) => ({
    key: option.key,
    label: option.label,
    mask: maskFromCodes(ds.codes[def.column!], option.codes, ds.n),
  }))
}

// ---------------------------------------------------------------- pergunta simples

function presentCodes(ds: Dataset, config: SurveyConfig, column: string, series: Series[], hide: number[] = []) {
  const hidden = new Set(hide)
  const known = valueCodes(config.dictionary, column)
  const present = new Set<number>()
  series.forEach((item) => {
    const dist = distribution(ds, column, item.mask)
    dist.weights.forEach((weight, code) => {
      if (code > 0 && weight > 0) present.add(code)
    })
  })
  const codes = known.length ? known.filter((code) => present.has(code)) : [...present].sort((a, b) => a - b)
  return codes.filter((code) => !hidden.has(code))
}

export function singleStack(
  question: SingleQuestion,
  config: SurveyConfig,
  ds: Dataset,
  series: Series[],
  breakdown: BreakdownSegment[] | null,
) {
  const present = presentCodes(ds, config, question.column, series, question.hideCodes)
  const scale: ScaleSpec = question.scale ?? nominalScale(present, residualCodes(config, question.column, present, question.residual))
  const multi = series.length > 1
  const rows: StackRow[] = []

  const groups = breakdown ? [{ key: "total", label: "Total", mask: null as Mask | null }, ...breakdown] : [{ key: "total", label: "", mask: null }]

  groups.forEach((group) => {
    series.forEach((item, index) => {
      const mask = group.mask ? andMask(item.mask, group.mask) : item.mask
      rows.push(
        stackRow(ds, config, question.column, mask, scale, question.topBox?.codes, {
          key: `${group.key}-${item.key}`,
          label: breakdown ? group.label : item.label,
          seriesLabel: multi && breakdown ? item.short : undefined,
          seriesColor: item.color,
          groupStart: breakdown ? index === 0 : true,
          highlight: breakdown ? group.key === "total" : false,
        }),
      )
    })
  })

  return { rows, legend: legendFor(config, question.column, scale), topLabel: question.topBox?.label }
}

// "Outros", "Nenhum", "NS/NR"... vão para o fim do ranking quando a pergunta
// não lista os residuais explicitamente
const RESIDUAL_LABEL = /^(ns\/nr|outr[oa]s?\b|nenhum|n[ãa]o sabe|n[ãa]o respondeu|prefiro n[ãa]o|recus)/i

function residualCodes(config: SurveyConfig, column: string, codes: number[], explicit?: number[]) {
  if (explicit) return explicit
  return codes.filter((code) => RESIDUAL_LABEL.test(valueLabel(config.dictionary, column, code)))
}

// Ordena pelo percentual exibido; empate fica na ordem do questionário, como no relatório
function orderCodes(codes: number[], values: Map<number, number>, sort: boolean, residual: number[] = []) {
  const main = codes.filter((code) => !residual.includes(code))
  const tail = residual.filter((code) => codes.includes(code))
  if (sort) main.sort((a, b) => roundShare(values.get(b) ?? 0) - roundShare(values.get(a) ?? 0))
  return [...main, ...tail]
}

export function singleRank(question: SingleQuestion, config: SurveyConfig, ds: Dataset, series: Series[]) {
  const codes = presentCodes(ds, config, question.column, series, question.hideCodes)
  const shares = series.map((item) => columnShares(ds, question.column, item.mask))
  const firstValues = new Map(codes.map((code) => [code, shares[0].of(code) || 0]))
  const residual = residualCodes(config, question.column, codes, question.residual)
  const ordered = orderCodes(codes, firstValues, question.sort !== false, residual)

  const rows: RankRow[] = ordered.map((code) => ({
    key: String(code),
    label: valueLabel(config.dictionary, question.column, code),
    residual: residual.includes(code),
    highlight: question.highlightCodes?.includes(code),
    values: series.map((item, index) => ({
      seriesKey: item.key,
      seriesLabel: item.label,
      color: item.color,
      value: shares[index].of(code),
      n: shares[index].dist.n,
    })),
  }))
  return { rows, bases: shares.map((item) => item.dist.n) }
}

// ---------------------------------------------------------------- grade (itens com a mesma escala)

export function gridRows(question: GridQuestion, config: SurveyConfig, ds: Dataset, series: Series[]) {
  const multi = series.length > 1
  const items = question.columns.map((column, index) => ({
    column,
    label: question.itemLabels?.[index] ?? variableLabel(config.dictionary, column),
    top: question.topBox ? columnShares(ds, column, series[0].mask).net(question.topBox.codes) : 0,
  }))
  if (question.sort) items.sort((a, b) => (Number.isFinite(b.top) ? b.top : -1) - (Number.isFinite(a.top) ? a.top : -1))

  const rows: StackRow[] = []
  items.forEach((item) => {
    series.forEach((entry, index) => {
      rows.push(
        stackRow(ds, config, item.column, entry.mask, question.scale, question.topBox?.codes, {
          key: `${item.column}-${entry.key}`,
          label: item.label,
          seriesLabel: multi ? entry.short : undefined,
          seriesColor: entry.color,
          groupStart: index === 0,
          highlight: item.column === question.highlightColumn,
        }),
      )
    })
  })

  const bases = series.map((entry) => Math.max(0, ...question.columns.map((column) => distribution(ds, column, entry.mask).n)))
  return { rows, legend: legendFor(config, question.columns[0], question.scale), topLabel: question.topBox?.label, bases }
}

// ---------------------------------------------------------------- múltipla menção

export function multiRank(question: MultiQuestion, config: SurveyConfig, ds: Dataset, series: Series[]) {
  const dists = series.map((item) => multiDistribution(ds, question.columns, item.mask))
  const hidden = new Set(question.hideCodes ?? [])
  const known = valueCodes(config.dictionary, question.columns[0])
  const codes = known.filter((code) => !hidden.has(code) && dists.some((dist) => (dist.weights[code] ?? 0) > 0))

  // O relatório só soma as parcelas arredondadas no slide da amostra total, que
  // empilha as menções; nos slides por perfil o valor vem direto da base.
  const total = series.map((item) => isTotalSample(ds, item.mask))
  const firstOnly = new Set(question.firstMentionOnly ?? [])
  const valueOf = (index: number, code: number) => {
    const { base, weights, byMention } = dists[index]
    if (!base) return NaN
    if (firstOnly.has(code)) return (byMention[0][code] ?? 0) / base
    if (question.stackedMentions && total[index]) return sumRounded(byMention.map((mention) => (mention[code] ?? 0) / base))
    return (weights[code] ?? 0) / base
  }

  const firstValues = new Map(codes.map((code) => [code, valueOf(0, code) || 0]))
  const residual = residualCodes(config, question.columns[0], codes, question.residual)
  const ordered = orderCodes(codes, firstValues, true, residual)

  const rows: RankRow[] = ordered.map((code) => ({
    key: String(code),
    label: valueLabel(config.dictionary, question.columns[0], code),
    residual: residual.includes(code),
    values: series.map((item, index) => ({
      seriesKey: item.key,
      seriesLabel: item.label,
      color: item.color,
      value: valueOf(index, code),
      n: dists[index].n,
    })),
  }))
  return { rows, bases: dists.map((dist) => dist.n) }
}

// ---------------------------------------------------------------- resposta aberta (top of mind)

export function textRank(question: TextQuestion, ds: Dataset, series: Series[], validOnly: boolean) {
  const labels = ds.texts[question.column] ?? []
  const nsCodes = new Set(question.nsTerms.flatMap((term) => textCodesMatching(ds, question.column, term)))
  const dists = series.map((item) => distribution(ds, question.column, item.mask))
  const denominators = dists.map((dist) => {
    if (!validOnly) return dist.base
    let ns = 0
    nsCodes.forEach((code) => (ns += dist.weights[code] ?? 0))
    return dist.base - ns
  })

  const codes = labels
    .map((_, index) => index + 1)
    .filter((code) => !(validOnly && nsCodes.has(code)) && dists.some((dist) => (dist.weights[code] ?? 0) > 0))
  codes.sort((a, b) => (dists[0].weights[b] ?? 0) - (dists[0].weights[a] ?? 0))

  const top = codes.filter((code) => !nsCodes.has(code)).slice(0, question.topN)
  const others = codes.filter((code) => !nsCodes.has(code) && !top.includes(code))
  const target = fold(question.highlight)

  const valueOf = (index: number, pick: number[]) => {
    const denominator = denominators[index]
    if (!denominator) return NaN
    return pick.reduce((sum, code) => sum + (dists[index].weights[code] ?? 0), 0) / denominator
  }

  const makeRow = (key: string, label: string, pick: number[], extra: Partial<RankRow> = {}): RankRow => ({
    key,
    label,
    ...extra,
    values: series.map((item, index) => ({
      seriesKey: item.key,
      seriesLabel: item.label,
      color: item.color,
      value: valueOf(index, pick),
      n: dists[index].n,
    })),
  })

  const rows: RankRow[] = top.map((code) =>
    makeRow(String(code), labels[code - 1], [code], { highlight: fold(labels[code - 1]) === target }),
  )
  if (others.length) rows.push(makeRow("outros", "Outras", others, { residual: true }))
  if (!validOnly && nsCodes.size) rows.push(makeRow("ns", "NS/NR", [...nsCodes], { residual: true }))

  return { rows, bases: dists.map((dist) => dist.n) }
}

// ---------------------------------------------------------------- médias e indicador

export function meanGroups(question: MeansQuestion, config: SurveyConfig, ds: Dataset, series: Series[]): { groups: MeanGroup[]; bases: number[] } {
  const groups = question.groups.map((group) => ({
    label: group.label,
    rows: group.columns
      .map((column) => ({
        key: column,
        label: question.itemLabels?.[column] ?? variableLabel(config.dictionary, column),
        values: series.map((item) => {
          const range = question.range ?? { minCode: 1, maxCode: 5 }
          const result = codeMean(ds, column, item.mask, range.minCode, range.maxCode)
          const mean = result.mean - (range.offset ?? 0)
          return { seriesKey: item.key, seriesLabel: item.label, color: item.color, mean, n: result.n }
        }),
      }))
      .sort((a, b) => (b.values[0].mean || 0) - (a.values[0].mean || 0)),
  }))
  const bases = series.map((_, index) => Math.max(0, ...groups.flatMap((group) => group.rows.map((row) => row.values[index].n))))
  return { groups, bases }
}

export function scoreSeries(question: ScoreQuestion, ds: Dataset, series: Series[]): ScoreSeries[] {
  return series.map((item) => {
    const total = numMean(ds, question.column, item.mask)
    return {
      key: item.key,
      label: item.label,
      color: item.color,
      value: total.mean,
      n: total.n,
      dims: question.dims.map((dim) => ({ label: dim.label, value: numMean(ds, dim.column, item.mask).mean })),
    }
  })
}

// ---------------------------------------------------------------- KPIs

export function kpiValue(kpi: Kpi, ds: Dataset, mask: Mask): { value: number; n: number } {
  const metric = kpi.metric
  if (metric.kind === "mean") {
    const result = numMean(ds, metric.column, mask)
    return { value: result.mean, n: result.n }
  }
  if (metric.kind === "index") {
    const result = reportIndex(ds, metric.index, mask)
    return { value: result.value, n: result.n }
  }
  if (metric.kind === "nps") {
    const result = reportNps(ds, metric.nps, mask)
    return { value: result.nps, n: result.n }
  }
  if (metric.kind === "text") {
    const dist = distribution(ds, metric.column, mask)
    return { value: share(dist, textCodesMatching(ds, metric.column, metric.term)), n: dist.n }
  }
  const { dist, net } = columnShares(ds, metric.column, mask)
  return { value: net(metric.codes), n: dist.n }
}

// ---------------------------------------------------------------- indicador, NPS e múltipla por coluna

export function indexSeries(question: IndexQuestion, ds: Dataset, series: Series[]): ScoreSeries[] {
  return series.map((item) => {
    const result = reportIndex(ds, question.index, item.mask)
    return {
      key: item.key,
      label: item.label,
      color: item.color,
      value: result.value,
      n: result.n,
      dims: question.index.dims.map((dim, index) => ({ label: dim.label, value: result.dims[index] })),
    }
  })
}

export function npsSeries(question: NpsQuestion, ds: Dataset, series: Series[]) {
  return series.map((item) => ({ key: item.key, label: item.label, short: item.short, color: item.color, ...reportNps(ds, question.nps, item.mask) }))
}

export function checkboxRank(question: CheckboxQuestion, config: SurveyConfig, ds: Dataset, series: Series[]) {
  const dists = series.map((item) => checkboxDistribution(ds, question.columns, item.mask))
  const residual = new Set(question.residualColumns ?? [])
  // Rótulo da opção = rótulo do código que a própria coluna grava
  const labelOf = (column: string) => {
    const codes = ds.codes[column]
    let code = 0
    if (codes) for (let i = 0; i < codes.length && !code; i++) code = codes[i]
    return code ? valueLabel(config.dictionary, column, code) : column
  }
  const rows: RankRow[] = question.columns.map((column, index) => ({
    key: column,
    label: labelOf(column),
    residual: residual.has(column),
    values: series.map((item, seriesIndex) => ({
      seriesKey: item.key,
      seriesLabel: item.label,
      color: item.color,
      value: dists[seriesIndex].base ? dists[seriesIndex].marked[index] / dists[seriesIndex].base : NaN,
      n: dists[seriesIndex].n,
    })),
  }))
  const main = rows.filter((row) => !row.residual).sort((a, b) => roundShare(b.values[0].value || 0) - roundShare(a.values[0].value || 0))
  return { rows: [...main, ...rows.filter((row) => row.residual)], bases: dists.map((dist) => dist.n) }
}
