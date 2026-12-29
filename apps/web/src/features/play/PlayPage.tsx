import { useLibrary, saveResource, type Library } from './community'
import { apiGet, apiPut } from '@/shared/lib/api-client'
import { toast } from 'sonner'
import { usePlaySound } from './PlaySound'
import { useLayoutEffect, useMemo, useState } from 'react'
import { Link, useParams, useLocation } from 'react-router-dom'
import { Monitor, Plus, Gamepad2, Users, LibraryBig, Check } from 'lucide-react'
import { Bank, empty, key, samples, savedBanks } from './content'
import { Board, Frame, Game, games, Projector, useScreen } from './display'
import { Editor } from './Editor'
import { useAuthStore } from '@/store/auth.store'
import { CourseTeams, Groups, distribute, useCourseAccess, type Roster } from './CourseTeams'
import { Participation, PlayHistory, remember, badges, type Recognition } from './Participation'
import { Evidence } from './Evidence'
import { ControllerArt, GameArt } from './PlayArt'
import './play.css'

const names = ['Leones', 'Tigres', 'Águilas', 'Delfines', 'Osos', 'Lobos']
const choices = [
  { id: 'race', description: 'Cada acierto acelera tu vehículo.' },
  { id: 'boxes', description: 'Abre una sorpresa de 100 a 300 puntos.' },
  { id: 'corners', description: 'Cada alumno elige su esquina y suma puntos.' },
] as const
type Round = {
  used: number[]
  phase: Frame['phase']
  points: number
  scores: number[]
  responses: (number | null)[]
}
function Teacher({ library, embedded = false }: { library?: Library; embedded?: boolean }) {
  const institutional = !!library
  const user = useAuthStore((s) => s.user)
  const sound = usePlaySound(
    library && {
      sound: library.sound,
      save: async (sound) => {
        try {
          await apiPut('community/sound', { sound })
        } catch {
          toast.error('El sonido cambió solo para esta sesión. No se pudo sincronizar.')
        }
      },
    },
  )
  const historyKey =
    'auleka.play.history.v1.' + (institutional ? user?.institutionId + '.' + user?.id : 'free')
  const { state } = useLocation()
  const [events, recognize] = useState<Recognition[]>([])
  const [recorded, mark] = useState(true)
  const [step, setStep] = useState<'bank' | 'game' | 'players' | 'groups'>(
    institutional && state?.onlyGroups ? 'groups' : 'bank',
  )
  const onlyGroups = step === 'groups'
  const bankKey = institutional ? key + '.' + user?.institutionId + '.' + user?.id : key
  const [local, store] = useState(() => savedBanks(bankKey))
  const [quota, setQuota] = useState(library?.quota)
  const [cloud, setCloud] = useState(library?.banks ?? [])
  const [guestBanks] = useState(() => (library ? savedBanks() : []))
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const saved = [...cloud.map((b) => b.content), ...local]
  const [index, select] = useState(() => {
    const pos = cloud.findIndex((b) => b.id === state?.bankId)
    return pos === -1 ? 0 : samples.length + pos
  })
  const [draft, edit] = useState<Bank | undefined>(() =>
    institutional && typeof state?.playTopic === 'string'
      ? { title: state.playTopic.trim().slice(0, 90), items: [empty()] }
      : undefined,
  )
  const [game, choose] = useState<Game>('race')
  const [quantity, size] = useState('')
  const count = /^[1-9]\d{0,2}$/.test(quantity) && Number(quantity) <= 300 ? Number(quantity) : 0
  const [teams, rename] = useState(names)
  const canUseCourse = useCourseAccess()
  const [loadingRoster, setLoadingRoster] = useState(false)
  const [roster, setRoster] = useState<Roster>()
  const labels = Array.from({ length: count }, (_, i) => teams[i]?.trim() || names[i] || 'Equipo ' + (i + 1))
  const duplicate = new Set(labels.map((n) => n.toLowerCase())).size !== count
  const emptyGroup =
    roster && new Set(roster.members.filter((m) => m.team !== null).map((m) => m.team)).size !== count
  const individual = !onlyGroups && game === 'corners'
  const players = roster?.members.filter((m) => m.team !== null) ?? []
  const ready = individual ? players.length > 0 && players.length <= 300 : count && !duplicate && !emptyGroup
  function preparePlayers(next: Game, groups = false) {
    if (individual && (groups || next !== 'corners') && roster && count && emptyGroup)
      setRoster({ ...roster, members: distribute(roster.members, count) })
    setStep(groups ? 'groups' : 'players')
    choose(next)
  }
  function changeCount(value: string) {
    size(value)
    const n = Number(value)
    if (roster && Number.isInteger(n) && n > 0 && n <= 300)
      setRoster({ ...roster, members: distribute(roster.members, n) })
  }
  // undefined = pendiente, null = el docente registró que no hubo respuesta.
  const [answers, setAnswers] = useState<(number | null | undefined)[]>([])
  const [active, focusRespondent] = useState(0)
  const [round, set] = useState<Round>()
  const bank = [...samples, ...saved][index]
  const incomplete = bank.items.some((item) => !item.options.length)
  const q = round && bank.items[round.used[round.used.length - 1]]
  const results = round?.phase === 'end' ? events : undefined
  const view = useMemo<Frame | null>(
    () =>
      round
        ? {
            game,
            title: bank.title,
            total: bank.items.length,
            used: round.used,
            points: round.points,
            phase: round.phase,
            teams: round.scores.map((score, i) => ({
              name: individual
                ? 'Participante ' + (i + 1)
                : teams[i]?.trim() || names[i] || 'Equipo ' + (i + 1),
              // El acumulado se consolida al avanzar. Las correcciones solo cambian esta pregunta.
              score:
                score + (round.phase === 'answer' && q && round.responses[i] === q.answer ? round.points : 0),
            })),
            wrongOptions:
              round.phase === 'answer' && q
                ? q.options.flatMap((_, i) => (i !== q.answer && round.responses.includes(i) ? [i] : []))
                : undefined,
            badgeCounts: results?.length
              ? badges.map((b) => results.filter((e) => e.badge === b).length)
              : undefined,
            question:
              q && round.phase === 'question'
                ? { text: q.text, options: q.options }
                : round.phase === 'answer'
                  ? q
                  : undefined,
          }
        : null,
    [round, game, bank, teams, q, individual, results],
  )
  const { room, connect, status } = useScreen(view)
  useLayoutEffect(() => {
    if (round?.phase === 'answer') {
      document.querySelector('.auleka-play .board .options')?.scrollIntoView({ block: 'center' })
    } else {
      const container = document.querySelector('.auleka-play')
      if (embedded) container?.scrollIntoView({ block: 'start' })
      else container?.scrollTo(0, 0)
    }
  }, [draft, step, round?.phase, round?.used.length])
  async function refreshBanks() {
    setRefreshing(true)
    try {
      const latest = await apiGet<Library>('community/me')
      const position = index - samples.length
      const current = cloud[position]
      // Conserva la selección por id aunque el servidor devuelva otro orden.
      if (current) {
        const next = latest.banks.findIndex((b) => b.id === current.id)
        select(next < 0 ? 0 : samples.length + next)
      } else if (position >= cloud.length) {
        select(index + latest.banks.length - cloud.length)
      }
      setQuota(latest.quota)
      setCloud(latest.banks)
      toast.success('Bancos de tu cuenta actualizados.')
    } catch {
      toast.error('No se pudieron actualizar los bancos. Vuelve a intentarlo.')
    } finally {
      setRefreshing(false)
    }
  }
  function start() {
    if (step !== 'players' || !ready || incomplete || loadingRoster) return
    sound.play('start')
    recognize([])
    setAnswers([])
    focusRespondent(0)
    const boxes = game === 'boxes'
    set({
      used: boxes ? [] : [0],
      phase: boxes ? 'choose' : 'question',
      points: 100,
      scores: Array(individual ? players.length : count).fill(0),
      responses: [],
    })
  }
  if (draft)
    return (
      <Editor
        initial={draft}
        saving={saving}
        account={institutional}
        cancel={() => edit(undefined)}
        save={async (value) => {
          if (library) {
            const existing = draft === bank ? cloud[index - samples.length] : undefined
            setSaving(true)
            try {
              const result = await saveResource(value, existing)
              if (!existing) setQuota(result.quota)
              setCloud(existing ? cloud.map((b) => (b.id === existing.id ? result : b)) : [...cloud, result])
              if (!existing) select(samples.length + cloud.length)
              edit(undefined)
              toast.success('Banco guardado en tu cuenta. Los cambios son privados.')
            } catch (error) {
              toast.error(error instanceof Error ? error.message : 'No se pudo guardar el banco.')
            } finally {
              setSaving(false)
            }
            return
          }
          const next = [...saved]
          const pos = index >= samples.length && draft === bank ? index - samples.length : next.length
          next[pos] = value
          try {
            localStorage.setItem(bankKey, JSON.stringify(next))
          } catch {
            alert('No se pudo guardar. Revisa el espacio de este navegador.')
            return
          }
          store(next)
          select(samples.length + pos)
          edit(undefined)
        }}
      />
    )
  if (round && view) {
    const last = round.used.length === bank.items.length
    const respondents = individual ? players.map((m, i) => i + 1 + '. ' + m.name) : labels
    const canReveal = answers.some((value) => value !== undefined)
    const answered = round.responses.filter((value) => value !== null).length
    function record(i: number, value: number | null) {
      focusRespondent(i)
      setAnswers((previous) => {
        const next = previous.slice()
        next[i] = previous[i] === value ? undefined : value
        return next
      })
    }
    function reveal() {
      if (!round || !q || round.phase !== 'question' || !canReveal) return
      sound.play('reveal')
      set({ ...round, phase: 'answer', responses: respondents.map((_, i) => answers[i] ?? null) })
    }
    const scored = round.phase === 'answer' && round.responses.length === respondents.length
    function advance() {
      if (!round || !view || !scored) return
      setAnswers([])
      focusRespondent(0)
      if (last) sound.play('finish')
      if (last)
        mark(
          remember(historyKey, {
            date: new Date().toISOString(),
            title: bank.title,
            game: games[game],
            course: roster?.courseTitle ?? 'Modo libre',
            courseId: roster?.course ?? 'free',
            scores: view.teams,
            participants: new Set(events.map((e) => e.id)).size,
            badges: events.length,
          }),
        )
      set({
        ...round,
        responses: [],
        scores: view.teams.map((t) => t.score),
        phase: last ? 'end' : game === 'boxes' ? 'choose' : 'question',
        used: last || game === 'boxes' ? round.used : [...round.used, round.used.length],
      })
    }
    return (
      <>
        <div className="spread">
          {sound.control}
          {room ? (
            <span>
              En /play/pantalla usa <b>{room.code}</b>
            </span>
          ) : (
            <button disabled={status === 'Conectando…'} onClick={connect}>
              <Monitor size={18} /> Conectar pantalla
            </button>
          )}
          <button
            onClick={() => {
              if (round.phase === 'end' || confirm('¿Cerrar la partida y desconectar la pantalla?'))
                set(undefined)
            }}
          >
            Salir
          </button>
        </div>
        {status && <p>{status}</p>}
        {roster && !individual && (
          <details>
            <summary>Mis equipos · Solo docente</summary>
            <Groups roster={roster} teams={labels} />
          </details>
        )}
        <Board
          view={view}
          control={
            round.phase === 'question'
              ? {
                  names: respondents,
                  active,
                  answers,
                  focus: focusRespondent,
                  record,
                  individual,
                }
              : undefined
          }
          open={(i) => {
            sound.play('box')
            set({
              ...round,
              used: [...round.used, i],
              phase: 'question',
              points: (1 + Math.floor(Math.random() * 3)) * 100,
            })
          }}
        />
        {round.phase === 'question' && q && (
          <section className="panel">
            <p role="status">
              {canReveal
                ? 'Ya puedes revelar o registrar otra respuesta. Quienes no participaron conservan su puntaje.'
                : 'Marca una respuesta para revelar. Si nadie contestó, elige «Sin respuesta».'}
            </p>
            <button className="primary" disabled={!canReveal} onClick={reveal}>
              Revelar respuesta
            </button>
            <h3>Respuestas · Solo docente</h3>
            <div className="play-answers">
              {respondents.map((name, i) => (
                <div key={i}>
                  <b>{name}</b>
                  <span>
                    {q.options.map((option, j) => (
                      <button
                        key={j}
                        title={option}
                        aria-label={name + ' · ' + 'ABCD'[j]}
                        aria-pressed={answers[i] === j}
                        onClick={() => record(i, j)}
                      >
                        {'ABCD'[j]}
                      </button>
                    ))}
                    <button
                      className="skip-answer"
                      aria-label={name + ' · Sin respuesta'}
                      aria-pressed={answers[i] === null}
                      onClick={() => record(i, null)}
                    >
                      Sin respuesta
                    </button>
                  </span>
                </div>
              ))}
            </div>
            <details>
              <summary>Solo docente · Consultar respuesta</summary>
              <p>
                {'ABCD'[q.answer] + ' · ' + q.options[q.answer]} {q.note}
              </p>
            </details>
          </section>
        )}
        {round.phase === 'answer' && q && (
          <section className="panel">
            <h3 role="status">
              {answered
                ? `Aciertos: ${round.responses.filter((value) => value === q.answer).length} de ${answered} · Puntos asignados`
                : 'Sin respuestas · 0 puntos'}
            </h3>
            <p>Si registraste otra letra, corrígela aquí. El marcador se recalcula al instante.</p>
            <div className="play-review">
              {respondents.map((name, i) => {
                const response = round.responses[i]
                const correct = response === q.answer
                return (
                  <div
                    key={i}
                    className={correct ? 'is-correct' : response === null ? 'is-empty' : 'is-wrong'}
                  >
                    <b>{name}</b>
                    <select
                      aria-label={'Corregir respuesta de ' + name}
                      value={response ?? ''}
                      onChange={(e) => {
                        const responses = round.responses.slice()
                        responses[i] = e.target.value === '' ? null : Number(e.target.value)
                        set({ ...round, responses })
                      }}
                    >
                      {q.options.map((_, j) => (
                        <option key={j} value={j}>
                          {'ABCD'[j]}
                        </option>
                      ))}
                      <option value="">Sin respuesta</option>
                    </select>
                    <strong>{correct ? '✓ +' + round.points : response === null ? '— 0' : '✕ 0'} pts</strong>
                  </div>
                )
              })}
            </div>
            <button className="primary" disabled={!scored} onClick={advance}>
              {last ? 'Ver resultados' : game === 'boxes' ? 'Elegir otra caja' : 'Siguiente pregunta'} →
            </button>
          </section>
        )}
        {roster && (
          <Participation
            roster={roster}
            labels={individual ? [] : labels}
            scores={individual ? view.teams.map((t) => t.score) : undefined}
            events={events}
            change={recognize}
            question={round.used.length + (round.phase === 'choose' ? 1 : 0)}
            finished={round.phase === 'end'}
            key={round.phase === 'end' ? 'results' : 'turn'}
          />
        )}
        {round.phase === 'end' && !recorded && <p>No se pudo guardar el historial en este dispositivo.</p>}
        {round.phase === 'end' && institutional && roster && (
          <Evidence roster={roster} view={view} badges={events.length} />
        )}
        {round.phase === 'end' && (
          <button className="primary" onClick={start}>
            Volver a jugar
          </button>
        )}
      </>
    )
  }
  return (
    <>
      <div className="play-banner">
        <ControllerArt />
        <div>
          <h1>{onlyGroups ? 'Formar equipos' : 'Preparar partida'}</h1>
          <div className="switch">
            <button
              disabled={loadingRoster}
              aria-pressed={!onlyGroups}
              onClick={() => {
                if (onlyGroups) setStep('bank')
              }}
            >
              <Gamepad2 size={18} /> Jugar
            </button>
            <button
              disabled={loadingRoster || refreshing}
              aria-pressed={onlyGroups}
              onClick={() => preparePlayers(game, true)}
            >
              <Users size={17} /> Solo equipos
            </button>
          </div>
        </div>
      </div>
      {!onlyGroups && (
        <nav className="play-steps" aria-label="Preparar partida">
          <button
            aria-current={step === 'bank' ? 'step' : undefined}
            disabled={loadingRoster || step === 'bank'}
            onClick={() => setStep('bank')}
          >
            <span>{step === 'bank' ? 1 : <Check size={16} />}</span> Banco
          </button>
          <button
            aria-current={step === 'game' ? 'step' : undefined}
            disabled={loadingRoster || refreshing || incomplete || step === 'game'}
            onClick={() => setStep('game')}
          >
            <span>{step === 'players' ? <Check size={16} /> : 2}</span> Juego
          </button>
          <button disabled aria-current={step === 'players' ? 'step' : undefined}>
            <span>3</span> {step === 'players' && !individual ? 'Equipos' : 'Participantes'}
          </button>
        </nav>
      )}
      {step === 'bank' && (
        <section className="panel bank-picker">
          <h3>
            <LibraryBig size={20} /> Banco de preguntas
          </h3>
          {quota && <p>Starter · {quota.count} de {quota.limit} bancos nuevos este mes. Editar o jugar no usa cupos. <a href="/subscription">Ver Pro</a></p>}
          {library ? (
            <div className="spread">
              <p>Mi cuenta · {cloud.length} bancos privados o compartidos</p>
              <button disabled={refreshing} onClick={refreshBanks}>
                {refreshing ? 'Actualizando…' : 'Actualizar bancos'}
              </button>
            </div>
          ) : (
            <p>Modo libre · Los bancos se guardan solo en este navegador.</p>
          )}
          <select
            disabled={refreshing}
            aria-label="Banco de preguntas"
            value={index}
            onChange={(e) => select(Number(e.target.value))}
          >
            {[...samples, ...saved].map((b, i) => (
              <option key={i} value={i}>
                {b.title} · {b.items.length}
                {library &&
                  i >= samples.length &&
                  (i < samples.length + cloud.length ? ' · Mi cuenta' : ' · Este dispositivo')}
              </option>
            ))}
          </select>
          <button disabled={refreshing} onClick={() => edit(bank)}>
            {index < samples.length ? 'Ver y copiar' : 'Revisar y editar'}
          </button>
          <button disabled={refreshing} onClick={() => edit({ title: '', items: [empty()] })}>
            <Plus size={16} /> Crear o importar
          </button>
          {incomplete && (
            <p role="status">
              Este banco conserva preguntas sin opciones. En «Revisar y editar», completa las cuatro opciones
              y marca la correcta antes de jugar.
            </p>
          )}
          {library && index >= samples.length + cloud.length && (
            <p>
              Este banco está en este dispositivo. Para copiarlo a tu cuenta, abre «Revisar y editar» y
              guárdalo.
            </p>
          )}
          {guestBanks.length > 0 && (
            <details>
              <summary>Importar del modo libre de este dispositivo</summary>
              <p>
                Estos bancos pueden pertenecer a otras personas que usan este navegador. Revisa el contenido y
                guarda únicamente los tuyos.
              </p>
              {guestBanks.map((b, i) => (
                <button key={i} disabled={refreshing} onClick={() => edit(b)}>
                  Revisar · {b.title}
                </button>
              ))}
            </details>
          )}
          <button className="primary" disabled={refreshing || incomplete} onClick={() => setStep('game')}>
            Elegir juego →
          </button>
        </section>
      )}
      {(step === 'game' || step === 'players') && (
        <div className="spread play-selection">
          <div>
            <strong>{bank.title}</strong>
            <p>
              {bank.items.length} {bank.items.length === 1 ? 'pregunta' : 'preguntas'}
              {step === 'players' && ' · ' + games[game]}
            </p>
          </div>
          <button disabled={loadingRoster} onClick={() => setStep(step === 'game' ? 'bank' : 'game')}>
            {step === 'game' ? 'Cambiar banco' : 'Cambiar juego'}
          </button>
        </div>
      )}
      {step === 'game' && (
        <>
          <h3 className="game-heading">
            <Gamepad2 size={23} /> Elige un juego
          </h3>
          <div className="tiles">
            {choices.map(({ id, description }) => (
              <button key={id} className={id} onClick={() => preparePlayers(id)}>
                <GameArt game={id} />
                <strong>{games[id]}</strong>
                <span>{description}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {(onlyGroups || step === 'players') && (
        <section className="panel setup-teams">
          {!individual && (
            <>
              <h3>
                <Users size={21} /> ¿Cuántos equipos necesitas?
              </h3>
              <div className="counter">
                <button
                  aria-label="Menos equipos"
                  disabled={loadingRoster || count <= 1}
                  onClick={() => changeCount(String(count - 1))}
                >
                  −
                </button>
                <input
                  type="number"
                  min={1}
                  max={300}
                  inputMode="numeric"
                  aria-label="Número de equipos"
                  placeholder="Cantidad"
                  value={quantity}
                  disabled={loadingRoster}
                  onChange={(e) => changeCount(e.target.value)}
                />
                <button
                  aria-label="Más equipos"
                  disabled={loadingRoster || count >= 300}
                  onClick={() => changeCount(String(count + 1))}
                >
                  +
                </button>
              </div>
              {!count && <p>Elige de 1 a 300 equipos. Puedes crearlos sin lista o sortear participantes.</p>}
              <div hidden={!count}>
                <details>
                  <summary>Personalizar nombres de los equipos ({count})</summary>
                  <div className="names">
                    {labels.map((name, i) => (
                      <input
                        key={i}
                        aria-label={'Equipo ' + (i + 1)}
                        maxLength={22}
                        placeholder={names[i] || 'Equipo ' + (i + 1)}
                        value={teams[i] ?? name}
                        onChange={(e) => {
                          const next = teams.slice()
                          next[i] = e.target.value
                          rename(next)
                        }}
                      />
                    ))}
                  </div>
                </details>
                {duplicate && <p role="alert">Usa nombres diferentes para cada equipo.</p>}
              </div>
            </>
          )}
          {individual && (
            <>
              <h3>
                <Users size={21} /> ¿Quiénes juegan?
              </h3>
              <p>
                Juego individual. Cada acierto suma 100 puntos. El proyector identifica a cada alumno por
                número.
              </p>
              {roster && !ready && <p role="alert">Incluye entre 1 y 300 participantes.</p>}
            </>
          )}
          <div hidden={!individual && !count}>
            <CourseTeams
              individual={individual}
              institutional={institutional && canUseCourse}
              teams={labels}
              roster={roster}
              change={setRoster}
              busy={loadingRoster}
              loading={setLoadingRoster}
            />
            {!individual && emptyGroup && (
              <p role="alert">Hay equipos vacíos. Ajusta la lista o reduce la cantidad de equipos.</p>
            )}
            {onlyGroups && !roster && (
              <div className="play-groups">
                {labels.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
      {step === 'players' && (
        <section className="panel">
          {sound.control}
          <button className="primary" disabled={loadingRoster || !ready} onClick={start}>
            Jugar · {games[game]} →
          </button>
          <p>
            Para proyectar, abre <b>{location.host}/play/pantalla</b> en la computadora y conecta la pantalla
            desde la partida.
          </p>
        </section>
      )}
      <PlayHistory storageKey={historyKey} />
    </>
  )
}
function AccountTeacher({ embedded = false }: { embedded?: boolean }) {
  const library = useLibrary()
  const user = useAuthStore((s) => s.user)
  if (library.isLoading) return <p>Cargando tus bancos…</p>
  if (!library.data)
    return (
      <div>
        No se pudo abrir tu biblioteca. <button onClick={() => library.refetch()}>Reintentar</button> ·{' '}
        <Link to="/play?modo=libre">Jugar sin cuenta</Link>
      </div>
    )
  return <Teacher key={user?.institutionId + '/' + user?.id} embedded={embedded} library={library.data} />
}

export function ClassPlayPage() {
  return (
    <section className="auleka-play embedded">
      <div className="shell">
        <header className="spread">
          <strong>
            Auleka <em>Play</em>
          </strong>
          <Link to="/aula/community">Auleka Community</Link>
          <Link to="/play" target="_blank">
            Abrir Play independiente ↗
          </Link>
          <a href="/play/pantalla" target="_blank" rel="noreferrer">
            <Monitor size={18} />
            Proyector
          </a>
        </header>
        <AccountTeacher embedded />
      </div>
    </section>
  )
}
export function PlayPage() {
  const { screen } = useParams()
  const free = new URLSearchParams(useLocation().search).get('modo') === 'libre'
  const authenticated = useAuthStore((s) => s.isAuthenticated())
  const user = useAuthStore((s) => s.user)
  const account = authenticated && user?.roles.some((role) => ['teacher', 'admin', 'rector'].includes(role))
  return (
    <main className="auleka-play">
      <div className="shell">
        <header className="spread">
          <a href="/play">
            <img src="/isotipo.svg" width="36" alt="" /> Auleka <em>Play</em>
          </a>
          {!screen && account && (
            <>
              <Link to="/aula/play">Usar mis cursos</Link>
              <Link to={free ? '/play' : '/play?modo=libre'}>{free ? 'Usar mi cuenta' : 'Modo libre'}</Link>
            </>
          )}
          {!screen && (
            <a href="/play/pantalla">
              <Monitor size={18} /> Soy proyector
            </a>
          )}
        </header>
        {screen ? (
          <Projector key={screen} screen={screen} />
        ) : account && !free ? (
          <AccountTeacher />
        ) : (
          <Teacher />
        )}
      </div>
    </main>
  )
}
