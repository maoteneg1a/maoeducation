import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { badges } from './Participation'
import { Bank } from './content'
export const games = { race: 'Gran carrera', boxes: 'Cajas misteriosas', corners: 'Cuatro esquinas' }
export type Game = keyof typeof games
export type Frame = {
  title: string
  game: Game
  teams: { name: string; score: number }[]
  total: number
  used: number[]
  phase: 'choose' | 'question' | 'answer' | 'end'
  wrongOptions?: number[]
  badgeCounts?: number[]
  points: number
  question?: Partial<Pick<Bank['items'][number], 'answer' | 'note'>> & { text: string; options: string[] }
}
const base = (import.meta.env.VITE_API_URL ?? '') + '/api/v1/play'
type Link = { code: string; secret: string }
const headers = { 'Content-Type': 'application/json' }
export function useScreen(view: Frame | null) {
  const [room, set] = useState<Link>()
  const [status, report] = useState('')
  const revision = useRef(0)
  async function connect() {
    report('Conectando…')
    try {
      const r = await fetch(base, {
        method: 'POST',
        headers,
        body: JSON.stringify(view),
        signal: AbortSignal.timeout(8000),
      })
      if (!r.ok) throw Error()
      set(await r.json())
      report('')
    } catch {
      report('No se pudo conectar. Puedes continuar en el celular.')
    }
  }
  useEffect(() => {
    if (!room) return
    let active = true
    let timer: number
    const body = JSON.stringify({ revision: ++revision.current, view })
    async function send(link: Link) {
      try {
        const r = await fetch(base + '/' + link.code, {
          method: 'POST',
          headers: { ...headers, Authorization: 'Bearer ' + link.secret },
          body,
          signal: AbortSignal.timeout(5000),
        })
        if (!active) return
        if (!view || r.status === 404 || r.status === 403) {
          set(undefined)
          report(view ? 'Sesión cerrada. Vuelve a conectar.' : '')
          return
        }
        if (!r.ok) throw Error()
        report('')
      } catch {
        if (active) {
          report('Sin conexión. Reintentando…')
          timer = window.setTimeout(() => send(link), 2000)
        }
      }
    }
    void send(room)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [room, view])
  return { room, status, connect }
}
export function Projector({ screen }: { screen: string }) {
  const [code, set] = useState('')
  const [frame, show] = useState<Frame>()
  const [error, report] = useState('')
  const go = useNavigate()
  const join = screen === 'pantalla'
  useEffect(() => {
    if (join) return
    let active = true
    let timer: number
    async function poll() {
      try {
        const r = await fetch(base + '/' + encodeURIComponent(screen), {
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        })
        if (r.status === 404) {
          if (active) {
            show(undefined)
            report('Código incorrecto o partida cerrada.')
          }
          return
        }
        if (!r.ok) throw Error()
        const next = await r.json()
        if (active) {
          show(next)
          report('')
        }
      } catch {
        if (active) report('Reconectando…')
      }
      if (active) timer = window.setTimeout(poll, 1000)
    }
    void poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [screen, join])
  if (join)
    return (
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault()
          go('/play/' + code)
        }}
      >
        <h2>Conecta el proyector</h2>
        <p>En el celular, inicia una partida y pulsa «Conectar pantalla».</p>
        <input
          aria-label="Código de pantalla"
          placeholder="Código de 8 caracteres"
          value={code}
          maxLength={8}
          required
          pattern="[A-F0-9]{8}"
          onChange={(e) => set(e.target.value.trim().toUpperCase())}
        />
        <button className="primary">Ver partida</button>
      </form>
    )
  return (
    <div className="projection">
      {error && (
        <p>
          {error} <a href="/play/pantalla">Cambiar código</a>
        </p>
      )}
      {frame ? <Board view={frame} /> : !error && 'Conectando…'}
    </div>
  )
}
interface AnswerControl {
  active: number
  names: string[]
  individual: boolean
  answers: (number | null | undefined)[]
  pending: number
  focus: (index: number) => void
  record: (index: number, choice: number | null) => void
}
export function Board({
  view: v,
  open,
  control,
}: {
  view: Frame
  open?: (n: number) => void
  control?: AnswerControl
}) {
  const q = v.question
  const max = Math.max(...v.teams.map((t) => t.score))
  return (
    <div className="board">
      <div className="spread">
        <b>{games[v.game]}</b>
        <span>
          {v.title} · {v.used.length}/{v.total}
        </span>
      </div>
      <div className={'scores ' + v.game}>
        {v.teams.map((t, i) => (
          <div key={i}>
            <b>{t.name}</b>
            {v.game === 'race' && (
              <div className="lane">
                <span style={{ left: (100 * t.score) / (100 * v.total) + '%' }}>
                  {['🏎️', '🚙', '🚕', '🚓', '🚜', '🚌'][i % 6]}
                </span>
              </div>
            )}
            <strong>{t.score}</strong>
          </div>
        ))}
      </div>
      {v.phase === 'end' ? (
        <div className="final">
          <div>🏆</div>
          <h2>
            {max
              ? '¡' +
                v.teams
                  .filter((t) => t.score === max)
                  .map((t) => t.name)
                  .join(' y ') +
                '!'
              : 'Fin de la partida'}
          </h2>
          <p>{max ? 'Mejor puntuación · ' + max : 'Gracias por participar'}</p>
          {v.badgeCounts && (
            <div className="play-awards">
              <h3>Insignias de la clase</h3>
              {v.badgeCounts.map((count, i) =>
                count ? (
                  <span key={i}>
                    🏅 {badges[i]} ×{count}
                  </span>
                ) : null,
              )}
            </div>
          )}
        </div>
      ) : v.phase === 'choose' ? (
        <>
          <h2>Elijan una caja</h2>
          <div className="boxes">
            {Array.from({ length: v.total }, (_, i) => (
              <button key={i} disabled={!open || v.used.includes(i)} onClick={() => open?.(i)}>
                {v.used.includes(i) ? '✓' : <>🎁 {i + 1}</>}
              </button>
            ))}
          </div>
        </>
      ) : (
        q && (
          <>
            <small>
              {v.game === 'corners' ? 'Ve a la esquina de tu respuesta · ' : ''}
              {v.points} puntos
            </small>
            <h2>{q.text}</h2>
            {control && (
              <div className="answer-target">
                <label>
                  {control.individual ? 'Alumno' : 'Equipo'}
                  <select value={control.active} onChange={(e) => control.focus(Number(e.target.value))}>
                    {control.names.map((name, i) => {
                      const value = control.answers[i]
                      return (
                        <option key={i} value={i}>
                          {name} ·{' '}
                          {value === undefined
                            ? 'Pendiente'
                            : value === null
                              ? 'Sin respuesta'
                              : 'ABCD'[value]}
                        </option>
                      )
                    })}
                  </select>
                </label>
                <p>
                  Toca la respuesta de <b>{control.names[control.active]}</b>. Tócala de nuevo para borrarla.
                </p>
              </div>
            )}
            <div className="options">
              {q.options.map((s, i) => {
                const text = (
                  <>
                    <b>{'ABCD'[i]}</b>
                    <span>{s}</span>
                  </>
                )
                if (control) {
                  const selected = control.answers[control.active] === i
                  return (
                    <button key={i} aria-pressed={selected} onClick={() => control.record(control.active, i)}>
                      {text}
                      {selected && <strong>●</strong>}
                    </button>
                  )
                }
                const correct = q.answer === i
                const wrong = v.wrongOptions?.includes(i)
                return (
                  <div
                    key={i}
                    className={correct ? 'right' : wrong ? 'wrong' : q.answer === undefined ? '' : 'dim'}
                  >
                    {text}
                    {correct && <strong aria-label="Correcta">✓</strong>}
                    {wrong && <strong aria-label="Incorrecta">✕</strong>}
                  </div>
                )
              })}
            </div>
            {control && (
              <div className="spread">
                <button
                  aria-pressed={control.answers[control.active] === null}
                  onClick={() => control.record(control.active, null)}
                >
                  Sin respuesta · 0 pts
                </button>
                {control.pending > 0 && (
                  <button
                    onClick={() => {
                      const next = control.names.findIndex(
                        (_, i) => i > control.active && control.answers[i] === undefined,
                      )
                      control.focus(
                        next < 0 ? control.names.findIndex((_, i) => control.answers[i] === undefined) : next,
                      )
                    }}
                  >
                    Siguiente pendiente →
                  </button>
                )}
              </div>
            )}
            {q.note && <p>{q.note}</p>}
          </>
        )
      )}
    </div>
  )
}
