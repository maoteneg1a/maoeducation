// Panel dentro del portal: compara solo al iniciar sesión y carga con un clic del docente.
const PANEL_PAYLOAD_KEY = 'aulekaEducarEcuadorPayload'
const DAY = 24 * 60 * 60 * 1000
const PANEL_CSS = `
  :host { all: initial; }
  .cover { position: fixed; inset: 0; z-index: 2147483646; background: rgba(15, 23, 42, .25); cursor: progress; }
  main { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 370px; max-width: calc(100vw - 32px); max-height: 75vh; overflow: auto; box-sizing: border-box; padding: 16px; border-radius: 12px; background: #fff; color: #172033; box-shadow: 0 12px 40px rgba(15, 23, 42, .35); font: 14px/1.45 system-ui, sans-serif; }
  h2 { margin: 0 0 6px; font-size: 16px; }
  p { margin: 6px 0; white-space: pre-line; }
  button { margin: 10px 8px 0 0; padding: 10px 14px; border: 0; border-radius: 8px; background: #1769e0; color: #fff; font: 600 14px system-ui, sans-serif; cursor: pointer; }
  button.secondary { background: #e2e8f0; color: #334155; }
  .ok { color: #087443; } .warn { color: #a15c00; } .bad { color: #b42318; }
  details { margin-top: 8px; } summary { cursor: pointer; font-weight: 600; }
  ul { margin: 6px 0; padding-left: 18px; max-height: 180px; overflow: auto; }
`
const signedIn = () => !!localStorage.getItem('currentUser')
const onGradesPage = () => location.pathname.endsWith('/calificacion_ordinaria')

let panelRoot = null
let prepared = null
// waiting: falta iniciar sesión o abrir la lista · running · review: espera al docente · off
let phase = 'off'
let shownText = ''
let waited = 0

function paint(title, text, { actions = [], cover = false, subjects = [] } = {}) {
  const key = JSON.stringify([title, text, cover])
  if (panelRoot && !subjects.length && shownText === key) return
  shownText = key
  if (!panelRoot) {
    const host = document.createElement('div')
    document.documentElement.append(host)
    panelRoot = host.attachShadow({ mode: 'open' })
  }
  const style = document.createElement('style')
  style.textContent = PANEL_CSS
  const main = document.createElement('main')
  main.setAttribute('role', 'status')
  const heading = document.createElement('h2')
  heading.textContent = title
  const paragraph = document.createElement('p')
  paragraph.textContent = text
  main.append(heading, paragraph)
  for (const subject of subjects) showSubject(main, subject)
  for (const [label, action, className = ''] of actions) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.className = className
    button.addEventListener('click', action)
    main.append(button)
  }
  panelRoot.replaceChildren(style, main)
  if (cover) {
    // Evita que un clic cambie de materia mientras se escribe.
    const shade = document.createElement('div')
    shade.className = 'cover'
    panelRoot.prepend(shade)
  }
}

function closePanel() {
  phase = 'off'
  shownText = ''
  panelRoot?.host.remove()
  panelRoot = null
}

async function dismiss() {
  await chrome.storage.local.remove([PANEL_PAYLOAD_KEY, RESULT_KEY]).catch(() => {})
  prepared = null
  closePanel()
}

