import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTeacherDefaults } from '@/features/academic/hooks/useTeacherDefaults'
import { activitiesApi } from '@/features/activities/api/activities.api'
import { useGradingConfig } from '@/features/settings/hooks/useSettings'
import { usePermissions } from '@/shared/hooks/usePermissions'
import { getErrorMessage, todayLocalISO } from '@/shared/lib/utils'
import { useAuthStore } from '@/store/auth.store'
import { isModuleEnabled } from '@/shared/lib/modules'
import type { Roster } from './CourseTeams'
import type { Frame } from './display'

type Props = { roster: Roster; view: Frame; badges: number }
export function Evidence(props: Props) {
  const { hasPermission } = usePermissions()
  const modules = useAuthStore((s) => s.user?.institution?.modules ?? null)
  const [open, toggle] = useState(false)
  if (
    !props.roster.course ||
    !hasPermission('activities:write') ||
    !hasPermission('grades:write') ||
    !isModuleEnabled(modules, 'activities') ||
    !isModuleEnabled(modules, 'grades')
  )
    return null
  return (
    <details
      className="panel"
      onToggle={(e) => {
        if (e.currentTarget.open) toggle(true)
      }}
    >
      <summary>Convertir en actividad evaluable</summary>
      {open && <EvidenceForm {...props} />}
    </details>
  )
}

function EvidenceForm({ roster, view, badges }: Props) {
  const qc = useQueryClient()
  const { assignments, periods, assignmentsPending } = useTeacherDefaults()
  const config = useGradingConfig()
  const types = useQuery({ queryKey: ['activity-types'], queryFn: activitiesApi.getTypes })
  const [period, select] = useState('')
  const [kind, choose] = useState('')
  const [insumo, link] = useState('')
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [href, done] = useState('')
  const course = roster.course!
  const options = assignments.filter(
    (a) =>
      a.isActive && (course.startsWith('parallel:') ? a.parallelId === course.slice(9) : a.id === course),
  )
  const [selected, set] = useState('')
  const assignment = options.find((a) => a.id === (selected || course))
  const id = assignment?.id ?? ''
  const insumos = useQuery({
    queryKey: ['insumos', id, period],
    queryFn: () => activitiesApi.getInsumos(id, period),
    enabled: !!id && !!period,
  })
  async function create() {
    if (!assignment || !config.data || busy || !period || !kind) return
    wait(true)
    report('')
    try {
      const activity = await activitiesApi.createActivity({
        name: ('Play · ' + view.title).slice(0, 100),
        description:
          'Actividad de Auleka Play con ' +
          view.total +
          ' retos y ' +
          view.teams.length +
          (view.game === 'corners' ? ' participantes. ' : ' equipos. ') +
          badges +
          ' insignias otorgadas. Evaluación individual a criterio del docente.',
        activityDate: roster.date ?? todayLocalISO(),
        maxScore: config.data.gradingScaleMax ?? 10,
        courseAssignmentId: id,
        academicPeriodId: period,
        activityTypeId: kind,
        insumoId: insumo || undefined,
        metadata: {
          aulekaPlay: {
            game: view.game,
            questions: view.total,
            ...(view.game === 'corners' ? { participants: view.teams.length } : { teams: view.teams.length }),
            badges,
          },
        },
      })
      done('/grades?' + new URLSearchParams({ assignmentId: id, periodId: period, activityId: activity.id }))
      for (const k of ['activities', 'grades-grid']) void qc.invalidateQueries({ queryKey: [k, id, period] })
    } catch (e) {
      report(getErrorMessage(e))
    } finally {
      wait(false)
    }
  }
  if (href)
    return (
      <p>
        Actividad creada sin publicar.{' '}
        <a target="_blank" rel="noreferrer" href={href}>
          Abrir Calificaciones ↗
        </a>
      </p>
    )
  if (assignmentsPending) return <p>Cargando materias…</p>
  if (!options.length) return <p>No tienes materias disponibles para calificar en este curso.</p>
  return (
    <>
      <p>
        {roster.label} · {view.title}
      </p>
      <p>
        Se creará una actividad sin publicar. Las notas individuales se ingresan en Calificaciones. Los puntos
        del equipo no se convierten en notas.
      </p>
      <fieldset disabled={busy}>
        <select
          aria-label="Materia para calificar"
          value={id}
          onChange={(e) => {
            set(e.target.value)
            link('')
          }}
        >
          <option value="">Materia</option>
          {options.map((a) => (
            <option value={a.id} key={a.id}>
              {a.subject?.name ?? 'Materia'}
            </option>
          ))}
        </select>
        <select
          aria-label="Período"
          value={period}
          onChange={(e) => {
            select(e.target.value)
            link('')
          }}
        >
          <option value="">Período abierto</option>
          {periods
            .filter((p) => !p.isClosed)
            .map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
        </select>
        <select aria-label="Tipo de actividad" value={kind} onChange={(e) => choose(e.target.value)}>
          <option value="">Tipo de actividad</option>
          {types.data
            ?.filter((t) => t.isActive && t.code !== 'project')
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </select>
        <select aria-label="Insumo" value={insumo} onChange={(e) => link(e.target.value)}>
          <option value="">Sin insumo</option>
          {insumos.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button disabled={!id || !period || !kind || !config.data || busy} onClick={create}>
          {busy ? 'Creando…' : 'Crear actividad sin publicar'}
        </button>
      </fieldset>
      {(types.isError || config.isError || insumos.isError) && (
        <p>No se pudo consultar la configuración de calificaciones.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
