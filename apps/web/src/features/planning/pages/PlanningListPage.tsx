import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { FileText, NotebookPen, Pencil, Plus, Search, ShieldCheck, Trash2, Users } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Badge } from '@/shared/components/ui/badge'
import { Card } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/components/ui/select'
import { PageLoader } from '@/shared/components/feedback/loading-spinner'
import { EmptyState } from '@/shared/components/feedback/empty-state'
import { useTeacherDefaults } from '@/features/academic/hooks/useTeacherDefaults'
import { usePlanningModel } from '@/features/settings/hooks/useSettings'
import { usePersonalClasses } from '@/features/personal/hooks/usePersonalClasses'
import { useAiEnabled } from '@/features/ai-assistant/hooks/useAiAssistant'
import { usePlans, useCreatePlan, useDeleteSituation } from '../hooks/usePlanning'

export function PlanningListPage() {
  const navigate = useNavigate()
  const aiEnabled = useAiEnabled()
  const { assignments, defaultAssignmentId } = useTeacherDefaults()
  const assignmentIds = React.useMemo(() => assignments.map((a) => a.id), [assignments])
  const { data: planningModel } = usePlanningModel()
  // "PCA" es terminología del modelo por destrezas (Currículo Priorizado MINEDUC).
  // El modelo por competencias (CNC) no usa ese nombre — TIGA lo llama directamente
  // "Planificación por Competencias".
  const planLabel = planningModel === 'competencias' ? 'Planificación por Competencias' : 'PCA'

  const { data: plans = [], isLoading } = usePlans(assignmentIds)
  const createPlan = useCreatePlan()
  const deleteSituation = useDeleteSituation()

  // Aula multigrado: sus miembros no se listan como tarjetas sueltas — se
  // agrupan en una sola tarjeta que lleva al flujo real (experiencia común +
  // semana por grado), ver MultigradeGroupPage. Sin esto, el docente veía 4
  // tarjetas idénticas al resto sin ninguna señal de que están agrupadas.
  const { data: personalClasses } = usePersonalClasses()
  const multigradeGroupId = personalClasses?.multigradeGroupId ?? null
  const multigradeAssignmentIds = React.useMemo(
    () => new Set(personalClasses?.rows.filter((r) => r.isMultigradeMember).map((r) => r.courseAssignmentId) ?? []),
    [personalClasses],
  )
  const visiblePlans = multigradeGroupId
    ? plans.filter((p) => !multigradeAssignmentIds.has(p.courseAssignmentId))
    : plans

  const [selectedAssignmentId, setSelectedAssignmentId] = React.useState(() => localStorage.getItem('auleka.teacher.last-assignment') || '')

  const handleCreate = () => {
    if (!selectedAssignmentId) return
    const existing = plans.find((plan) => plan.courseAssignmentId === selectedAssignmentId)
    if (existing) {
      navigate(`/planning/${existing.id}`)
      return
    }
    createPlan.mutate(
      { courseAssignmentId: selectedAssignmentId },
      { onSuccess: (plan) => navigate(`/planning/${plan.id}`) },
    )
  }

  const [creating, setCreating] = React.useState(false)
  const [search, setSearch] = React.useState('')
  const [subjectFilter, setSubjectFilter] = React.useState('all')
  const [gradeFilter, setGradeFilter] = React.useState('all')
  const documents = visiblePlans.flatMap((plan) => (plan.situations ?? []).map((situation) => ({
    situation,
    plan,
    subject: plan.courseAssignment?.subject.name ?? 'Materia',
    grade: `${plan.courseAssignment?.parallel.level.name ?? ''} ${plan.courseAssignment?.parallel.name ?? ''}`.trim(),
  })))
  const subjects = [...new Set(documents.map((item) => item.subject))]
  const grades = [...new Set(documents.map((item) => item.grade))]
  const query = search.trim().toLowerCase()
  const filteredDocuments = documents.filter((item) => (
    (!query || `${item.situation.title} ${item.subject} ${item.grade} ${item.situation.academicPeriod?.name ?? ''}`.toLowerCase().includes(query))
    && (subjectFilter === 'all' || item.subject === subjectFilter)
    && (gradeFilter === 'all' || item.grade === gradeFilter)
  ))

  const handleDelete = (situationId: string, title: string) => {
    if (!window.confirm(`¿Eliminar la planificación "${title}"?\n\nTambién se eliminarán todas sus semanas. Esta acción no se puede deshacer.`)) return
    deleteSituation.mutate(situationId)
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-primary">Tu biblioteca</p>
          <h1 className="text-2xl font-bold tracking-tight">Planificaciones</h1>
          <p className="text-muted-foreground text-sm mt-1">Tus documentos organizados por materia, curso y periodo.</p>
        </div>
        <Button onClick={() => setCreating((value) => !value)}><Plus className="h-4 w-4" /> Nueva planificación</Button>
      </div>

      {creating && (
        <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
          <div className="flex-1 sm:max-w-xs">
            <label className="mb-1 block text-xs font-medium">Crear {planLabel} para</label>
            <Select value={selectedAssignmentId} onValueChange={(value) => { setSelectedAssignmentId(value); localStorage.setItem('auleka.teacher.last-assignment', value) }}>
              <SelectTrigger>
                <SelectValue placeholder="Selecciona una asignación" />
              </SelectTrigger>
              <SelectContent>
                {assignments.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.subject?.name ?? a.subjectName} — {a.parallel?.level.name} {a.parallel?.name ?? a.parallelName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleCreate} disabled={!selectedAssignmentId} loading={createPlan.isPending}>
            <Plus className="h-4 w-4" />
            Continuar
          </Button>
        </Card>
      )}

      <div className="flex items-center gap-4 rounded-xl border border-blue-200 bg-blue-50 p-4 text-blue-950">
        <div className="rounded-lg bg-white p-2.5 text-blue-600"><FileText className="h-5 w-5" /></div>
        <div className="flex-1"><p className="font-medium">Tus planificaciones se convierten en contexto útil</p><p className="text-sm text-blue-800">AULEKA puede usarlas después para preparar clases, materiales y evaluaciones.</p></div>
        <span className="hidden items-center gap-1 text-xs font-medium sm:flex"><ShieldCheck className="h-4 w-4" /> Privado y seguro</span>
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_220px]">
        <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar en mi biblioteca" className="pl-9" /></div>
        <Select value={subjectFilter} onValueChange={setSubjectFilter}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todas las materias</SelectItem>{subjects.map((subject) => <SelectItem key={subject} value={subject}>{subject}</SelectItem>)}</SelectContent></Select>
        <Select value={gradeFilter} onValueChange={setGradeFilter}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos los cursos</SelectItem>{grades.map((grade) => <SelectItem key={grade} value={grade}>{grade}</SelectItem>)}</SelectContent></Select>
      </div>

      {isLoading ? (
        <PageLoader />
      ) : documents.length === 0 && !multigradeGroupId ? (
        <EmptyState
          icon={NotebookPen}
          title="Sin planificaciones"
          description="Crea tu primera planificación para guardarla en la biblioteca."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {aiEnabled && multigradeGroupId && (
            <Card
              className="cursor-pointer p-4 transition hover:border-primary/50 hover:shadow-sm"
              onClick={() => navigate(`/planning/multigrade/${multigradeGroupId}`)}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    Aula multigrado
                  </p>
                  <p className="text-xs text-muted-foreground">{multigradeAssignmentIds.size} grado(s)/materia(s)</p>
                </div>
                <Badge variant="secondary">Multigrado</Badge>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Experiencia común semanal para todos los grados a la vez
              </p>
            </Card>
          )}
          {filteredDocuments.map(({ situation, subject, grade }) => (
              <Card
                key={situation.id}
                className="cursor-pointer p-4 transition hover:border-primary/50 hover:shadow-sm"
                onClick={() => navigate(`/planning/situations/${situation.id}`)}
              >
                <div className="flex items-start justify-between gap-2"><span className="rounded-md bg-blue-100 px-2 py-1 text-[10px] font-bold text-blue-700">PLAN</span><span className="text-xs text-muted-foreground">{situation._count?.weeks ?? 0} semanas</span></div>
                <h2 className="mt-4 line-clamp-2 font-semibold">{situation.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{subject} · {grade}</p>
                <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3">
                  <span className="text-xs text-muted-foreground">{situation.academicPeriod?.name ?? 'Sin periodo'}</span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={(event) => { event.stopPropagation(); navigate(`/planning/situations/${situation.id}`) }}
                    >
                      <Pencil className="h-3.5 w-3.5" /> Editar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      loading={deleteSituation.isPending && deleteSituation.variables === situation.id}
                      disabled={deleteSituation.isPending}
                      onClick={(event) => { event.stopPropagation(); handleDelete(situation.id, situation.title) }}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Eliminar
                    </Button>
                  </div>
                </div>
              </Card>
          ))}
        </div>
      )}
    </div>
  )
}
