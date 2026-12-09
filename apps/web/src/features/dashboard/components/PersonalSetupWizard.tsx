import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BookOpenCheck, CalendarClock, CalendarDays, CheckCircle2, Circle, GraduationCap, Users } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { Button } from '@/shared/components/ui/button'
import { apiGet } from '@/shared/lib/api-client'
import { cn } from '@/shared/lib/utils'
import { usePersonalClasses } from '@/features/personal/hooks/usePersonalClasses'
import { getSchedule } from '@/features/schedules/api/schedules.api'

interface PersonalDashboardStats {
  users: { students: number }
  academic: { activeYear: { periods: number; enrollments: number } | null }
}

/** Asistente mínimo y exclusivo de cuentas personales. Las instituciones usan SetupChecklist. */
export function PersonalSetupWizard() {
  const { data: classes } = usePersonalClasses()
  const { data: stats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => apiGet<PersonalDashboardStats>('dashboard/stats'),
    staleTime: 30_000,
  })
  const { data: schedule = [] } = useQuery({ queryKey: ['schedules'], queryFn: () => getSchedule() })

  if (!classes || !stats) return null

  const items = [
    {
      key: 'classes',
      label: 'Crea tus clases',
      detail: classes.rows.length > 0 ? `${classes.rows.length} configuradas` : 'Indica el grupo y la materia que impartes.',
      done: classes.rows.length > 0,
      link: '/settings/mis-grados',
      icon: GraduationCap,
    },
    {
      key: 'periods',
      label: 'Revisa los trimestres',
      detail: stats.academic.activeYear?.periods ? `${stats.academic.activeYear.periods} períodos listos` : 'Define nombres y fechas del año lectivo.',
      done: (stats.academic.activeYear?.periods ?? 0) > 0,
      link: '/academic/years',
      icon: CalendarDays,
    },
    {
      key: 'grading',
      label: 'Reglas de calificación',
      detail: 'AULEKA aplicó la configuración recomendada; puedes revisarla.',
      done: true,
      link: '/settings/calificacion',
      icon: BookOpenCheck,
    },
    {
      key: 'schedule',
      label: 'Organiza tu horario',
      detail: schedule.length > 0 ? `${schedule.length} bloques de clase` : 'Añade los días y horas de tus clases.',
      done: schedule.length > 0,
      link: '/schedules',
      icon: CalendarClock,
    },
    {
      key: 'students',
      label: 'Agrega estudiantes',
      detail: stats.users.students > 0 ? `${stats.users.students} estudiantes registrados` : 'Agrégalos manualmente o impórtalos desde Excel.',
      done: stats.users.students > 0,
      link: '/enrollment',
      icon: Users,
    },
  ]
  const completed = items.filter((item) => item.done).length
  if (completed === items.length) return null
  const next = items.find((item) => !item.done)!

  return (
    <Card className="border-primary/30 bg-primary/[0.03]">
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <GraduationCap className="h-5 w-5 text-primary" />
          Termina de preparar tu espacio
          <span className="ml-auto text-sm font-normal text-muted-foreground">{completed}/{items.length} listos</span>
        </CardTitle>
        <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${completed / items.length * 100}%` }} /></div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          {items.map((item) => {
            const Icon = item.icon
            return <Link key={item.key} to={item.link} className={cn('flex items-start gap-2 rounded-lg border bg-background p-3 transition-colors hover:border-primary/50', item.done && 'text-muted-foreground')}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-foreground">{item.label}</span><span className="block text-xs">{item.detail}</span></span>
              {item.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <Circle className="h-4 w-4 shrink-0 text-amber-500" />}
            </Link>
          })}
        </div>
        <Button asChild><Link to={next.link}>Continuar configuración</Link></Button>
      </CardContent>
    </Card>
  )
}
