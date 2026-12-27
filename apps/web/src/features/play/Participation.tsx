import { useState } from 'react'
import { z } from 'zod'
import { Dices, Medal, History } from 'lucide-react'
import type { Roster } from './CourseTeams'

export const badges = ['Participación', 'Colaboración', 'Esfuerzo', 'Respuesta acertada'] as const
export type Recognition = { id: string; badge: (typeof badges)[number]; question: number }

export function Participation({
  roster,
  scores,
  labels,
  events,
  change,
  question,
  finished,
}: {
  roster: Roster
  scores?: number[]
  labels: string[]
  events: Recognition[]
  change: (list: Recognition[]) => void
  question: number
  finished: boolean
}) {
  const members = roster.members.filter((m) => m.team !== null)
  const [drawn, draw] = useState<string[]>([])
  const [chosen, pick] = useState('')
  const [rotation, rotate] = useState(0)
  const step = 360 / members.length
  const wheel = members
    .map(
      (m, i) =>
        (drawn.includes(m.id) && m.id !== chosen
          ? '#94a3b8'
          : ['#2563eb', '#16a34a', '#db8315', '#7c3aed'][i % 4]) +
        ' ' +
        i * step +
        'deg ' +
        (i + 1) * step +
        'deg',
    )
    .join(',')
  const remaining = members.filter((m) => !drawn.includes(m.id))
  function spin() {
    const pool = remaining.length ? remaining : members
    const id = pool[Math.floor(Math.random() * pool.length)].id
    const target = 360 - (members.findIndex((m) => m.id === id) + 0.5) * step
    rotate((prev) => Math.ceil(prev / 360) * 360 + 720 + target)
    pick(id)
    draw(remaining.length ? [...drawn, id] : [id])
  }
  const student = members.find((m) => m.id === chosen)
  if (finished)
    return (
      <section className="panel">
        <h3>
          <Medal className="inline" /> {scores ? 'Puntos e insignias' : 'Insignias por alumno'} · Solo docente
        </h3>
        <p>
          {events.length} insignias · {new Set(events.map((e) => e.id)).size} participantes reconocidos
        </p>
        {members.map((m, i) => {
          const earned = events.filter((e) => e.id === m.id)
          if (!scores && !earned.length) return null
          return (
            <div className="play-awards" key={m.id}>
              <b>
                {i + 1}. {m.name}
              </b>{' '}
              {scores && <strong> · {scores[i]} pts</strong>}
              <div>
                {badges.map((b) => {
                  const list = earned.filter((e) => e.badge === b)
                  return list.length ? (
                    <span key={b}>
                      🏅 {b} ×{list.length} · {list.map((e) => 'P' + e.question).join(', ')}
                    </span>
                  ) : null
                })}
              </div>
            </div>
          )
        })}
      </section>
    )
  return (
    <details className="panel">
      <summary>Ruleta y participación · Solo docente ({events.length})</summary>

      <div className="wheel-wrap" aria-hidden="true">
        <div
          className="wheel"
          style={{
            background: 'conic-gradient(' + wheel + ')',
            transform: 'rotate(' + rotation + 'deg)',
          }}
        >
          {members.length <= 30 &&
            members.map((m, i) => (
              <span key={m.id} style={{ transform: 'rotate(' + (i + 0.5) * step + 'deg) translateY(-68px)' }}>
                {i + 1}
              </span>
            ))}
        </div>
        <b className="wheel-number">{student ? members.indexOf(student) + 1 : '?'}</b>
      </div>
      <button onClick={spin}>
        <Dices size={18} />
        {remaining.length ? 'Sortear participante' : 'Iniciar otra vuelta'}
      </button>
      <span>{remaining.length} sin turno</span>
      <select aria-label="Participante" value={chosen} onChange={(e) => pick(e.target.value)}>
        <option value="">O elige quién participó</option>
        {members.map((m, i) => (
          <option key={m.id} value={m.id}>
            {i + 1}. {m.name}
            {scores ? '' : ' · ' + labels[m.team!]}
          </option>
        ))}
      </select>
      {student && (
        <div>
          <h3 key={chosen} className="drawn" aria-live="polite">
            {members.indexOf(student) + 1}. {student.name}
            {scores ? '' : ' · ' + labels[student.team!]}
          </h3>
          <p>Entrega una insignia por la intervención.</p>
          {badges.map((badge) => (
            <button
              key={badge}
              disabled={events.some(
                (e) => e.id === student.id && e.question === question && e.badge === badge,
              )}
              onClick={() => change([...events, { id: student.id, badge, question }])}
            >
              <Medal size={16} />
              {badge}
            </button>
          ))}
        </div>
      )}
      {events.length > 0 && (
        <button onClick={() => change(events.slice(0, -1))}>Deshacer última insignia</button>
      )}
      {!events.length && <p>Aún no hay intervenciones registradas.</p>}
      {members.map((m) => {
        const earned = events.filter((e) => e.id === m.id)
        if (!earned.length) return null
        return (
          <p key={m.id}>
            <b>{m.name}</b> · {earned.map((e) => e.badge + ' (P' + e.question + ')').join(' · ')}
          </p>
        )
      })}
    </details>
  )
}

const result = z.object({
  date: z.string(),
  title: z.string(),
  game: z.string(),
  course: z.string(),
  courseId: z.string(),
  scores: z.array(z.object({ name: z.string(), score: z.number() })),
  participants: z.number(),
  badges: z.number(),
})
export type Result = z.infer<typeof result>
function read(key: string): Result[] {
  try {
    return z.array(result).parse(JSON.parse(localStorage.getItem(key) ?? '[]'))
  } catch {
    return []
  }
}
export function remember(key: string, row: Result) {
  try {
    localStorage.setItem(key, JSON.stringify([row, ...read(key)].slice(0, 100)))
    return true
  } catch {
    return false
  }
}
export function PlayHistory({ storageKey }: { storageKey: string }) {
  const [course, filter] = useState('')
  const [rows, set] = useState(() => read(storageKey))
  if (!rows.length) return null
  return (
    <details className="panel">
      <summary>
        <History size={16} className="inline" /> Historial en este dispositivo ({rows.length})
      </summary>
      <select aria-label="Filtrar por curso" value={course} onChange={(e) => filter(e.target.value)}>
        <option value="">Todos los cursos</option>
        {[...new Map(rows.map((r) => [r.courseId, r.course]))].map(([id, title]) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
      </select>
      {rows
        .filter((r) => !course || r.courseId === course)
        .map((r, i) => (
          <div key={i} className="play-course">
            <strong>
              {r.title} · {r.game}
            </strong>
            <p>
              {new Date(r.date).toLocaleString('es-EC')} · {r.course}
            </p>
            <p>{r.scores.map((s) => s.name + ' ' + s.score).join(' · ')}</p>
            <p>
              {r.participants} participantes reconocidos · {r.badges} insignias
            </p>
          </div>
        ))}
      <button
        onClick={() => {
          if (confirm('¿Borrar todo el historial de Play de este perfil en este dispositivo?')) {
            localStorage.removeItem(storageKey)
            set([])
          }
        }}
      >
        Borrar historial
      </button>
    </details>
  )
}
