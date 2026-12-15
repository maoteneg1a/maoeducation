import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, ChevronDown, Download, FilePlus2, Library, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card } from '@/shared/components/ui/card'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { Badge } from '@/shared/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { getErrorMessage } from '@/shared/lib/utils'
import { teacherLibraryApi } from '../api/teacher-library.api'

export function TeacherLibraryPage() {
  const qc = useQueryClient()
  const { data: items = [], isLoading } = useQuery({ queryKey: ['teacher-library'], queryFn: teacherLibraryApi.list })
  const { data: contexts = [] } = useQuery({ queryKey: ['teacher-library-contexts'], queryFn: teacherLibraryApi.contexts })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [subjectChoice, setSubjectChoice] = useState('')
  const [situationChoice, setSituationChoice] = useState('')
  const [contextId, setContextId] = useState('')
  const [grade, setGrade] = useState('')
  const [topic, setTopic] = useState('')
  const [duration, setDuration] = useState('40')
  const [sessionsCount, setSessionsCount] = useState(1)
  const [materials, setMaterials] = useState('Pizarra, cuaderno y materiales del aula')
  const [ownContext, setOwnContext] = useState('')
  const [customSaberes, setCustomSaberes] = useState('')
  const [request, setRequest] = useState('')
  const [materialRequest, setMaterialRequest] = useState('')

  const selected = items.find((item) => item.id === selectedId) ?? null
  const classes = items.filter((item) => item.kind === 'class')
  const children = useMemo(() => selected?.kind === 'class' ? items.filter((item) => item.parentId === selected.id) : [], [items, selected])
  const subjects = [...new Set(contexts.map((item) => item.subject))]
  const planningOptions = [...new Map(contexts.filter((item) => item.subject === subjectChoice).map((item) => [item.situationId, item])).values()]
  const weekOptions = contexts.filter((item) => item.situationId === situationChoice)
  const classSubjects = [...new Set(classes.map((item) => String(item.metadata.subject ?? 'Sin materia')))]
  const contextByWeekId = new Map(contexts.map((context) => [context.id, context]))
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['teacher-library'] }) }

  const createSessions = useMutation({
    mutationFn: teacherLibraryApi.generateSessions,
    onSuccess: async (created) => { await refresh(); setSelectedId(created[0]?.id ?? null); toast.success(`${created.length} sesión${created.length === 1 ? '' : 'es'} creada${created.length === 1 ? '' : 's'}`) },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const createMaterial = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => teacherLibraryApi.generateMaterial(id, { request: text }),
    onSuccess: async (item) => { await refresh(); setSelectedId(item.id); setMaterialRequest(''); toast.success('Material creado') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const remove = useMutation({
    mutationFn: teacherLibraryApi.remove,
    onSuccess: async (_, removedId) => {
      if (selectedId === removedId) setSelectedId(null)
      await refresh()
      toast.success('Elemento eliminado')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  const confirmRemove = (id: string, label: string) => {
    if (confirm(`¿Eliminar ${label}? También se eliminarán sus recursos generados.`)) remove.mutate(id)
  }

  const chooseWeek = (id: string) => {
    setContextId(id)
    const context = contexts.find((item) => item.id === id)
    if (!context) return
    setGrade(context.grade)
    setTopic(context.name || `${context.situation} · Semana ${context.weekNumber}`)
    setSessionsCount(context.weeklyPeriods)
  }

  return <div className="space-y-6">
    <div><h1 className="flex items-center gap-2 text-2xl font-bold"><Library className="h-6 w-6" /> Clases y materiales</h1><p className="text-sm text-muted-foreground">Convierte cada semana de tu planificación en sesiones listas para aplicar y genera sus recursos.</p></div>

    <Card className="space-y-4 p-4 sm:p-5">
      <div><h2 className="font-semibold">Crear clases desde una planificación</h2><p className="text-xs text-muted-foreground">Selecciona la materia, la planificación y la semana. AULEKA creará una sesión por cada período semanal.</p></div>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="space-y-1.5"><Label>1. Materia</Label><Select value={subjectChoice} onValueChange={(value) => { setSubjectChoice(value); setSituationChoice(''); setContextId('') }}><SelectTrigger><SelectValue placeholder="Selecciona la materia" /></SelectTrigger><SelectContent>{subjects.map((subject) => <SelectItem key={subject} value={subject}>{subject}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label>2. Planificación</Label><Select value={situationChoice} disabled={!subjectChoice} onValueChange={(value) => { setSituationChoice(value); setContextId('') }}><SelectTrigger><SelectValue placeholder="Selecciona la planificación" /></SelectTrigger><SelectContent>{planningOptions.map((item) => <SelectItem key={item.situationId} value={item.situationId}>{item.situation}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label>3. Semana</Label><Select value={contextId} disabled={!situationChoice} onValueChange={chooseWeek}><SelectTrigger><SelectValue placeholder="Selecciona la semana" /></SelectTrigger><SelectContent>{weekOptions.map((item) => <SelectItem key={item.id} value={item.id}>Semana {item.weekNumber}{item.name ? ` · ${item.name}` : ''}</SelectItem>)}</SelectContent></Select></div>
      </div>
      {contextId && <div className="grid gap-3 sm:grid-cols-[130px_130px_minmax(0,1fr)]"><div className="space-y-1.5"><Label>Sesiones</Label><Input type="number" min={1} max={20} value={sessionsCount} onChange={(event) => setSessionsCount(Number(event.target.value) || 1)} /><p className="text-[11px] text-muted-foreground">Según períodos/semana</p></div><div className="space-y-1.5"><Label>Minutos</Label><Input type="number" min={20} max={180} value={duration} onChange={(event) => setDuration(event.target.value)} /></div><div className="space-y-1.5"><Label>Materiales disponibles</Label><Input value={materials} onChange={(event) => setMaterials(event.target.value)} /></div></div>}
      <details className="rounded-md border px-3 py-2"><summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium"><ChevronDown className="h-4 w-4" /> Ajustes opcionales</summary><div className="mt-3 grid gap-3 md:grid-cols-2"><div className="space-y-1.5"><Label>Saberes o contenidos adicionales</Label><textarea className="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm" value={customSaberes} onChange={(event) => setCustomSaberes(event.target.value)} /></div><div className="space-y-1.5"><Label>Contexto y necesidades del grupo</Label><textarea className="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm" value={ownContext} onChange={(event) => setOwnContext(event.target.value)} /></div><div className="space-y-1.5 md:col-span-2"><Label>Indicaciones particulares</Label><Input value={request} onChange={(event) => setRequest(event.target.value)} placeholder="Ej. trabajo en equipos, sin impresiones" /></div></div></details>
      <div className="flex justify-end"><Button loading={createSessions.isPending} disabled={!contextId || !topic.trim()} onClick={() => createSessions.mutate({ planningWeekId: contextId, sessionsCount, grade, subject: subjectChoice, topic, durationMinutes: Number(duration) || 40, availableMaterials: materials, ownContext, customSaberes, request })}><Sparkles className="h-4 w-4" /> Generar {sessionsCount} sesión{sessionsCount === 1 ? '' : 'es'}</Button></div>
    </Card>

    <div className="space-y-6">
      {isLoading ? <p className="text-sm">Cargando…</p> : classes.length === 0 ? <Card className="flex min-h-48 flex-col items-center justify-center text-center text-muted-foreground"><BookOpen className="mb-3 h-9 w-9" /><p>Todavía no tienes clases generadas.</p></Card> : classSubjects.map((subject) => {
        const subjectClasses = classes.filter((item) => String(item.metadata.subject ?? 'Sin materia') === subject)
        const weekIds = [...new Set(subjectClasses.map((item) => item.planningWeekId ?? `unlinked:${item.id}`))].sort((a, b) => {
          const weekA = contextByWeekId.get(a)?.weekNumber ?? Number.MAX_SAFE_INTEGER
          const weekB = contextByWeekId.get(b)?.weekNumber ?? Number.MAX_SAFE_INTEGER
          return weekA - weekB
        })
        return <section key={subject} className="space-y-4"><div><h2 className="text-lg font-semibold">{subject}</h2><p className="text-xs text-muted-foreground">{subjectClasses.length} clase{subjectClasses.length === 1 ? '' : 's'} guardada{subjectClasses.length === 1 ? '' : 's'}</p></div>{weekIds.map((weekId) => {
          const weekClasses = subjectClasses.filter((item) => (item.planningWeekId ?? `unlinked:${item.id}`) === weekId)
          const context = contextByWeekId.get(weekId)
          const weekTitle = context ? `Semana ${context.weekNumber}${context.name ? ` · ${context.name}` : ''}` : 'Sin semana vinculada'
          return <div key={weekId} className="space-y-2 rounded-xl border bg-muted/10 p-3 sm:p-4"><div><h3 className="font-semibold">{weekTitle}</h3>{context && <p className="text-xs text-muted-foreground">{context.situation}</p>}</div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{weekClasses.map((item) => <Card key={item.id} role="button" tabIndex={0} onClick={() => setSelectedId(item.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setSelectedId(item.id) }} className={`cursor-pointer p-4 transition hover:border-primary/50 hover:shadow-sm ${selected?.id === item.id ? 'border-primary ring-1 ring-primary/20' : ''}`}><div className="flex items-start justify-between gap-2"><Badge>Sesión {String(item.metadata.sessionNumber ?? '')}</Badge><div className="flex items-center gap-1"><span className="text-xs text-muted-foreground">{items.filter((child) => child.parentId === item.id).length} recursos</span><Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" disabled={remove.isPending} aria-label={`Eliminar ${item.title}`} onClick={(event) => { event.stopPropagation(); confirmRemove(item.id, `la sesión ${String(item.metadata.sessionNumber ?? '')}`) }}><Trash2 className="h-4 w-4" /></Button></div></div><h4 className="mt-3 line-clamp-2 font-semibold">{item.title.replace(/^Sesión \d+ · /, '')}</h4><p className="mt-1 text-xs text-muted-foreground">{String(item.metadata.grade ?? '')} · {String(item.metadata.durationMinutes ?? '')} min</p><p className="mt-4 border-t pt-3 text-xs font-medium text-primary">Abrir clase →</p></Card>)}</div></div>
        })}</section>
      })}
    </div>

    {selected && <Card className="scroll-mt-4 p-5"><div className="space-y-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><Badge>{selected.kind === 'class' ? 'Clase' : 'Material'}</Badge><h2 className="mt-2 text-xl font-semibold">{selected.title}</h2></div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => teacherLibraryApi.downloadPdf(selected)}><Download className="h-4 w-4" /> PDF</Button><Button variant="ghost" size="icon" className="text-destructive" disabled={remove.isPending} aria-label={`Eliminar ${selected.title}`} onClick={() => confirmRemove(selected.id, selected.kind === 'class' ? 'esta clase' : 'este material')}><Trash2 className="h-4 w-4" /></Button></div></div><pre className="whitespace-pre-wrap rounded-lg border bg-muted/20 p-4 font-sans text-sm leading-6">{selected.content}</pre>{selected.kind === 'class' && <div className="space-y-3 border-t pt-4"><div><h3 className="font-semibold">Generar recursos para esta clase</h3><p className="text-xs text-muted-foreground">Crea una ficha, rúbrica, cuestionario, lectura, organizador o solucionario.</p></div><div className="flex flex-col gap-2 sm:flex-row"><Input value={materialRequest} onChange={(event) => setMaterialRequest(event.target.value)} placeholder="Ej. ficha con 10 ejercicios y solucionario" /><Button loading={createMaterial.isPending} disabled={!materialRequest.trim()} onClick={() => createMaterial.mutate({ id: selected.id, text: materialRequest })}><FilePlus2 className="h-4 w-4" /> Generar recurso</Button></div>{children.length > 0 && <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{children.map((item) => <button key={item.id} onClick={() => setSelectedId(item.id)} className="rounded-md border p-3 text-left text-sm hover:border-primary"><span className="font-medium">{item.title}</span></button>)}</div>}</div>}</div></Card>}
  </div>
}
