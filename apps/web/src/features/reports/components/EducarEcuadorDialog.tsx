import * as React from 'react'
import { ExternalLink, Puzzle, Upload } from 'lucide-react'
import { toast } from 'sonner'
import type { BoardData } from '@/features/course-boards/api/course-boards.api'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/shared/components/ui/dialog'
import { Label } from '@/shared/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select'

const EXTENSION_STORE_URL = 'https://chromewebstore.google.com/detail/auleka-%C2%B7-conector-educar/jgaapebikkeiijaccjlkeojkdaafgfkd?hl=es'
const EDUCAR_ECUADOR_URL = 'https://academico.educarecuador.gob.ec/'

function sendToConnector(payload: object) {
  return new Promise<void>((resolve, reject) => {
    const requestId = crypto.randomUUID()
    const timeout = window.setTimeout(() => {
      window.removeEventListener('message', receive)
      reject(new Error('No detectamos el conector AULEKA. Instálalo o actualízalo desde Chrome Web Store.'))
    }, 2500)
    function receive(event: MessageEvent) {
      if (event.source !== window || event.origin !== window.location.origin || event.data?.type !== 'AULEKA_EDUCAR_ECUADOR_READY' || event.data.requestId !== requestId) return
      window.clearTimeout(timeout)
      window.removeEventListener('message', receive)
      if (event.data.ok) resolve()
      else reject(new Error(event.data.error || 'El conector no pudo recibir los promedios'))
    }
    window.addEventListener('message', receive)
    window.postMessage({ type: 'AULEKA_EDUCAR_ECUADOR_PREPARE', requestId, payload }, window.location.origin)
  })
}

export function EducarEcuadorDialog({ matrix, periodId }: { matrix: BoardData['matrix']; periodId: string }) {
  const [open, setOpen] = React.useState(false)
  const [subjectId, setSubjectId] = React.useState('')
  const numericSubjects = matrix.subjects.filter((item) => !item.isQualitative)
  const subject = numericSubjects.find((item) => item.id === subjectId)
  const readyRows = subject ? matrix.rows.filter((row) => row.dni && row.grades.find((grade) => grade.assignmentId === subject.id)?.value != null) : []
  const missingDni = subject ? matrix.rows.filter((row) => !row.dni && row.grades.find((grade) => grade.assignmentId === subject.id)?.value != null).length : 0
  const missingGrade = subject ? matrix.rows.filter((row) => row.dni && row.grades.find((grade) => grade.assignmentId === subject.id)?.value == null).length : 0

  async function continueToEducarEcuador() {
    if (!subject || readyRows.length === 0) {
      toast.error('Selecciona una materia con promedios y cédulas disponibles')
      return
    }
    const parallelParts = matrix.parallelName.split(/\s+/)
    const parallel = parallelParts[parallelParts.length - 1] ?? ''
    const payload = {
      format: 'auleka-educarecuador-grades',
      version: 1,
      exportedAt: new Date().toISOString(),
      gradeType: 'trimester_final_average',
      periodId,
      subject: subject.name,
      level: matrix.parallelName.replace(/\s+[^\s]+$/, '').trim() || matrix.parallelName,
      parallel,
      academicYear: matrix.yearName,
      grades: readyRows.map((row) => ({
        dni: row.dni,
        name: row.name,
        grade: Number(row.grades.find((grade) => grade.assignmentId === subject.id)!.value!.toFixed(2)),
      })),
    }
    const portal = window.open('about:blank', '_blank')
    try {
      await sendToConnector(payload)
      toast.success(`${readyRows.length} promedios enviados al conector`)
      if (portal) portal.location.href = EDUCAR_ECUADOR_URL
      else window.open(EDUCAR_ECUADOR_URL, '_blank', 'noopener,noreferrer')
    } catch (error) {
      portal?.close()
      toast.error(error instanceof Error ? error.message : 'No pudimos comunicarnos con el conector')
    }
  }

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button"><Upload className="h-4 w-4" /> Subir a Educar Ecuador</Button></DialogTrigger>
    <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Subir promedios a Educar Ecuador</DialogTitle>
        <DialogDescription>AULEKA prepara los promedios del trimestre. La extensión los coloca en el portal oficial después de que tú revises las coincidencias.</DialogDescription>
      </DialogHeader>

      <div className="space-y-5">
        <section className="space-y-2 rounded-lg border p-4">
          <div className="flex items-center gap-2 font-semibold"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">1</span> Elige la materia</div>
          <div className="pl-8">
            <Label>Materia cuyos promedios vas a subir</Label>
            <Select value={subjectId} onValueChange={setSubjectId}><SelectTrigger className="mt-1"><SelectValue placeholder="Selecciona una materia numérica" /></SelectTrigger><SelectContent>{numericSubjects.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select>
            {numericSubjects.length === 0 && <p className="mt-2 text-xs text-amber-700">Este curso no tiene materias numéricas compatibles con la carga.</p>}
            {subject && <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
              <span className="rounded-md bg-emerald-50 px-3 py-2 text-emerald-800"><strong>{readyRows.length}</strong> listos</span>
              <span className="rounded-md bg-amber-50 px-3 py-2 text-amber-800"><strong>{missingDni}</strong> sin cédula</span>
              <span className="rounded-md bg-slate-100 px-3 py-2 text-slate-700"><strong>{missingGrade}</strong> sin promedio</span>
            </div>}
            <Button className="mt-3 w-full sm:w-auto" disabled={!subject || readyRows.length === 0} onClick={() => void continueToEducarEcuador()}><ExternalLink className="h-4 w-4" /> Continuar en Educar Ecuador</Button>
          </div>
        </section>

        <section className="rounded-lg border p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">2</span><div><p className="font-semibold">Instala el conector AULEKA</p><p className="text-sm text-muted-foreground">Se instala una sola vez desde Chrome Web Store. Si ya lo tienes, continúa al siguiente paso.</p></div></div>
            <Button variant="outline" asChild className="w-full shrink-0 sm:w-auto"><a href={EXTENSION_STORE_URL} target="_blank" rel="noreferrer"><Puzzle className="h-4 w-4" /> Ver en Chrome Web Store</a></Button>
          </div>
        </section>

        <section className="space-y-2 rounded-lg border p-4">
          <div className="flex items-center gap-2 font-semibold"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">3</span> Revisa y carga</div>
          <div className="space-y-2 pl-8 text-sm text-muted-foreground">
            <ol className="list-decimal space-y-1 pl-5">
              <li>AULEKA abrirá Educar Ecuador después de enviar los promedios al conector.</li>
              <li>En el portal abre la misma materia, grado, paralelo y trimestre.</li>
              <li>Abre el conector AULEKA; los promedios ya estarán listos.</li>
              <li>Revisa encontrados, bloqueados y ausentes antes de confirmar.</li>
              <li>Pulsa <strong>Cargar notas confirmadas</strong>.</li>
            </ol>
            <Button variant="outline" asChild className="w-full sm:w-auto"><a href={EDUCAR_ECUADOR_URL} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> Abrir Educar Ecuador</a></Button>
          </div>
        </section>

        <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">AULEKA no solicita ni almacena tu contraseña de Educar Ecuador. El conector no modifica campos bloqueados y exige revisar la materia y el grado antes de habilitar la carga.</p>
      </div>
    </DialogContent>
  </Dialog>
}
