import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Download, FilePlus2, Library, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card } from '@/shared/components/ui/card'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { Badge } from '@/shared/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { getErrorMessage } from '@/shared/lib/utils'
import { teacherLibraryApi, type LibraryItem } from '../api/teacher-library.api'

export function TeacherLibraryPage() {
  const qc = useQueryClient()
  const { data: items = [], isLoading } = useQuery({ queryKey: ['teacher-library'], queryFn: teacherLibraryApi.list })
  const { data: contexts = [] } = useQuery({ queryKey: ['teacher-library-contexts'], queryFn: teacherLibraryApi.contexts })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [contextId, setContextId] = useState('none')
  const [grade, setGrade] = useState('')
  const [subject, setSubject] = useState('')
  const [topic, setTopic] = useState('')
  const [duration, setDuration] = useState('40')
  const [materials, setMaterials] = useState('Pizarra, cuaderno y materiales del aula')
  const [ownContext, setOwnContext] = useState('')
  const [customSaberes, setCustomSaberes] = useState('')
  const [request, setRequest] = useState('')
  const [materialRequest, setMaterialRequest] = useState('')

  const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null
  const classes = items.filter((item) => item.kind === 'class')
  const children = useMemo(() => selected?.kind === 'class' ? items.filter((item) => item.parentId === selected.id) : [], [items, selected])
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['teacher-library'] }) }
  const createClass = useMutation({
    mutationFn: teacherLibraryApi.generateClass,
    onSuccess: async (item) => { await refresh(); setSelectedId(item.id); toast.success('Clase creada y guardada en tu biblioteca') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const createMaterial = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => teacherLibraryApi.generateMaterial(id, { request: text }),
    onSuccess: async (item) => { await refresh(); setSelectedId(item.id); setMaterialRequest(''); toast.success('Material creado') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const remove = useMutation({ mutationFn: teacherLibraryApi.remove, onSuccess: async () => { setSelectedId(null); await refresh() }, onError: (e) => toast.error(getErrorMessage(e)) })

  const chooseContext = (id: string) => {
    setContextId(id)
    const context = contexts.find((item) => item.id === id)
    if (context) { setGrade(context.grade); setSubject(context.subject); if (!topic) setTopic(context.name || context.situation) }
  }

  return <div className="space-y-6">
    <div><h1 className="flex items-center gap-2 text-2xl font-bold"><Library className="h-6 w-6" /> Biblioteca docente</h1><p className="text-sm text-muted-foreground">Convierte tus planificaciones y saberes en clases listas para aplicar, y luego crea fichas, rúbricas, ejercicios y solucionarios.</p></div>
    <div className="grid gap-6 xl:grid-cols-[390px_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card className="space-y-4 p-4">
          <div><h2 className="font-semibold">Crear una clase</h2><p className="text-xs text-muted-foreground">Puedes partir de AULEKA, pegar tu propio contexto o combinar ambos.</p></div>
          <div className="space-y-1.5"><Label>Planificación de AULEKA (opcional)</Label><Select value={contextId} onValueChange={chooseContext}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sin planificación vinculada</SelectItem>{contexts.map((c) => <SelectItem key={c.id} value={c.id}>{c.subject} · {c.grade} · S{c.weekNumber}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid grid-cols-2 gap-3"><div className="space-y-1.5"><Label>Grado/curso</Label><Input value={grade} onChange={(e) => setGrade(e.target.value)} /></div><div className="space-y-1.5"><Label>Materia</Label><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></div></div>
          <div className="space-y-1.5"><Label>Tema</Label><Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Ej. Fracciones equivalentes" /></div>
          <div className="grid grid-cols-[100px_1fr] gap-3"><div className="space-y-1.5"><Label>Minutos</Label><Input type="number" min="20" max="180" value={duration} onChange={(e) => setDuration(e.target.value)} /></div><div className="space-y-1.5"><Label>Materiales disponibles</Label><Input value={materials} onChange={(e) => setMaterials(e.target.value)} /></div></div>
          <div className="space-y-1.5"><Label>Mis saberes o contenidos</Label><textarea className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm" value={customSaberes} onChange={(e) => setCustomSaberes(e.target.value)} placeholder="Pega aquí tus saberes, destrezas, indicadores o contenidos..." /></div>
          <div className="space-y-1.5"><Label>Mi contexto</Label><textarea className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm" value={ownContext} onChange={(e) => setOwnContext(e.target.value)} placeholder="Características del grupo, restricciones, ejemplo que deseas usar..." /></div>
          <div className="space-y-1.5"><Label>Qué necesitas de la clase</Label><Input value={request} onChange={(e) => setRequest(e.target.value)} placeholder="Ej. práctica en equipos, sin impresiones" /></div>
          <Button className="w-full" loading={createClass.isPending} disabled={!grade.trim() || !subject.trim() || !topic.trim()} onClick={() => createClass.mutate({ planningWeekId: contextId === 'none' ? undefined : contextId, grade, subject, topic, durationMinutes: Number(duration) || 40, availableMaterials: materials, ownContext, customSaberes, request })}><Sparkles className="h-4 w-4" /> Generar clase completa</Button>
        </Card>
        <Card className="p-3"><p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Mis clases</p>{isLoading ? <p className="text-sm">Cargando…</p> : classes.length === 0 ? <p className="text-sm text-muted-foreground">Tu biblioteca todavía está vacía.</p> : <div className="space-y-1">{classes.map((item) => <button key={item.id} onClick={() => setSelectedId(item.id)} className={`w-full rounded-md p-2 text-left text-sm ${selected?.id === item.id ? 'bg-primary/10 text-primary' : 'hover:bg-muted'}`}><span className="block font-medium">{item.title}</span><span className="text-xs text-muted-foreground">{items.filter((x) => x.parentId === item.id).length} materiales</span></button>)}</div>}</Card>
      </div>
      <Card className="min-h-[600px] p-5">{!selected ? <div className="flex h-full min-h-96 flex-col items-center justify-center text-center text-muted-foreground"><BookOpen className="mb-3 h-10 w-10" /><p>Crea una clase para comenzar tu biblioteca.</p></div> : <div className="space-y-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><Badge>{selected.kind === 'class' ? 'Clase' : 'Material'}</Badge><h2 className="mt-2 text-xl font-semibold">{selected.title}</h2></div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => teacherLibraryApi.downloadPdf(selected)}><Download className="h-4 w-4" /> PDF</Button><Button variant="ghost" size="icon" className="text-destructive" onClick={() => confirm('¿Eliminar este elemento?') && remove.mutate(selected.id)}><Trash2 className="h-4 w-4" /></Button></div></div><pre className="whitespace-pre-wrap font-sans text-sm leading-6">{selected.content}</pre>{selected.kind === 'class' && <div className="space-y-3 border-t pt-4"><div><h3 className="font-semibold">Crear material para esta clase</h3><p className="text-xs text-muted-foreground">Pide el producto final: ficha, rúbrica, cuestionario, lectura, organizador o solucionario.</p></div><div className="flex gap-2"><Input value={materialRequest} onChange={(e) => setMaterialRequest(e.target.value)} placeholder="Ej. ficha con 10 ejercicios y solucionario" /><Button loading={createMaterial.isPending} disabled={!materialRequest.trim()} onClick={() => createMaterial.mutate({ id: selected.id, text: materialRequest })}><FilePlus2 className="h-4 w-4" /> Crear</Button></div>{children.length > 0 && <div className="grid gap-2 sm:grid-cols-2">{children.map((item) => <button key={item.id} onClick={() => setSelectedId(item.id)} className="rounded-md border p-3 text-left text-sm hover:border-primary"><span className="font-medium">{item.title}</span></button>)}</div>}</div>}</div>}</Card>
    </div>
  </div>
}
