import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { Shuffle, Users } from 'lucide-react'
import {
  getAssignments,
  getClassHour,
  getDailyAttendance,
  type AttendanceEntry,
} from '@/features/attendance/api/attendance.api'
import { todayLocalISO } from '@/shared/lib/utils'
import { useAuthStore } from '@/store/auth.store'
import { usePermissions } from '@/shared/hooks/usePermissions'
import { isModuleEnabled } from '@/shared/lib/modules'

const statuses = {
  present: 'Presente',
  late: 'Tarde',
  absent: 'Ausente',
  excused: 'Justificado',
  unknown: 'Sin registro',
}
type Member = { id: string; name: string; status: keyof typeof statuses; team: number | null }
export type Roster = {
  label: string
  course?: string
  courseTitle?: string
  date?: string
  members: Member[]
}

export function distribute(members: Member[], count: number) {
  const players = members.filter((m) => m.team !== null)
  for (let i = players.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[players[i], players[j]] = [players[j], players[i]]
  }
  const allocation = new Map(players.map((player, i) => [player.id, i % count]))
  return members.map((m) => ({ ...m, team: allocation.get(m.id) ?? null }))
}

function participants(entries: AttendanceEntry[]) {
  return entries.map(({ student, record, dailyRecord }): Member => {
    const status = record?.status ?? dailyRecord?.status ?? 'unknown'
    return {
      id: student.id,
      name: [student.profile.lastName, student.profile.firstName].join(' '),
      status,
      team: status === 'absent' || status === 'excused' ? null : 0,
    }
  })
}

export function useCourseAccess() {
  const user = useAuthStore((s) => s.user)
  const { hasAnyRole, hasPermission } = usePermissions()
  return (
    !!user &&
    hasAnyRole('teacher', 'admin', 'rector') &&
    hasPermission('attendance:read') &&
    hasPermission('academic_config:read') &&
    isModuleEnabled(user.institution?.modules ?? null, 'attendance')
  )
}

type Props = { teams: string[]; roster?: Roster; change: (value?: Roster) => void }
export function Groups({ roster, teams }: Pick<Props, 'roster' | 'teams'>) {
  if (!roster) return null
  return (
    <div className="play-groups">
      {teams.map((name, i) => {
        const members = roster.members.filter((m) => m.team === i)
        return (
          <div key={i}>
            <strong>
              {name} · {members.length}
            </strong>
            <p>{members.map((m) => m.name).join(' · ') || 'Sin integrantes'}</p>
          </div>
        )
      })}
    </div>
  )
}

