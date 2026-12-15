import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Sparkles, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Badge } from '@/shared/components/ui/badge'
import { Card } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { Label } from '@/shared/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/components/ui/select'
import { usePeriods } from '@/features/academic/hooks/useAcademic'
import { useAiEnabled, useDraftSituationBlock, useInterpretCurriculumContext } from '@/features/ai-assistant/hooks/useAiAssistant'
import { useSuggestDistribution, useConfirmDistribution } from '../hooks/usePlanning'
import { CompetencyAndSaberSelector } from './CompetencyAndSaberSelector'
import { useCompetenciesForSubject } from '@/features/competency-curriculum/hooks/useCompetencyCurriculum'
import { competencyCurriculumApi } from '@/features/competency-curriculum/api/competency-curriculum.api'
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

  const [academicPeriodId, setAcademicPeriodId] = React.useState('')
  const [weeksCount, setWeeksCount] = React.useState('')
  const [weeklyPeriods, setWeeklyPeriods] = React.useState('')
  const [coverageWarning, setCoverageWarning] = React.useState<string | undefined>()
  const [weeksCountWarning, setWeeksCountWarning] = React.useState<string | undefined>()
  const [weeks, setWeeks] = React.useState<(EditableWeek & { key: string })[] | null>(null)
  const [expandedKey, setExpandedKey] = React.useState<string | null>(null)
  // Mapa id->code de competencias — se completa con el banco (para las que el
  // docente agregue a mano) y con lo que ya trae la sugerencia (disponible
  // antes de que el banco cargue, para el resumen colapsado de cada semana).
  const [competencyCodes, setCompetencyCodes] = React.useState<Record<string, string>>({})
  // Cómo decide la IA cuántas actividades genera por fase, aplicado a TODAS
  // las semanas del bloque — mismo criterio que WeekCard.tsx para una sola semana.
  const [activitiesMode, setActivitiesMode] = React.useState<'workload' | 'per_saber' | 'fixed'>('workload')
  const [fixedActivitiesTotal, setFixedActivitiesTotal] = React.useState(6)
  const [teacherContext, setTeacherContext] = React.useState({
    topic: '', classroomContext: '', curriculum: '', interpretedCurriculum: '', methodology: '', resources: '', assessment: '',
  })
  const [curriculumRecognition, setCurriculumRecognition] = React.useState<string | null>(null)
  const [curriculumDistributed, setCurriculumDistributed] = React.useState(false)
  const [generationProgress, setGenerationProgress] = React.useState<string | null>(null)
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

  const applySuggestion = (suggested: SuggestedWeekDistribution[]) => {
    const next = suggested.map((w) => ({
      key: nextWeekKey(),
      weekNumber: w.weekNumber,
      competencyIds: w.competencies.map((c) => c.competencyId),
      saberIds: w.competencies.flatMap((c) => c.saberIds),
      indicatorIds: [],
    }))
    setWeeks(next)
    setCurriculumDistributed(next.length > 0)
    setExpandedKey(next[0]?.key ?? null)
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
          applySuggestion(result.weeks)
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
        const matchedSabersByCompetency = new Map(saberBanks.map(({ competency, sabers }) => [
          competency.id,
          sabers.filter((saber) => recognizedSaberCodes.has(normalizeCode(saber.code))),
        ]))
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
        setWeeks(next)
        setExpandedKey(next[0]?.key ?? null)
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
    setExpandedKey(key)
  }

  const removeWeek = (key: string) => {
    setWeeks((prev) => (prev ? prev.filter((w) => w.key !== key) : prev))
  }

  const handleConfirm = () => {
    if (!weeks || weeks.length === 0 || !academicPeriodId) return
    confirmDistribution.mutate(
      {
        courseAssignmentId,
        academicPeriodId,
        weeksCount: weeks.length,
        weeks: weeks.map((w) => ({
          weekNumber: w.weekNumber,
          competencyIds: w.competencyIds,
          saberIds: w.saberIds,
          indicatorIds: w.indicatorIds.length ? w.indicatorIds : undefined,
        })),
      },
      {
        onSuccess: (result) => {
          draftBlock.mutate(
            {
              situationId: result.situation.id,
              weeksCount: weeks.length,
              weeklyPeriods: weeklyPeriods ? Number(weeklyPeriods) : undefined,
              competencyIds: [...new Set(weeks.flatMap((w) => w.competencyIds))],
              activitiesMode: activitiesMode === 'workload' ? undefined : activitiesMode,
              fixedActivitiesTotal: activitiesMode === 'fixed' ? fixedActivitiesTotal : undefined,
              teacherContext,
            },
            { onSuccess: () => navigate(`/planning/situations/${result.situation.id}`) },
          )
        },
      },
    )
  }

  if (!aiEnabled) return null

  const canConfirm = !!weeks && weeks.length > 0 && weeks.every((w) => w.competencyIds.length > 0)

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
          <ContextField label="Contexto del grupo o necesidad de aprendizaje" value={teacherContext.classroomContext} onChange={(classroomContext) => setTeacherContext((current) => ({ ...current, classroomContext }))} placeholder="Características del grupo, realidad local, necesidades o adaptaciones…" />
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

          <div className="space-y-2">
            {weeks.map((week) => (
              <WeekRow
                key={week.key}
                week={week}
                competencyCodes={competencyCodes}
                expanded={expandedKey === week.key}
                onToggle={() => setExpandedKey(expandedKey === week.key ? null : week.key)}
                onChange={(patch) => updateWeek(week.key, patch)}
                onRemove={() => removeWeek(week.key)}
                subjectId={subjectId}
                subnivel={subnivel}
                gradeCode={gradeCode}
                canRemove={weeks.length > 1}
              />
            ))}
          </div>

          <Button type="button" variant="ghost" size="sm" className="text-blue-600 hover:text-blue-700 px-0" onClick={addWeek}>
            <Plus className="h-4 w-4 mr-1" /> Agregar semana
          </Button>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="font-medium">Cantidad de actividades (todas las semanas):</span>
              <label className="flex items-center gap-1">
                <input type="radio" checked={activitiesMode === 'workload'} onChange={() => setActivitiesMode('workload')} />
                Según carga horaria
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" checked={activitiesMode === 'per_saber'} onChange={() => setActivitiesMode('per_saber')} />
                Una por cada saber
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" checked={activitiesMode === 'fixed'} onChange={() => setActivitiesMode('fixed')} />
                Número fijo:
                <input
                  type="number"
                  min={6}
                  max={20}
                  value={fixedActivitiesTotal}
                  disabled={activitiesMode !== 'fixed'}
                  onChange={(e) => setFixedActivitiesTotal(Number(e.target.value))}
                  onFocus={() => setActivitiesMode('fixed')}
                  className="w-14 rounded border px-1 py-0.5 text-xs disabled:opacity-50"
                />
              </label>
            </div>
            <Button type="button" onClick={handleConfirm} disabled={!canConfirm} loading={confirmDistribution.isPending || draftBlock.isPending}>
              <Sparkles className="h-4 w-4" />
              {generationProgress ?? 'Confirmar y generar planificación'}
            </Button>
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