const discard = ['Descartar', dismiss, 'secondary']
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`

function showOutcome(result) {
  phase = 'review'
  const again = ['Comparar otra vez', () => void work(false)]
  if (!result.ok) {
    if (!signedIn()) phase = 'waiting'
    paint('No se pudo completar', result.applied
      ? `${result.error}.\nCompara otra vez para ver qué quedó guardado.` : `${result.error}.`, { actions: [again, discard] })
    return
  }
  const subjects = result.subjects
  const count = (pick) => subjects.reduce((sum, subject) => sum + (subject.ok ? pick(subject) : 0), 0)
  const toWrite = count((subject) => subject.matches.length)
  const replaced = count((subject) => subject.matches.filter((row) => row.current).length)
  const same = count((subject) => subject.unchanged.length)
  const attention = count((subject) => subject.blocked.length + subject.missing.length)
  const absent = count((subject) => subject.absent?.length ?? 0)
  const failed = subjects.filter((subject) => !subject.ok).length
  const problems = [
    attention && `${plural(attention, 'nota no se puede cargar', 'notas no se pueden cargar')}.`,
    failed && `${plural(failed, 'materia no se pudo revisar', 'materias no se pudieron revisar')}.`,
  ].filter(Boolean)
  const manual = absent ? `\n${plural(absent, 'indicador no está', 'indicadores no están')} en el portal; abre el detalle para verlos.` : ''
  if (!toWrite && !problems.length) {
    paint(absent ? 'Coincide todo lo que el portal permite' : 'Todo coincide', `${plural(same, 'nota guardada', 'notas guardadas')} en Educa Ecuador ${same === 1 ? 'es igual' : 'son iguales'} a Auleka.${manual}`, { subjects, actions: [['Terminar', dismiss]] })
    return
  }
  const load = toWrite ? [[`${result.applied ? 'Reintentar' : 'Cargar'} ${plural(toWrite, 'nota', 'notas')}`, () => void work(true)]] : []
  paint(result.applied ? 'Quedaron pendientes' : toWrite ? 'Listo para cargar' : 'Revisa estas materias', [
    `${same} ya coinciden.`,
    toWrite && `${plural(toWrite, 'nota', 'notas')} por cargar${replaced ? `; ${replaced} ${replaced === 1 ? 'reemplaza' : 'reemplazan'} un valor distinto del portal` : ''}.`,
    ...problems, 'Abre cada materia para ver el detalle.',
  ].filter(Boolean).join('\n') + manual, { subjects, actions: [...load, again, discard] })
}

const warnBeforeLeaving = (event) => event.preventDefault()

async function work(apply) {
  if (phase === 'running' || !prepared) return
  phase = 'running'
  const payload = prepared
  sessionStorage.removeItem('aulekaReloads')
  const title = apply ? 'Cargando notas' : 'Comparando con Auleka'
  const stop = ['Detener', () => { stopRequested = true }, 'secondary']
  onProgress = (text) => paint(title, `${text}\nDeja esta pestaña a la vista.`, { cover: true, actions: [stop] })
  onProgress('Empezando…')
  if (apply) window.addEventListener('beforeunload', warnBeforeLeaving)
  // Se entrega como lote para que siempre salga y vuelva a entrar a comprobar lo guardado.
  const result = await execute(payload.items ? payload : { exportedAt: payload.exportedAt, items: [payload] }, apply)
  window.removeEventListener('beforeunload', warnBeforeLeaving)
  onProgress = null
  if (prepared === payload) return showOutcome(result)
  phase = 'off'
  await readPrepared()
}

async function tick() {
  if (phase !== 'waiting' || document.hidden || running) return
  waited += 1
  if (!signedIn()) {
    waited = 0
    paint('Tus notas están listas', 'Inicia sesión en Educa Ecuador. Después, la comparación empieza sola.\nAuleka no ve ni guarda tu contraseña.', { actions: [discard] })
    return
  }
  if (!onGradesPage()) {
    paint('Abriendo tus materias', 'Si no avanza, entra en Calificación Ordinaria.', { actions: [discard] })
    // El menú tarda en aparecer. Se insiste poco para no quitarle la página al docente.
    if (waited % 5 === 0 && waited <= 20) document.querySelector('a[href$="/pages/calificacion_ordinaria"]')?.click()
    return
  }
  if (listEntries().length) return work(false)
  // Si falló la lectura de la lista, el portal la deja vacía hasta recargar. Se intenta dos veces.
  const reloads = Number(sessionStorage.getItem('aulekaReloads') ?? 0)
  const emptyList = [...document.querySelectorAll('legend')].some((legend) => normalize(legend.textContent) === 'CALIFICACION ORDINARIA')
  if (emptyList && waited >= 30 && reloads < 2) {
    sessionStorage.setItem('aulekaReloads', String(reloads + 1))
    return location.reload()
  }
  paint('Esperando tu lista de materias', 'Si no aparece, vuelve a la lista de Calificación Ordinaria o recarga la página.', { actions: [discard] })
}

async function readPrepared() {
  const stored = await chrome.storage.local.get([PANEL_PAYLOAD_KEY, RESULT_KEY])
  const saved = stored[PANEL_PAYLOAD_KEY]
  const fresh = saved?.savedAt && Date.now() - saved.savedAt < DAY
  prepared = fresh ? saved.payload : null
  if (phase === 'running') return
  // Los envíos sin trimestre, de versiones anteriores, se revisan desde el popup.
  if (!prepared || !(prepared.items ?? [prepared]).every((item) => item.periodNumber)) return closePanel()
  waited = 0
  const last = stored[RESULT_KEY]
  if (last?.exportedAt === prepared.exportedAt && (last.result.batch || !last.result.ok)) return showOutcome(last.result)
  phase = 'waiting'
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[PANEL_PAYLOAD_KEY]) void readPrepared()
})
void readPrepared()
setInterval(() => void tick(), 1000)
