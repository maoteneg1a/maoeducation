import { useQuery } from '@tanstack/react-query'
import { useId, useState, type ElementType, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, CalendarDays, CheckCircle2, ChevronDown, ClipboardCheck, ClipboardList, Clock, GraduationCap } from 'lucide-react'
import { Badge } from '@/shared/components/ui/badge'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { apiGet } from '@/shared/lib/api-client'
import { formatDate, todayLocalISO } from '@/shared/lib/utils'

interface TeacherTodayData {
  date: string
  period: { id: string; name: string } | null
  classes: Array<{
    courseAssignmentId: string
    startTime: string
    endTime: string
    room: string | null
    subject: string
    label: string
    attendanceMode: 'daily' | 'per_subject'
    attendanceTaken: boolean
  }>
  dailyAttendance: Array<{ parallelId: string; label: string; taken: boolean }>
  pendingGrading: Array<{
    activityId: string
    activityName: string
    courseAssignmentId: string
    periodId: string
    label: string
    subject: string
    graded: number
    total: number
  }>
  tasksDue: Array<{ id: string; title: string; dueDate: string; isPublished: boolean; subject: string; label: string }>
}

/** Panel "Hoy" del docente: todo lo accionable del día con enlace directo. */
export function TeacherToday() {
  const detailId = useId()
  const [expanded, setExpanded] = useState<'classes' | 'grades' | 'tasks' | null>(null)
  const date = todayLocalISO()
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-teacher-today', date],
    queryFn: () => apiGet<TeacherTodayData>('dashboard/teacher-today', { date }),
    staleTime: 0,
    refetchOnMount: 'always',
  })

  if (isLoading) return <Skeleton className="h-40 rounded-xl md:h-28" />
  if (!data) return null

  const perSubjectClasses = data.classes.filter((c) => c.attendanceMode === 'per_subject')
  const pendingAttendance =
    perSubjectClasses.filter((c) => !c.attendanceTaken).length + data.dailyAttendance.filter((d) => !d.taken).length

  const panels: Array<{ id: 'classes' | 'grades' | 'tasks'; icon: ElementType; label: string; detail: string; count: number; content: ReactNode }> = [
    {
      id: 'classes', icon: CalendarClock, label: 'Clases',
      detail: pendingAttendance > 0 ? `${pendingAttendance} sin asistencia` : 'Asistencia al día',
      count: data.dailyAttendance.length + perSubjectClasses.length,
      content: data.classes.length === 0 && data.dailyAttendance.length === 0 ? (
        <Empty>No tienes clases en el horario de hoy.</Empty>
      ) : <ul className="divide-y">
        {data.dailyAttendance.map((d) => <Row key={d.parallelId} to={`/attendance?parallel=${d.parallelId}&date=${data.date}`} primary={`Asistencia diaria · ${d.label}`} secondary="Como tutor/a" status={<AttendanceStatus taken={d.taken} />} />)}
        {perSubjectClasses.map((c) => <Row key={`${c.courseAssignmentId}-${c.startTime}`} to={`/attendance?ca=${c.courseAssignmentId}&date=${data.date}`} primary={`${c.startTime}–${c.endTime} · ${c.subject}`} secondary={`${c.label}${c.room ? ` · ${c.room}` : ''}`} status={<AttendanceStatus taken={c.attendanceTaken} />} />)}
      </ul>,
    },
    {
      id: 'grades', icon: GraduationCap, label: 'Notas', count: data.pendingGrading.length,
      detail: data.pendingGrading.length ? 'Pendientes de calificar' : 'Todo calificado',
      content: data.pendingGrading.length === 0 ? <Empty><CheckCircle2 className="mr-1 inline h-4 w-4 text-green-600" aria-hidden />Todas tus actividades están calificadas.</Empty> : <ul className="divide-y">
        {data.pendingGrading.map((a) => <Row key={a.activityId} to={`/grades?assignmentId=${a.courseAssignmentId}&periodId=${a.periodId}&activityId=${a.activityId}`} primary={a.activityName} secondary={`${a.subject} · ${a.label}`} status={<span className="text-xs tabular-nums text-muted-foreground">{a.graded}/{a.total}</span>} />)}
      </ul>,
    },
    {
      id: 'tasks', icon: ClipboardList, label: 'Deberes', count: data.tasksDue.length,
      detail: data.tasksDue.length ? 'Vencen esta semana' : 'Sin vencimientos',
      content: data.tasksDue.length === 0 ? <Empty>No hay deberes por vencer en los próximos 7 días.</Empty> : <ul className="divide-y">
        {data.tasksDue.map((t) => <Row key={t.id} to="/tasks" primary={t.title} secondary={`${t.subject} · ${t.label} · entrega ${formatDate(t.dueDate)}`} status={!t.isPublished ? <Badge variant="secondary">Borrador</Badge> : undefined} />)}
      </ul>,
    },
  ]
  const selected = panels.find((panel) => panel.id === expanded)

  return (
    <section
      className="overflow-hidden rounded-xl border border-sky-700/10 bg-sky-50 text-sky-950 dark:border-sky-300/15 dark:bg-sky-950 dark:text-sky-100"
      aria-labelledby="teacher-today-title"
    >
      <div className="flex items-center justify-between gap-3 px-3 py-2.5 sm:px-4">
        <h2 id="teacher-today-title" className="flex shrink-0 items-center gap-2 text-base font-semibold">
          <CalendarDays className="h-5 w-5 text-sky-700 dark:text-sky-300" aria-hidden /> Hoy
        </h2>
        {data.period && <span className="min-w-0 break-words text-right text-xs text-sky-800 dark:text-sky-200">{data.period.name}</span>}
      </div>

      <div className="divide-y divide-sky-900/10 border-t border-sky-900/10 dark:divide-sky-200/15 dark:border-sky-200/15 md:grid md:grid-cols-3 md:divide-x md:divide-y-0">
        {panels.map(({ id, icon: Icon, label, detail, count }) => {
          const active = expanded === id
          return (
            <button
              key={id}
              type="button"
              aria-expanded={active}
              aria-controls={detailId}
              onClick={() => setExpanded(active ? null : id)}
              className={`flex min-h-10 w-full min-w-0 items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-sky-100/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-600 dark:hover:bg-sky-900/70 sm:px-4 ${active ? 'bg-sky-100/75 dark:bg-sky-900/70' : ''}`}
            >
              <Icon className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
                <span className="text-sm font-semibold">{label}</span>
                <span className="text-xs text-sky-800 dark:text-sky-200">{detail}</span>
              </span>
              <span className="shrink-0 text-sm font-bold tabular-nums">{count}</span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-sky-700 transition-transform dark:text-sky-300 ${active ? 'rotate-180' : ''}`} aria-hidden />
            </button>
          )
        })}
      </div>

      <div
        id={detailId}
        hidden={!selected}
        role="region"
        aria-label={selected ? `Detalle de ${selected.label}` : undefined}
        className="border-t border-sky-900/10 px-3 py-1 dark:border-sky-200/15 sm:px-4"
      >
        {selected?.content}
      </div>
    </section>
  )
}

function Row({ to, primary, secondary, status }: { to: string; primary: string; secondary: string; status?: ReactNode }) {
  return (
    <li>
      <Link to={to} className="flex items-center gap-3 rounded-md px-1 py-2 hover:bg-sky-100/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:hover:bg-sky-900/70">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium [overflow-wrap:anywhere]">{primary}</p>
          <p className="text-xs text-sky-800 [overflow-wrap:anywhere] dark:text-sky-200">{secondary}</p>
        </div>
        {status && <span className="shrink-0">{status}</span>}
      </Link>
    </li>
  )
}

function AttendanceStatus({ taken }: { taken: boolean }) {
  return taken ? (
    <Badge variant="success" className="gap-1"><ClipboardCheck className="h-3 w-3" aria-hidden />Tomada</Badge>
  ) : (
    <Badge variant="outline" className="gap-1 border-amber-300 bg-amber-50 text-amber-800"><Clock className="h-3 w-3" aria-hidden />Pendiente</Badge>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-3 text-sm text-muted-foreground">{children}</p>
}
