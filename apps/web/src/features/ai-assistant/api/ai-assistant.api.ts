import { apiClient, apiGet, apiPost } from '@/shared/lib/api-client'

export interface AiConfig {
  enabled: boolean
  model: string
  monthlyTokenCap: number
  dailyTokenCap: number
}

export interface AiBudgetUsage {
  usedToday: number
  usedThisMonth: number
  dailyTokenCap: number
  monthlyTokenCap: number
  costTodayUsd: number
  costThisMonthUsd: number
}

export interface DraftedSaber {
  id: string
  type: 'declarativo' | 'procedimental' | 'actitudinal'
  code: string
  description: string
}

export interface DraftWeekResult {
  competenciasEspecificas: string
  indicadoresEvaluacion: string
  newSabers: DraftedSaber[]
  reusedSaberIds: string[]
  momentos: {
    anticipacion: { estrategiasDua: string; recursos: string; tecnica: string; instrumento: string }
    construccionConocimiento: { estrategiasDua: string; recursos: string; tecnica: string; instrumento: string }
    consolidacion: { estrategiasDua: string; recursos: string; tecnica: string; instrumento: string }
  }
}

/** Una actividad numerada dentro de una fase — cada una con su propio código DUA (formato CNC/TIGA). */
export interface CompetencyActivity {
  text: string
  duaCode: string
}
export interface CompetencyPhase {
  activities: CompetencyActivity[]
}
/** Fases "Inicio/Desarrollo/Cierre" (nombres finales, sin necesidad de mapeo de labels como en destrezas) — recursos y evaluación consolidados UNA vez por semana, no repetidos por fase. */
export interface CompetencyWeekMomentos {
  fases: {
    inicio?: CompetencyPhase
    desarrollo?: CompetencyPhase
    cierre?: CompetencyPhase
  }
  recursos: string[]
  recursoLink?: { title: string; url: string }
  evaluacion: {
    evidencia: string
    criterio: string
    instrumento: string
    instrumentoLink?: { title: string; url: string }
  }
}

export interface DraftCompetencyWeekResult {
  indicadoresEvaluacion: string
  newSabers: DraftedSaber[]
  reusedSaberIds: string[]
  momentos: CompetencyWeekMomentos
  generationMode: 'AI_ENHANCED' | 'AI_FALLBACK'
  validationErrors: string[]
}

export interface DraftedBlockWeek {
  weekId: string
  weekNumber: number
  result: DraftWeekResult | DraftCompetencyWeekResult
}

export interface DraftSituationBlockResult {
  weeks: DraftedBlockWeek[]
}

export interface CurriculumInterpretation {
  competencies: Array<{ code: string; description: string }>
  indicators: Array<{ code: string; description: string; competencyCode: string }>
  sabers: Array<{ code: string; description: string; type: 'declarativo' | 'procedimental' | 'actitudinal' | 'no_especificado'; competencyCode: string }>
  teacherInstructions: string[]
}

export interface DraftedProjectContribution {
  contributionId: string
  contribucion: string
  responsabilidad: string
  skillIds: string[]
  competencyIds: string[]
  newSabers: DraftedSaber[]
  reusedSaberIds: string[]
  weeks: {
    weekNumber: number
    weekProposito: string
    faseInicio: string
    faseDesarrollo: string
    faseCierre: string
    propositoPedagogico: string
    evidencias: string
  }[]
}

export interface DraftProjectResult {
  situacionReto: string
  contexto: string
  propositoComun: string
  productoFinal: string
  contributions: DraftedProjectContribution[]
}