export function CourseTeams({
  teams,
  roster,
  change,
  busy,
  loading,
  institutional,
}: Props & { institutional: boolean; busy: boolean; loading: (value: boolean) => void }) {
  const { state } = useLocation()
  const initial = institutional ? state?.playClass : undefined
  const [manual, write] = useState('')
  const [adjusting, adjust] = useState(false)
  const [open, toggle] = useState(!!initial)
  const [course, select] = useState<string>(initial?.course ?? '')
  const [date, when] = useState<string>(initial?.date ?? todayLocalISO())
  const [hour, period] = useState<number>(initial?.hour ?? 1)
  const [error, report] = useState('')
  const user = useAuthStore((s) => s.user)
  const courses = useQuery({
    queryKey: ['play-classes', user?.institutionId, user?.id],
    enabled: open && !roster,
    queryFn: async () => {
      const list = await getAssignments({ scope: 'consultable' })
      const options = new Map<string, string>()
      for (const a of list) {
        if (
          !a.academicYear.isActive ||
          ('isActive' in a && a.isActive === false) ||
          ('isActive' in a.parallel && a.parallel.isActive === false)
        )
          continue
        const label = a.parallel.level.name + ' ' + a.parallel.name
        if ((a.parallel.attendanceMode ?? a.parallel.level.attendanceMode) === 'daily')
          options.set('parallel:' + a.parallel.id, label + ' · Jornada diaria')
        options.set(a.id, label + ' · ' + a.subject.name)
      }
      return options
    },
  })
  const daily = course.startsWith('parallel:')
  async function load() {
    const title = courses.data?.get(course)
    if (!title || !date) return
    loading(true)
    report('')
    try {
      const entries = daily
        ? await getDailyAttendance(course.slice(9), date)
        : await getClassHour(course, date, hour)
      if (!entries.length) {
        report('No hay estudiantes activos en este curso.')
        return
      }
      change({
        course,
        courseTitle: title,
        date,
        label: title + ' · ' + date + (daily ? '' : ' · Hora ' + hour),
        members: distribute(participants(entries), teams.length),
      })
    } catch {
      report('No se pudo consultar esta lista. Verifica el acceso al curso e inténtalo de nuevo.')
    } finally {
      loading(false)
    }
  }
  if (!roster)
    return (
      <div className="play-course">
        <details>
          <summary>Sortear equipos con una lista de nombres</summary>
          <p>Escribe un nombre por línea. La lista solo se usa en esta pantalla.</p>
          <textarea
            aria-label="Participantes"
            rows={5}
            placeholder={'Ana\nDavid\nValeria'}
            value={manual}
            onChange={(e) => write(e.target.value)}
          />
          <button
            disabled={busy || !manual.trim()}
            onClick={() => {
              const list = manual
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean)
              if (list.length < teams.length) {
                report('Agrega al menos una persona por equipo.')
                return
              }
              const members = list.map(
                (name, i): Member => ({ id: 'manual-' + i, name, status: 'unknown', team: 0 }),
              )
              change({ label: 'Lista manual', members: distribute(members, teams.length) })
              report('')
            }}
          >
            Sortear {teams.length} equipos
          </button>
        </details>
        {error && <p role="alert">{error}</p>}
        {institutional && (
          <button aria-expanded={open} disabled={busy} onClick={() => toggle(!open)}>
            <Users size={18} /> Usar mi curso de Auleka
          </button>
        )}
        {institutional && open && (
          <>
            <p>Consulta la asistencia guardada. Los cambios en Play solo afectan esta partida.</p>
            {courses.isLoading ? (
              <p>Cargando cursos…</p>
            ) : courses.isError ? (
              <button onClick={() => courses.refetch()}>Reintentar carga de cursos</button>
            ) : !courses.data?.size ? (
              <p>No hay clases disponibles en el año activo.</p>
            ) : (
              <>
                <select
                  aria-label="Curso de Auleka"
                  value={course}
                  disabled={busy}
                  onChange={(e) => {
                    select(e.target.value)
                    report('')
                  }}
                >
                  <option value="">Elige curso y materia</option>
                  {[...courses.data].map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="spread">
                  <input
                    type="date"
                    aria-label="Fecha de asistencia"
                    value={date}
                    disabled={busy}
                    onChange={(e) => when(e.target.value)}
                  />
                  {!daily && (
                    <select
                      aria-label="Hora de clase"
                      disabled={busy}
                      value={hour}
                      onChange={(e) => period(Number(e.target.value))}
                    >
                      {Array.from({ length: 20 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          Hora {i + 1}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <button disabled={busy || !courses.data.has(course) || !date} onClick={load}>
                  {busy ? 'Consultando…' : 'Cargar lista y repartir'}
                </button>
              </>
            )}
          </>
        )}
      </div>
    )
  const included = roster.members.filter((m) => m.team !== null).length
  const pending = roster.members.filter((m) => m.status === 'unknown').length
  return (
    <div className="play-course">
      <strong>{roster.label}</strong>
      <p>
        {included} de {roster.members.length} participan · Solo visible para el docente
      </p>
      {roster.course && pending > 0 && (
        <p>{pending} sin registro de asistencia. Se incluyen inicialmente. Revisa la lista antes de jugar.</p>
      )}
      <Groups roster={roster} teams={teams} />
      <button onClick={() => change({ ...roster, members: distribute(roster.members, teams.length) })}>
        <Shuffle size={16} /> Volver a sortear
      </button>
      <button
        onClick={() => {
          change()
          toggle(!!roster.course)
        }}
      >
        Cambiar o quitar lista
      </button>
      <details onToggle={(e) => adjust(e.currentTarget.open)}>
        <summary>Ajustar participantes y equipos</summary>
        {adjusting &&
          roster.members.map((m) => (
            <label key={m.id}>
              <span>
                {m.name}
                {roster.course && <small>{statuses[m.status]}</small>}
              </span>
              <select
                aria-label={'Equipo de ' + m.name}
                value={m.team ?? ''}
                onChange={(e) => {
                  const team = e.target.value === '' ? null : Number(e.target.value)
                  change({
                    ...roster,
                    members: roster.members.map((item) => (item.id === m.id ? { ...item, team } : item)),
                  })
                }}
              >
                <option value="">No juega</option>
                {teams.map((team, i) => (
                  <option key={i} value={i}>
                    {team}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </details>
    </div>
  )
}
