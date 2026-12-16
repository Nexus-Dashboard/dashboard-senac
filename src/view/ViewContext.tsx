import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { seesAllData, useAuth } from "../lib/auth/AuthContext"
import type { ScopeKey } from "../data/engine"
import type { RegionSlug } from "../lib/geo"
import { BRAND } from "../lib/brand"

export type SurveyId = "populacao" | "empresarios"
/** pesquisas com coluna de público: público fixo (código) ou comparação de todos */
export type AudienceMode = "compare" | number
/** filtros por pesquisa: id do filtro -> chaves selecionadas (código ou grupo) */
export type FilterState = Record<string, string[]>

interface ViewState {
  scope: ScopeKey
  compare: boolean
  audience: AudienceMode
  filters: Record<SurveyId, FilterState>
}

interface ViewContextValue extends ViewState {
  ownUF: string | null
  ownRegion: RegionSlug | null
  /** todos os estados e regiões (admin e acesso geral) */
  seesAll: boolean
  setScope: (scope: ScopeKey) => void
  setCompare: (compare: boolean) => void
  setAudience: (audience: AudienceMode) => void
  setFilters: (survey: SurveyId, filters: FilterState) => void
}

const ViewContext = createContext<ViewContextValue | null>(null)

const STORAGE_PREFIX = `${BRAND.storagePrefix}.view.`

export function ViewProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const seesAll = seesAllData(session)
  const ownUF = seesAll ? null : session?.user.uf ?? null
  const ownRegion = (seesAll ? null : (session?.user.region as RegionSlug | null)) ?? null
  const storageKey = STORAGE_PREFIX + (session?.user.id ?? "anon")

  const initial = useMemo<ViewState>(() => {
    const fallback: ViewState = {
      scope: ownUF ? { kind: "uf", uf: ownUF } : { kind: "brasil" },
      compare: false,
      audience: "compare",
      filters: { populacao: {}, empresarios: {} },
    }
    try {
      const stored = sessionStorage.getItem(storageKey)
      if (!stored) return fallback
      const parsed = JSON.parse(stored) as ViewState
      // Nunca confiar num escopo guardado fora do permitido
      if (!seesAll && !allowedForState(parsed.scope, ownUF, ownRegion)) return fallback
      return { ...fallback, ...parsed }
    } catch {
      return fallback
    }
  }, [storageKey, seesAll, ownUF, ownRegion])

  const [state, setState] = useState<ViewState>(initial)
  useEffect(() => setState(initial), [initial])

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(state))
    } catch {
      // storage indisponível: estado fica só em memória
    }
  }, [state, storageKey])

  const setScope = useCallback(
    (scope: ScopeKey) => {
      if (!seesAll && !allowedForState(scope, ownUF, ownRegion)) return
      setState((current) => ({ ...current, scope }))
    },
    [seesAll, ownUF, ownRegion],
  )

  const value = useMemo<ViewContextValue>(
    () => ({
      ...state,
      ownUF,
      ownRegion,
      seesAll,
      setScope,
      setCompare: (compare) => setState((current) => ({ ...current, compare })),
      setAudience: (audience) => setState((current) => ({ ...current, audience })),
      setFilters: (survey, filters) =>
        setState((current) => ({ ...current, filters: { ...current.filters, [survey]: filters } })),
    }),
    [state, ownUF, ownRegion, seesAll, setScope],
  )

  return <ViewContext.Provider value={value}>{children}</ViewContext.Provider>
}

function allowedForState(scope: ScopeKey, uf: string | null, region: RegionSlug | null) {
  if (scope.kind === "brasil") return true
  if (scope.kind === "region") return scope.region === region
  return scope.uf === uf
}

export function useView() {
  const context = useContext(ViewContext)
  if (!context) throw new Error("useView precisa estar dentro de <ViewProvider>")
  return context
}