function WeekRow({
  week,
  competencyCodes,
  expanded,
  onToggle,
  onChange,
  onRemove,
  subjectId,
  subnivel,
  gradeCode,
  canRemove,
}: {
  week: EditableWeek & { key: string }
  competencyCodes: Record<string, string>
  expanded: boolean
  onToggle: () => void
  onChange: (patch: Partial<EditableWeek>) => void
  onRemove: () => void
  subjectId: string | undefined
  subnivel: string | undefined
  gradeCode: string | undefined
  canRemove: boolean
}) {
  return (
    <div className="rounded-md border">
      <div className="sticky top-0 z-10 flex items-center gap-2 bg-background px-3 py-2.5 rounded-t-md border-b data-[expanded=false]:border-b-0" data-expanded={expanded}>
        <button type="button" onClick={onToggle} className="flex flex-1 flex-wrap items-center gap-2 text-left">
          {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
          <span className="text-base font-semibold">Semana {week.weekNumber}</span>
          {week.competencyIds.length === 0 ? (
            <span className="text-sm text-amber-700">sin competencia — elige al menos una</span>
          ) : (
            <>
              {week.competencyIds.map((id) => (
                <Badge key={id} variant="secondary" className="font-mono text-xs">
                  {competencyCodes[id] ?? '…'}
                </Badge>
              ))}
              <span className="text-xs text-muted-foreground">{week.saberIds.length} saber(es)</span>
            </>
          )}
        </button>
        {canRemove && (
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground" onClick={onRemove}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
      {expanded && (
        <div className="space-y-3 p-3">
          <CompetencyAndSaberSelector
            subjectId={subjectId}
            subnivel={subnivel}
            gradeCode={gradeCode}
            competencyIds={week.competencyIds}
            saberIds={week.saberIds}
            indicatorIds={week.indicatorIds}
            onCompetencyIdsChange={(ids) => onChange({ competencyIds: ids })}
            onSaberIdsChange={(ids) => onChange({ saberIds: ids })}
            onIndicatorIdsChange={(ids) => onChange({ indicatorIds: ids })}
            isEditable
          />
        </div>
      )}
    </div>
  )
}
