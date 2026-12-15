import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, FileCheck2, Sparkles, GripVertical, Plus, Trash2, Search, Pencil, Upload } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Badge } from '@/shared/components/ui/badge'
import { Card } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { Label } from '@/shared/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { getErrorMessage } from '@/shared/lib/utils'
import { usePeriods } from '@/features/academic/hooks/useAcademic'
import { useAiEnabled, useAnalyzePlanningReference, useDraftSituationBlock, useInterpretCurriculumContext } from '@/features/ai-assistant/hooks/useAiAssistant'
import { useSuggestDistribution, useConfirmDistribution } from '../hooks/usePlanning'
import { CompetencyAndSaberSelector } from './CompetencyAndSaberSelector'
import { useCompetenciesForSubject } from '@/features/competency-curriculum/hooks/useCompetencyCurriculum'
import { competencyCurriculumApi, type Competency } from '@/features/competency-curriculum/api/competency-curriculum.api'
import type { SuggestedWeekDistribution } from '../api/planning.api'

interface DistributionWizardProps {
  courseAssignmentId: string
  academicYearId: string
  subjectId: string | undefined
  subnivel: string | undefined
  /** Level.code real (ej. "6B") — filtra los saberes al reemplazar competencia por granularidad TIGA (ver CompetencySaber.gradeCodes). */
  gradeCode: string | undefined
}

interface EditableWeek {
  weekNumber: number
  competencyIds: string[]
  saberIds: string[]
  /** Vacío (por defecto) = se derivan automáticamente todos los indicadores de las competencias al confirmar. */
  indicatorIds: string[]
}

const CLASSROOM_CONTEXT_EXAMPLE = `Planifica como docente de sexto de Educación General Básica de la Escuela Panamá, de la ciudad de Cuenca, Ecuador. La institución es fiscal. Algunos estudiantes aprenden rápidamente y otros necesitan más tiempo. Contamos con un televisor.

Utiliza la estrategia activa de aula invertida. Cada semana tiene 3 periodos de clase de 40 minutos. La planificación debe organizarse en tres momentos: 2 actividades de anticipación, 5 actividades de construcción y 2 actividades de consolidación.

En cada actividad escribe únicamente el código DUA correspondiente del catálogo oficial, por ejemplo: II.5.1. No escribas el nombre del principio, no lo expliques y no uses colores. Redacta las actividades con el verbo sustantivado.

Trabajamos con currículo por competencias. Usa la competencia específica, los indicadores y los saberes proporcionados para Estudios Sociales y centra la planificación especialmente en los saberes procedimentales. Incluye los recursos, la técnica y el instrumento de evaluación.`

let weekKeySeq = 0
function nextWeekKey() {
  return `w-${++weekKeySeq}`
}

/**
 * Reemplaza la creación manual de "situación de aprendizaje" — el docente ya
 * eligió materia+grado (CourseAssignment). Aquí elige el periodo y cuántas
 * semanas dura, ve la sugerencia automática ya PRE-CARGADA en una tabla
 * editable (nunca un preview de solo lectura aparte), y desde ahí puede
 * libremente agregar/quitar competencias por semana, tildar/destildar
 * saberes, y agregar o quitar semanas sueltas — solo al confirmar se genera
 * el resto de la planificación (actividades, recursos, evaluación).
 */
