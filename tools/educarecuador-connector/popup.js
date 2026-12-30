const PAYLOAD_KEY = 'aulekaEducarEcuadorPayload'
const RESULT_KEY = 'aulekaEducarEcuadorResult'
const empty = document.querySelector('#empty')
const summary = document.querySelector('#summary')
const results = document.querySelector('#results')
const scanButton = document.querySelector('#scan')
const applyButton = document.querySelector('#apply')
const clearButton = document.querySelector('#clear')
const status = document.querySelector('#status')
let payload = null
let preview = null

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== 'AULEKA_PROGRESS') return
  status.textContent = message.text
})

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id || !tab.url?.startsWith('https://academico.educarecuador.gob.ec/')) {
    throw new Error('Abre primero Educar Ecuador en esta pestaña')
  }
  return tab
}

async function loadPreparedGrades() {
  const stored = (await chrome.storage.local.get(PAYLOAD_KEY))[PAYLOAD_KEY]
  payload = stored?.payload ?? null
  const expired = !stored?.savedAt || Date.now() - stored.savedAt > 24 * 60 * 60 * 1000
  if (!payload || expired) {
    if (expired && stored) await chrome.storage.local.remove([PAYLOAD_KEY, RESULT_KEY])
    payload = null
    empty.hidden = false
    summary.hidden = true
    scanButton.disabled = true
    clearButton.hidden = true
    status.textContent = 'Prepara primero una materia desde AULEKA.'
    return
  }
  empty.hidden = true
  summary.hidden = false
  if (payload.items) {
    summary.textContent = `${payload.items.length} materias preparadas: ${payload.items.map((item) => `${item.subject} ${item.level} ${item.parallel}`).join(' · ')}. Abre en el portal la lista de Calificación Ordinaria.`
  } else summary.innerHTML = `<strong>${payload.subject}</strong><br>Grado: ${payload.level}<br>Paralelo: ${payload.parallel}<br>${payload.grades.length} promedios finales del trimestre`
  scanButton.disabled = false
  applyButton.disabled = true
  clearButton.hidden = false
  results.hidden = true
  status.textContent = 'Promedios recibidos directamente desde AULEKA.'
  const last = (await chrome.storage.local.get(RESULT_KEY))[RESULT_KEY]
  if (last && last.exportedAt === payload.exportedAt) {
    preview = last.result
    showResult(preview)
  }
}

clearButton.addEventListener('click', async () => {
  await chrome.storage.local.remove([PAYLOAD_KEY, RESULT_KEY])
  preview = null
  applyButton.disabled = true
  results.hidden = true
  await loadPreparedGrades()
})

function addList(container, title, className, rows, describe) {
  if (!rows.length) return
  const heading = document.createElement('strong')
  heading.className = className
  heading.textContent = `${rows.length} ${title}`
  const list = document.createElement('ul')
  for (const row of rows) {
    const item = document.createElement('li')
    item.textContent = describe(row)
    list.append(item)
  }
  container.append(heading, list)
}

function showGrades(container, result, total) {
  const correct = document.createElement('p')
  correct.className = 'ok'
  correct.textContent = `${result.unchanged.length} de ${total} notas coinciden con Auleka`
  container.append(correct)
  const student = (row) => `${row.name} (${row.dni})`
  addList(container, result.applied ? 'no quedaron guardadas' : 'por cargar', result.applied ? 'bad' : 'warn', result.matches,
    (row) => `${student(row)}: portal ${row.current || 'vacío'}, Auleka ${row.grade}${row.reason ? ` · ${row.reason}` : ''}`)
  addList(container, 'con campo bloqueado', 'bad', result.blocked, (row) => `${student(row)}: portal ${row.current || 'vacío'}, Auleka ${row.grade}`)
  addList(container, 'no encontrados en el portal', 'bad', result.missing, (row) => `${student(row)}: Auleka ${row.grade}`)
  addList(container, 'del portal que no vienen de Auleka', 'warn', result.extra, (row) => `${row.name}: ${row.current || 'vacío'}`)
}

const pendingCount = (result) => result.matches.length + result.blocked.length + result.missing.length

function showBatch(result) {
  for (const subject of result.subjects) {
    const pending = subject.ok ? pendingCount(subject) : 0
    const details = document.createElement('details')
    const title = document.createElement('summary')
    title.className = !subject.ok ? 'bad' : pending ? 'warn' : 'ok'
    title.textContent = `${subject.subject} ${subject.level} ${subject.parallel}: ${subject.ok ? `${subject.unchanged.length} de ${subject.total} coinciden` : subject.skipped ? 'omitida' : 'con error'}`
    details.append(title)
    if (subject.ok) showGrades(details, subject, subject.total)
    else {
      const reason = document.createElement('p')
      reason.textContent = subject.error
      details.append(reason)
    }
    results.append(details)
  }
  const complete = result.subjects.filter((subject) => subject.ok && !pendingCount(subject)).length
  applyButton.disabled = !result.subjects.some((subject) => subject.ok && subject.matches.length)
  status.textContent = `${complete} de ${result.subjects.length} materias coinciden por completo.` +
    (complete === result.subjects.length ? '' : result.applied ? ' Abre las demás para ver qué falta.' : ' Revisa el detalle antes de cargar.')
}

function showResult(result) {
  results.hidden = !result.ok
  results.replaceChildren()
  if (!result.ok) {
    status.textContent = result.applied
      ? `${result.error}. La carga quedó sin verificar: pulsa Previsualizar coincidencias para ver qué falta.`
      : result.error
    return
  }
  if (result.batch) return showBatch(result)
  const parallel = document.createElement('p')
  parallel.className = 'warn'
  parallel.textContent = `${result.academicContext.subjectHeading}. Confirma visualmente el paralelo ${payload.parallel} y el trimestre.`
  results.append(parallel)
  showGrades(results, result, payload.grades.length)

  const pending = pendingCount(result)
  applyButton.disabled = result.matches.length === 0
  if (result.applied) {
    status.textContent = pending
      ? `Quedan ${pending} notas por revisar. Mira la lista.`
      : 'Todas las notas coinciden. Para confirmar lo guardado, recarga el portal y pulsa Previsualizar coincidencias.'
  } else {
    status.textContent = pending ? 'Revisa la lista antes de cargar.' : 'Todas las notas coinciden con Auleka.'
  }
}

async function request(type, startText) {
  scanButton.disabled = true
  applyButton.disabled = true
  try {
    status.textContent = startText
    const tab = await activeTab()
    preview = await chrome.tabs.sendMessage(tab.id, { type, payload })
    if (!preview) throw new Error('No se pudo revisar la página. Recárgala e inténtalo otra vez')
    showResult(preview)
  } catch (error) {
    status.textContent = error.message
  } finally {
    scanButton.disabled = false
  }
}

scanButton.addEventListener('click', () => request('AULEKA_PREVIEW', 'Comparando todas las páginas…'))

applyButton.addEventListener('click', () => {
  const count = preview?.batch
    ? preview.subjects.reduce((sum, subject) => sum + (subject.ok ? subject.matches.length : 0), 0)
    : preview?.matches?.length
  if (!confirm(`Se escribirán ${count ?? 'las'} notas distintas y luego se compararán todas. ¿Continuar?`)) return
  void request('AULEKA_APPLY', 'Cargando y verificando notas…')
})

loadPreparedGrades().catch((error) => { status.textContent = error.message })