export const aiAssistantApi = {
  getAiConfig: () => apiGet<AiConfig>('institution/ai-config'),
  getAiUsage: () => apiGet<AiBudgetUsage>('institution/ai-usage'),
  interpretCurriculumContext: (content: string) =>
    apiPost<CurriculumInterpretation>('ai-assistant/interpret-curriculum-context', { content }, { timeout: 75_000 }),

  draftWeek: (data: { situationId: string; skillIds: string[]; weekName?: string }) =>
    apiPost<DraftWeekResult>('ai-assistant/draft-week', data),

  /** Igual que draftWeek pero para el modelo por competencias (motor en dos capas: IA validada + fallback determinista). */
  // 120s: la generación con IA puede reintentar hasta 2 veces contra Anthropic
  // (validación + corrección) — el timeout default de 30s del cliente corta la
  // conexión antes de que el backend termine, aunque este sí complete bien.
  draftCompetencyWeek: (data: {
    situationId: string
    competencyIds: string[]
    weekName?: string
    weekNumber?: number
    /** Si el docente ya filtró manualmente los saberes, tienen prioridad sobre la distribución automática. */
    selectedSaberIds?: string[]
    /** Si el docente ya eligió indicadores específicos, tienen prioridad sobre "todos los indicadores de la competencia". */
    selectedIndicatorIds?: string[]
    /** 'per_saber' = una actividad por saber de la semana. 'fixed' = fixedActivitiesTotal exacto. Sin ninguno, usa la carga horaria de la materia. */
    activitiesMode?: 'per_saber' | 'fixed'
    fixedActivitiesTotal?: number
  }) => apiPost<DraftCompetencyWeekResult>('ai-assistant/draft-competency-week', data, { timeout: 120000 }),

  /** Genera en lotes de 3: cada lote se guarda antes de continuar y tiene su propio timeout. */
  draftSituationBlock: async (data: {
    situationId: string
    weeksCount: number
    expectedTotalWeeks?: number
    weeklyPeriods?: number
    skillIds?: string[]
    competencyIds?: string[]
    /** Igual que en draftCompetencyWeek — aplica a TODAS las semanas del bloque. */
    activitiesMode?: 'per_saber' | 'fixed'
    fixedActivitiesTotal?: number
    teacherContext?: {
      topic?: string
      classroomContext?: string
      curriculum?: string
      interpretedCurriculum?: string
      methodology?: string
      resources?: string
      assessment?: string
      referencePlanning?: string
    }
  }) => {
    const total = data.weeksCount
    const completed = new Map<string, DraftedBlockWeek>()
    const batchSize = 3
    const maxBatches = Math.ceil(total / batchSize) + 2
    for (let batch = 0; batch < maxBatches && completed.size < total; batch++) {
      const count = Math.min(batchSize, total - completed.size)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('planning-generation-progress', {
          detail: { completed: completed.size, from: completed.size + 1, to: Math.min(completed.size + count, total), total },
        }))
      }
      const result = await apiClient.post('ai-assistant/draft-situation-block', {
        json: { ...data, weeksCount: count, expectedTotalWeeks: total }, timeout: 180000,
      }).json<DraftSituationBlockResult>()
      for (const week of result.weeks) completed.set(week.weekId, week)
    }
    if (completed.size < total) {
      throw new Error(`Se guardaron ${completed.size} de ${total} semanas. Las semanas terminadas están seguras; vuelve a intentar para completar las pendientes.`)
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('planning-generation-progress', { detail: { completed: total, from: total, to: total, total } }))
    }
    return { weeks: [...completed.values()].sort((a, b) => a.weekNumber - b.weekNumber) }
  },

  analyzePlanningReference: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return apiClient.post('ai-assistant/planning-reference', { body: form, timeout: 130_000 }).json<{ filename: string; referenceText: string }>()
  },

  /** Genera y guarda TODO el proyecto interdisciplinario a partir de un prompt/idea breve. */
  draftProject: (data: { projectId: string; prompt?: string }) =>
    apiClient.post('ai-assistant/draft-project', { json: data, timeout: 120000 }).json<DraftProjectResult>(),

  /** Paso de revisión — resuelve, SIN guardar nada, la competencia+saberes sugeridos por grado de un bloque de materia. */
  suggestMultigradeWeek: (data: { groupId: string; subjectId: string; academicPeriodId: string; weekNumber: number }) =>
    apiClient.post('ai-assistant/suggest-multigrade-week', { json: data, timeout: 30000 }).json<SuggestedMultigradeGrade[]>(),

  /** Genera y guarda UNA experiencia común multigrado (de UNA materia) + la semana completa de cada grado participante. */
  draftMultigradeWeek: (data: {
    groupId: string
    subjectId: string
    academicPeriodId: string
    weekNumber: number
    grades?: { courseAssignmentId: string; competencyId: string; saberIds: string[] }[]
  }) => apiClient.post('ai-assistant/draft-multigrade-week', { json: data, timeout: 180000 }).json<DraftMultigradeWeekResult>(),
}

export interface SuggestedMultigradeGrade {
  courseAssignmentId: string
  gradeCode: string
  gradeLabel: string
  competencyId: string
  competencyCode: string
  competencyText: string
  sabers: { id: string; type: 'declarativo' | 'procedimental' | 'actitudinal'; code: string; description: string }[]
  saberIds: string[]
}

export interface DraftedMultigradeGrade {
  gradeCode: string
  courseAssignmentId: string
  situationId: string
  planningWeekId: string
  generationMode: 'AI_ENHANCED' | 'AI_FALLBACK'
  validationErrors: string[]
}

export interface DraftMultigradeWeekResult {
  experienceId: string
  title: string
  context: string
  commonPurpose: string
  grades: DraftedMultigradeGrade[]
}