export function DistributionWizard({ courseAssignmentId, academicYearId, subjectId, subnivel, gradeCode }: DistributionWizardProps) {
  const navigate = useNavigate()
  const aiEnabled = useAiEnabled()
  const { data: periods = [] } = usePeriods(academicYearId)
  const suggestDistribution = useSuggestDistribution()
  const confirmDistribution = useConfirmDistribution()
  const draftBlock = useDraftSituationBlock()
  const interpretCurriculum = useInterpretCurriculumContext()
  const analyzeReference = useAnalyzePlanningReference()
  const referenceInput = React.useRef<HTMLInputElement>(null)

  const [academicPeriodId, setAcademicPeriodId] = React.useState('')
  const [weeksCount, setWeeksCount] = React.useState('')
  const [weeklyPeriods, setWeeklyPeriods] = React.useState('')
  const [coverageWarning, setCoverageWarning] = React.useState<string | undefined>()
  const [weeksCountWarning, setWeeksCountWarning] = React.useState<string | undefined>()
  const [weeks, setWeeks] = React.useState<(EditableWeek & { key: string })[] | null>(null)
  // Mapa id->code de competencias — se completa con el banco (para las que el
  // docente agregue a mano) y con lo que ya trae la sugerencia (disponible
  // antes de que el banco cargue, para el resumen colapsado de cada semana).
  const [competencyCodes, setCompetencyCodes] = React.useState<Record<string, string>>({})
  const [teacherContext, setTeacherContext] = React.useState({
    topic: '', classroomContext: '', curriculum: '', interpretedCurriculum: '', methodology: '', resources: '', assessment: '', referencePlanning: '',
  })
  const [referenceFilename, setReferenceFilename] = React.useState('')
  const [curriculumRecognition, setCurriculumRecognition] = React.useState<string | null>(null)
  const [curriculumDistributed, setCurriculumDistributed] = React.useState(false)
  const [generationProgress, setGenerationProgress] = React.useState<string | null>(null)
  const [generationError, setGenerationError] = React.useState<string | null>(null)
  React.useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ completed: number; from: number; to: number; total: number }>).detail
      setGenerationProgress(detail.completed >= detail.total ? null : `Generando semanas ${detail.from}–${detail.to} de ${detail.total}…`)
    }
    window.addEventListener('planning-generation-progress', listener)
    return () => window.removeEventListener('planning-generation-progress', listener)
  }, [])
  const { data: competencyBank = [] } = useCompetenciesForSubject(subjectId, subnivel)
  React.useEffect(() => {
    if (competencyBank.length === 0) return
    setCompetencyCodes((prev) => {
      const next = { ...prev }
      for (const c of competencyBank) next[c.id] = c.code
      return next
    })
  }, [competencyBank])

  const selectedPeriod = periods.find((p) => p.id === academicPeriodId)

  const handlePeriodChange = (id: string) => {
    setAcademicPeriodId(id)
    setWeeks(null)
    if (!weeksCount) {
      suggestDistribution.mutate(
        { courseAssignmentId, academicPeriodId: id, weeksCount: 6 },
        { onSuccess: (result) => setWeeksCount(String(result.calendarWeeks)) },
      )
    }
  }

  const applySuggestion = async (suggested: SuggestedWeekDistribution[]) => {
    const competencyIds = [...new Set(suggested.flatMap((week) => week.competencies.map((item) => item.competencyId)))]
    const officialSabers = new Map(await Promise.all(competencyIds.map(async (competencyId) => [
      competencyId,
      await competencyCurriculumApi.listSaberesForCompetency(competencyId, gradeCode),
    ] as const)))
    const next = suggested.map((w) => ({
      key: nextWeekKey(),
      weekNumber: w.weekNumber,
      competencyIds: w.competencies.map((c) => c.competencyId),
      saberIds: [...new Set(w.competencies.flatMap((c) => (
        c.saberIds.length > 0 ? c.saberIds : (officialSabers.get(c.competencyId) ?? []).map((saber) => saber.id)
      )))],
      indicatorIds: [],
    }))
    setWeeks(next)
    setCurriculumDistributed(next.length > 0)
    setCompetencyCodes((prev) => {
      const codes = { ...prev }
      for (const w of suggested) for (const c of w.competencies) codes[c.competencyId] = c.competencyCode
      return codes
    })
  }

  const handleSuggest = () => {
    const count = Number(weeksCount)
    if (!academicPeriodId || !count || count < 2) return
    suggestDistribution.mutate(
      { courseAssignmentId, academicPeriodId, weeksCount: count },
      {
        onSuccess: (result) => {
          void applySuggestion(result.weeks)
          setCoverageWarning(result.coverageWarning)
          setWeeksCountWarning(result.weeksCountWarning)
        },
      },
    )
  }

  const handleRecognizeCurriculum = () => {
    const content = teacherContext.curriculum.trim()
    const count = Number(weeksCount)
    if (!content || !count || count < 2) return
    interpretCurriculum.mutate(content, {
      onSuccess: async (result) => {
        setTeacherContext((current) => ({ ...current, interpretedCurriculum: JSON.stringify(result) }))
        const normalizeCode = (code: string) => code.trim().replace(/[.;:,]+$/, '').toUpperCase()
        const recognizedCodes = new Set(result.competencies.map((item) => normalizeCode(item.code)))
        const matched = competencyBank.filter((item) => recognizedCodes.has(normalizeCode(item.code)))
        const matchedIds = new Set(matched.map((item) => item.id))
        const saberBanks = await Promise.all(matched.map(async (competency) => ({
          competency,
          sabers: await competencyCurriculumApi.listSaberesForCompetency(competency.id, gradeCode),
        })))
        const recognizedSaberCodes = new Set(result.sabers.map((item) => normalizeCode(item.code)))
        const matchedSabersByCompetency = new Map(saberBanks.map(({ competency, sabers }) => {
          const recognized = sabers.filter((saber) => recognizedSaberCodes.has(normalizeCode(saber.code)))
          return [competency.id, recognized.length > 0 ? recognized : sabers] as const
        }))
        const next: Array<EditableWeek & { key: string }> = Array.from({ length: count }, (_, index) => {
          const assigned = matched.filter((_, competencyIndex) => competencyIndex % count === index)
          const effective = assigned.length > 0 ? assigned : matched.length > 0 ? [matched[index % matched.length]] : []
          const indicatorCodes = new Set(
            result.indicators
              .filter((indicator) => effective.some((competency) => normalizeCode(competency.code) === normalizeCode(indicator.competencyCode)))
              .map((indicator) => normalizeCode(indicator.code)),
          )
          return {
            key: nextWeekKey(), weekNumber: index + 1,
            competencyIds: effective.map((item) => item.id),
            saberIds: [],
            indicatorIds: effective.flatMap((item) => (item.indicators ?? []).filter((indicator) => indicatorCodes.has(normalizeCode(indicator.code))).map((indicator) => indicator.id)),
          }
        })
        for (const competency of matched) {
          const weekIndexes = next.flatMap((week, index) => week.competencyIds.includes(competency.id) ? [index] : [])
          const matchedSabers = matchedSabersByCompetency.get(competency.id) ?? []
          for (const type of ['declarativo', 'procedimental', 'actitudinal'] as const) {
            const saberIds = matchedSabers.filter((saber) => saber.type === type).map((saber) => saber.id)
            weekIndexes.forEach((weekIndex, position) => {
              const distributed = saberIds.filter((_, saberIndex) => saberIndex % weekIndexes.length === position)
              const effective = distributed.length > 0 ? distributed : saberIds.length > 0 ? [saberIds[position % saberIds.length]] : []
              next[weekIndex].saberIds.push(...effective)
            })
          }
        }
        for (const week of next) {
          if (week.saberIds.length > 0) continue
          week.saberIds = [...new Set(week.competencyIds.flatMap((id) => (
            matchedSabersByCompetency.get(id) ?? []
          ).map((saber) => saber.id)))]
        }
        setWeeks(next)
        setCurriculumDistributed(matched.length > 0)
        setCurriculumRecognition(
          matched.length > 0
            ? `Reconocimos ${result.competencies.length} competencia(s), ${result.indicators.length} indicador(es) y ${result.sabers.length} saber(es). Coinciden con el catálogo ${matchedIds.size} competencia(s) y ${[...matchedSabersByCompetency.values()].reduce((sum, items) => sum + items.length, 0)} saber(es); ya están distribuidos y puedes ajustarlos manualmente.`
            : `Reconocimos el contenido, pero sus competencias no coinciden por código con el catálogo oficial de esta materia. El texto sí se usará como contexto; selecciona manualmente las competencias oficiales abajo.`,
        )
      },
    })
  }

  const updateWeek = (key: string, patch: Partial<EditableWeek>) => {
    setWeeks((prev) => (prev ? prev.map((w) => (w.key === key ? { ...w, ...patch } : w)) : prev))
  }

  const addWeek = () => {
    const nextNumber = weeks && weeks.length > 0 ? Math.max(...weeks.map((w) => w.weekNumber)) + 1 : 1
    const key = nextWeekKey()
    setWeeks((prev) => [...(prev ?? []), { key, weekNumber: nextNumber, competencyIds: [], saberIds: [], indicatorIds: [] }])
  }

  const removeWeek = (key: string) => {
    setWeeks((prev) => (prev ? prev.filter((w) => w.key !== key) : prev))
  }

  const handleConfirm = async () => {
    if (!weeks || weeks.length === 0 || !academicPeriodId) return
    setGenerationError(null)
    setGenerationProgress('Preparando la planificación…')
    try {
      const result = await confirmDistribution.mutateAsync({
        courseAssignmentId,
        academicPeriodId,
        weeksCount: weeks.length,
        weeklyPeriods: weeklyPeriods ? Number(weeklyPeriods) : undefined,
        weeks: weeks.map((w) => ({
          weekNumber: w.weekNumber,
          competencyIds: w.competencyIds,
          saberIds: w.saberIds,
          indicatorIds: w.indicatorIds.length ? w.indicatorIds : undefined,
        })),
      })
      setGenerationProgress(`Generando las ${weeks.length} semanas…`)
      await draftBlock.mutateAsync({
        situationId: result.situation.id,
        weeksCount: weeks.length,
        weeklyPeriods: weeklyPeriods ? Number(weeklyPeriods) : undefined,
        competencyIds: [...new Set(weeks.flatMap((w) => w.competencyIds))],
        teacherContext,
      })
      navigate(`/planning/situations/${result.situation.id}`)
    } catch (error) {
      setGenerationProgress(null)
      setGenerationError(getErrorMessage(error))
    }
  }

  if (!aiEnabled) return null

  const canConfirm = !!weeks && weeks.length > 0 && weeks.every((w) => w.competencyIds.length > 0 && w.saberIds.length > 0)

  return (
    <Card className="space-y-4 p-4 sm:p-6">
      <div>
        <p className="text-sm font-medium">Nueva planificación del periodo</p>
        <p className="text-xs text-muted-foreground">
          Elige el periodo y cuántas semanas dura — el sistema sugiere qué competencias y saberes corresponden a cada
          semana, ya pre-cargados abajo. Puedes agregar o quitar competencias/saberes/semanas libremente antes de confirmar.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label>Periodo académico</Label>
          <Select value={academicPeriodId} onValueChange={handlePeriodChange}>
            <SelectTrigger>
              <SelectValue placeholder="Trimestre / periodo" />
            </SelectTrigger>
            <SelectContent>
              {periods.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Número de semanas</Label>
          <Input type="number" min={2} max={40} value={weeksCount} onChange={(e) => setWeeksCount(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Períodos por semana</Label>
          <Input type="number" min={1} max={20} value={weeklyPeriods} onChange={(e) => setWeeklyPeriods(e.target.value)} placeholder="Ej: 6" />
          <p className="text-xs text-muted-foreground">Cuántas clases de esta materia tienes cada semana.</p>
        </div>
      </div>

      <div className="space-y-4 rounded-lg border border-blue-200 bg-blue-50/40 p-4">
        <div>
          <p className="text-sm font-medium text-blue-950">Tu contexto para esta planificación</p>
          <p className="text-xs text-blue-900/70">
            Puedes escribir o pegar información de tu institución. Es opcional: AULEKA la combinará con las
            competencias y saberes oficiales que selecciones, sin modificarlos silenciosamente.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="planning-topic">Tema, unidad o título</Label>
            <Input id="planning-topic" value={teacherContext.topic} onChange={(e) => setTeacherContext((value) => ({ ...value, topic: e.target.value }))} placeholder="Ej: La tradición oral de mi comunidad" maxLength={300} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="planning-classroom-context">Contexto del grupo e instrucciones para planificar</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (teacherContext.classroomContext.trim() && !window.confirm('¿Reemplazar el contexto actual con el ejemplo?')) return
                  setTeacherContext((current) => ({ ...current, classroomContext: CLASSROOM_CONTEXT_EXAMPLE }))
                }}
              >
                <Sparkles className="h-3.5 w-3.5" /> Cargar contexto de ejemplo
              </Button>
            </div>
            <Textarea
              id="planning-classroom-context"
              value={teacherContext.classroomContext}
              onChange={(event) => setTeacherContext((current) => ({ ...current, classroomContext: event.target.value }))}
              placeholder="Describe el grupo, la institución y cómo deseas que se construya la planificación. Puedes escribir instrucciones extensas en lenguaje natural."
              maxLength={8000}
              className="min-h-64 resize-y bg-white leading-relaxed"
            />
            <p className="text-xs text-muted-foreground">El ejemplo es editable: cambia escuela, ciudad, grado, metodología, número de actividades o cualquier otra indicación.</p>
          </div>
          <div className="space-y-2 rounded-lg border bg-white p-3 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Planificación de referencia <span className="font-normal text-muted-foreground">(opcional)</span></p>
                <p className="text-xs text-muted-foreground">Sube un PDF, Word o TXT. AULEKA aprenderá su estructura y estilo, sin copiar el contenido curricular.</p>
              </div>
              <input
                ref={referenceInput}
                type="file"
                accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  analyzeReference.mutate(file, { onSuccess: (result) => {
                    setReferenceFilename(result.filename)
                    setTeacherContext((current) => ({ ...current, referencePlanning: result.referenceText }))
                  } })
                  event.target.value = ''
                }}
              />
              <Button type="button" variant="outline" loading={analyzeReference.isPending} onClick={() => referenceInput.current?.click()}>
                <Upload className="h-4 w-4" /> {referenceFilename ? 'Cambiar referencia' : 'Subir referencia'}
              </Button>
            </div>
            {referenceFilename && (
              <div className="flex items-center justify-between gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                <span className="flex min-w-0 items-center gap-2"><FileCheck2 className="h-4 w-4 shrink-0" /><span className="truncate">{referenceFilename} · referencia lista</span></span>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setReferenceFilename(''); setTeacherContext((current) => ({ ...current, referencePlanning: '' })) }}>Quitar</Button>
              </div>
            )}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Información curricular e instrucciones</Label>
            <Textarea
              value={teacherContext.curriculum}
              onChange={(event) => {
                setTeacherContext((current) => ({ ...current, curriculum: event.target.value, interpretedCurriculum: '' }))
                setCurriculumDistributed(false)
                setCurriculumRecognition(null)
              }}
              placeholder="Pega todo junto: competencias, indicadores, saberes y tus indicaciones. Puede ser una tabla copiada desde Excel o Word, una lista o texto normal."
              maxLength={20000}
              className="min-h-48 bg-white font-mono text-sm"
            />
            <p className="text-xs text-muted-foreground">AULEKA reconocerá la estructura automáticamente. No necesitas ordenar ni separar la información.</p>
            {!curriculumDistributed && (
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" onClick={handleRecognizeCurriculum} loading={interpretCurriculum.isPending} disabled={!teacherContext.curriculum.trim() || !weeksCount || Number(weeksCount) < 2}>
                  <Sparkles className="h-4 w-4" /> Reconocer y organizar por semanas
                </Button>
                <span className="text-xs text-muted-foreground">Después podrás mover, agregar o quitar cada elemento.</span>
              </div>
            )}
            {curriculumRecognition && <p className="rounded-md border border-blue-200 bg-white px-3 py-2 text-sm text-blue-900">{curriculumRecognition}</p>}
          </div>
          {curriculumDistributed && (
            <>
              <div className="sm:col-span-2 border-t pt-3">
                <p className="text-sm font-medium">Ajustes para generar las actividades</p>
                <p className="text-xs text-muted-foreground">El contenido curricular ya está distribuido. Ahora puedes indicar cómo deseas trabajarlo.</p>
              </div>
              <ContextField label="Metodología y orientaciones DUA" value={teacherContext.methodology} onChange={(methodology) => setTeacherContext((current) => ({ ...current, methodology }))} placeholder="Ej: aprendizaje cooperativo, trabajo por estaciones…" />
              <ContextField label="Recursos realmente disponibles" value={teacherContext.resources} onChange={(resources) => setTeacherContext((current) => ({ ...current, resources }))} placeholder="Ej: pizarra, cuadernos, material reciclado; sin internet…" />
              <ContextField label="Cómo deseas evaluar" value={teacherContext.assessment} onChange={(assessment) => setTeacherContext((current) => ({ ...current, assessment }))} placeholder="Producto esperado, técnica, instrumento o criterios particulares…" />
            </>
          )}
        </div>
      </div>

      {!curriculumDistributed && !teacherContext.curriculum.trim() && (
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={handleSuggest} disabled={!academicPeriodId || !weeksCount || Number(weeksCount) < 2} loading={suggestDistribution.isPending}>
            <Sparkles className="h-4 w-4" /> Usar catálogo oficial y distribuir
          </Button>
        </div>
      )}

      {weeksCountWarning && (
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{weeksCountWarning}</span>
        </div>
      )}

      {weeks && (
        <div className="space-y-3 border-t pt-4">
          {coverageWarning && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{coverageWarning}</span>
            </div>
          )}
          <p className="text-sm font-medium">
            {selectedPeriod?.name} — {weeks.length} semana{weeks.length === 1 ? '' : 's'}
          </p>

          <CurriculumDistributionBoard
            weeks={weeks}
            competencies={competencyBank}
            competencyCodes={competencyCodes}
            onWeekChange={updateWeek}
            onRemoveWeek={removeWeek}
            subjectId={subjectId}
            subnivel={subnivel}
            gradeCode={gradeCode}
          />

          <Button type="button" variant="ghost" size="sm" className="text-blue-600 hover:text-blue-700 px-0" onClick={addWeek}>
            <Plus className="h-4 w-4 mr-1" /> Agregar semana
          </Button>

          <div className="space-y-2 border-t pt-3">
            {!canConfirm && (
              <p className="text-sm text-amber-700">Completa las competencias y saberes pendientes antes de generar la planificación.</p>
            )}
            {generationError && (
              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>No pudimos terminar la planificación. {generationError} Puedes intentarlo nuevamente; las semanas ya creadas se conservan.</span>
              </div>
            )}
            {generationProgress && (
              <p className="text-sm font-medium text-blue-700">{generationProgress} No cierres esta pantalla.</p>
            )}
            <div className="flex justify-end">
              <Button type="button" onClick={() => void handleConfirm()} disabled={!canConfirm} loading={confirmDistribution.isPending || draftBlock.isPending}>
              <Sparkles className="h-4 w-4" />
              {generationProgress ?? 'Confirmar y generar planificación'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Card>
  )
}

function ContextField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Textarea value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={4000} className="min-h-24 bg-white" />
    </div>
  )
}

function CurriculumDistributionBoard({
  weeks, competencies, competencyCodes, onWeekChange, onRemoveWeek, subjectId, subnivel, gradeCode,
}: {
  weeks: Array<EditableWeek & { key: string }>
  competencies: Competency[]
  competencyCodes: Record<string, string>
  onWeekChange: (key: string, patch: Partial<EditableWeek>) => void
  onRemoveWeek: (key: string) => void
  subjectId?: string
  subnivel?: string
  gradeCode?: string
}) {
  const [search, setSearch] = React.useState('')
  const [editingKey, setEditingKey] = React.useState<string | null>(null)
  const [dragOverKey, setDragOverKey] = React.useState<string | null>(null)
  const editing = weeks.find((week) => week.key === editingKey)
  const query = search.trim().toLowerCase()
  const visibleCompetencies = competencies.filter((item) => !query || `${item.code} ${item.text}`.toLowerCase().includes(query))

  const dropCompetency = async (targetKey: string, competencyId: string, sourceKey?: string) => {
    const target = weeks.find((week) => week.key === targetKey)
    if (!target || sourceKey === targetKey) return
    const competency = competencies.find((item) => item.id === competencyId)
    const officialSabers = await competencyCurriculumApi.listSaberesForCompetency(competencyId, gradeCode)
    const movedSabers = officialSabers.map((saber) => saber.id)
    const movedIndicators = competency?.indicators?.map((item) => item.id) ?? []
    if (sourceKey) {
      const source = weeks.find((week) => week.key === sourceKey)
      if (source) {
        const movedSaberSet = new Set(movedSabers)
        const movedIndicatorSet = new Set(movedIndicators)
        onWeekChange(source.key, {
          competencyIds: source.competencyIds.filter((id) => id !== competencyId),
          saberIds: source.saberIds.filter((id) => !movedSaberSet.has(id)),
          indicatorIds: source.indicatorIds.filter((id) => !movedIndicatorSet.has(id)),
        })
      }
    }
    onWeekChange(target.key, {
      competencyIds: [...new Set([...target.competencyIds, competencyId])],
      saberIds: [...new Set([...target.saberIds, ...movedSabers])],
      indicatorIds: [...new Set([...target.indicatorIds, ...movedIndicators])],
    })
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(240px,0.8fr)_minmax(0,2fr)]">
      <aside className="rounded-lg border bg-muted/20 p-3 lg:sticky lg:top-4 lg:self-start">
        <div className="mb-2">
          <p className="text-sm font-semibold">Banco de competencias</p>
          <p className="text-xs text-muted-foreground">Arrastra una competencia hacia la semana donde deseas trabajarla.</p>
        </div>
        <div className="relative mb-2">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar competencia…" className="h-9 bg-white pl-8" />
        </div>
        <div className="max-h-[62vh] space-y-2 overflow-y-auto">
          {visibleCompetencies.map((competency) => (
            <div key={competency.id} draggable onDragStart={(event) => event.dataTransfer.setData('application/json', JSON.stringify({ competencyId: competency.id }))} className="cursor-grab rounded-md border bg-white p-2 text-xs shadow-sm active:cursor-grabbing">
              <div className="flex items-start gap-2"><GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /><span><strong className="font-mono">{competency.code}</strong><span className="mt-0.5 block text-muted-foreground line-clamp-3">{competency.text}</span></span></div>
            </div>
          ))}
        </div>
      </aside>

      <div className="grid gap-3 sm:grid-cols-2">
        {weeks.map((week) => (
          <article key={week.key} onDragOver={(event) => { event.preventDefault(); setDragOverKey(week.key) }} onDragLeave={() => setDragOverKey(null)} onDrop={(event) => { event.preventDefault(); setDragOverKey(null); try { const data = JSON.parse(event.dataTransfer.getData('application/json')) as { competencyId: string; sourceKey?: string }; void dropCompetency(week.key, data.competencyId, data.sourceKey) } catch { /* datos de arrastre ajenos */ } }} className={`rounded-lg border-2 p-3 transition ${dragOverKey === week.key ? 'border-primary bg-primary/5' : 'border-border bg-white'}`}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div><p className="font-semibold">Semana {week.weekNumber}</p><p className={`text-xs ${week.saberIds.length ? 'text-emerald-700' : 'text-amber-700'}`}>{week.saberIds.length ? `${week.saberIds.length} saber(es) seleccionados` : 'Necesita saberes'}</p></div>
              {weeks.length > 1 && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" onClick={() => onRemoveWeek(week.key)}><Trash2 className="h-3.5 w-3.5" /></Button>}
            </div>
            <div className="min-h-16 space-y-2 rounded-md border border-dashed p-2">
              {week.competencyIds.length === 0 && <p className="py-3 text-center text-xs text-muted-foreground">Arrastra aquí una competencia</p>}
              {week.competencyIds.map((id) => (
                <div key={id} draggable onDragStart={(event) => { event.stopPropagation(); event.dataTransfer.setData('application/json', JSON.stringify({ competencyId: id, sourceKey: week.key })) }} className="flex cursor-grab items-center gap-2 rounded border bg-muted/40 px-2 py-1.5 text-xs">
                  <GripVertical className="h-3.5 w-3.5 text-muted-foreground" /><Badge variant="secondary" className="font-mono">{competencyCodes[id] ?? '…'}</Badge><span className="truncate">{competencies.find((item) => item.id === id)?.text}</span>
                </div>
              ))}
            </div>
            <Button type="button" variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setEditingKey(week.key)}><Pencil className="h-3.5 w-3.5" /> Editar competencias y saberes</Button>
          </article>
        ))}
      </div>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditingKey(null)}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          <DialogHeader><DialogTitle>Semana {editing?.weekNumber}</DialogTitle><DialogDescription>Ajusta las competencias, indicadores y saberes de esta semana.</DialogDescription></DialogHeader>
          {editing && <CompetencyAndSaberSelector subjectId={subjectId} subnivel={subnivel} gradeCode={gradeCode} competencyIds={editing.competencyIds} saberIds={editing.saberIds} indicatorIds={editing.indicatorIds} onCompetencyIdsChange={(ids) => onWeekChange(editing.key, { competencyIds: ids })} onSaberIdsChange={(ids) => onWeekChange(editing.key, { saberIds: ids })} onIndicatorIdsChange={(ids) => onWeekChange(editing.key, { indicatorIds: ids })} isEditable />}
        </DialogContent>
      </Dialog>
    </div>
  )
}
