const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const visible = (element) => !!element && element.getClientRects().length > 0
const buttons = () => [...document.querySelectorAll('button, input[type="button"], input[type="submit"]')]
const controlText = (control) => String(control?.textContent || control?.value || '').trim().toLowerCase()
const buttonNamed = (name) => buttons().find((button) => visible(button) && controlText(button).includes(name))
const disabled = (element) => element.disabled || element.getAttribute('aria-disabled') === 'true'
const normalize = (value) => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toUpperCase()

function gradeNumber(value) {
  const normalized = normalize(value)
  const numeric = normalized.match(/\b(\d{1,2})(?:RO|DO|TO|MO|VO|NO)?\b/)
  if (numeric) return Number(numeric[1])
  const words = {
    PRIMERO: 1, SEGUNDO: 2, TERCERO: 3, CUARTO: 4, QUINTO: 5,
    SEXTO: 6, SEPTIMO: 7, OCTAVO: 8, NOVENO: 9, DECIMO: 10,
  }
  const match = Object.entries(words).find(([word]) => normalized.includes(word))
  return match?.[1] ?? null
}

function validateAcademicContext(payload) {
  const expectedSubject = normalize(payload.subject)
  const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, legend')]
    .filter(visible)
    .map((element) => normalize(element.textContent))
  const subjectHeading = headings.find((heading) => heading.includes(expectedSubject))
  if (!subjectHeading) {
    throw new Error(`La página abierta no corresponde a la materia ${payload.subject}`)
  }
  const expectedGrade = gradeNumber(payload.level)
  const visibleGrade = gradeNumber(subjectHeading)
  if (!expectedGrade || !visibleGrade) {
    throw new Error('No se pudo verificar el grado en el encabezado de Educar Ecuador')
  }
  if (expectedGrade !== visibleGrade) {
    throw new Error(`Grado incorrecto: Auleka preparó ${payload.level}, pero Educar Ecuador muestra ${subjectHeading}`)
  }
  return { subjectHeading, expectedGrade }
}

function currentRows() {
  return [...document.querySelectorAll('tr')].filter(visible)
}

const rowTokens = (row) => [...row.cells].flatMap((cell) => cell.textContent.split(/[^\p{L}\p{N}-]+/u))
const nameKey = (value) => normalize(value).split(' ').sort().join(' ')

// Algunas cédulas aparecen en el portal sin su cero inicial (750414237 en vez de
// 0750414237). Solo se aceptan si además coincide el nombre completo.
function rowMatches(row, item) {
  const dni = String(item.dni).trim()
  const tokens = rowTokens(row)
  if (tokens.includes(dni)) return true
  const alternative = /^0\d{9}$/.test(dni) ? dni.slice(1) : /^\d{9}$/.test(dni) ? `0${dni}` : null
  return !!alternative && !!item.name && tokens.includes(alternative) &&
    [...row.cells].some((cell) => nameKey(cell.textContent) === nameKey(item.name))
}

function rowFor(item) {
  return currentRows().find((row) => rowMatches(row, item))
}

function gradeInput(row) {
  return row?.querySelector('input[type="number"], input:not([type]), input[type="text"]') ?? null
}

function saveButton(row) {
  return [...(row?.querySelectorAll('button, input[type="button"], input[type="submit"]') ?? [])]
    .find((button) => visible(button) && controlText(button).includes('guardar')) ?? null
}

const inputValue = (row) => gradeInput(row)?.value?.trim() ?? ''
const sameGrade = (value, grade) => value !== '' && Number(value.replace(',', '.')) === Number(grade)

const studentRows = () => currentRows().filter((row) => gradeInput(row))
// La misma paginación sirve para la tabla de notas y para la lista de materias.
const dataRows = () => {
  const students = studentRows()
  return students.length ? students : listEntries().map((entry) => entry.row)
}
const pageKey = () => dataRows().map((row) => rowTokens(row).join(' ')).join('|')

function pageIndicator() {
  for (const element of document.querySelectorAll('span, p, div, li')) {
    if (!visible(element)) continue
    const match = normalize(element.textContent).match(/^PAGINA (\d+) DE (\d+)$/)
    if (match) return { page: Number(match[1]), total: Number(match[2]) }
  }
  return null
}

/** Espera a que filas y notas dejen de cambiar; no basta con un tiempo fijo. */
async function settle(content = () => `${pageKey()}#${studentRows().map(inputValue).join('|')}`) {
  let previous = null
  let stable = 0
  for (let count = 0; count < 50; count += 1) {
    const state = content()
    stable = state === previous ? stable + 1 : 0
    if (stable >= 3) return
    previous = state
    await wait(200)
  }
  throw new Error('La tabla del portal no terminó de cargar. Recarga la página e inténtalo otra vez')
}

/** Devuelve false cuando ya no hay más páginas en esa dirección. */
async function turnPage(name) {
  const button = buttonNamed(name)
  const indicator = pageIndicator()
  const atEnd = indicator && (name === 'siguiente' ? indicator.page >= indicator.total : indicator.page <= 1)
  if (atEnd || !button || disabled(button)) {
    if (indicator && !atEnd) throw new Error(`No se pudo avanzar desde la página ${indicator.page} de ${indicator.total}`)
    return false
  }
  const before = pageKey()
  button.click()
  for (let count = 0; count < 75; count += 1) {
    await wait(200)
    const key = pageKey()
    if (key && key !== before) {
      await settle()
      return true
    }
  }
  if (indicator) throw new Error(`El portal no cambió de la página ${indicator.page}. Recarga e inténtalo otra vez`)
  return false
}

let progressPrefix = ''
let onProgress = null
let stopRequested = false

/** Solo se detiene entre una nota y otra, nunca en medio de un guardado. */
function checkStop() {
  if (stopRequested) throw Object.assign(new Error('Detenido por el docente'), { stopped: true })
}

function reportProgress(text) {
  onProgress?.(progressPrefix + text)
  try {
    chrome.runtime.sendMessage({ type: 'AULEKA_PROGRESS', text: progressPrefix + text }, () => void chrome.runtime.lastError)
  } catch { /* El popup puede haberse cerrado durante la carga. */ }
}

const resultDialog = () => {
  const popup = [...document.querySelectorAll('.swal2-popup')].find((element) => visible(element) && !element.classList.contains('swal2-hide'))
  return popup ? { popup, title: normalize(popup.querySelector('.swal2-title')?.textContent), confirm: popup.querySelector('.swal2-confirm') } : null
}

/** Espera un aviso concreto del portal y pulsa su botón principal. */
async function answerDialog(expected) {
  for (let count = 0; count < 150; count += 1) {
    const dialog = resultDialog()
    if (dialog?.confirm && expected.test(dialog.title)) {
      dialog.confirm.click()
      for (let closing = 0; closing < 25 && resultDialog()?.popup === dialog.popup; closing += 1) await wait(100)
      return dialog.title
    }
    await wait(200)
  }
  throw Object.assign(new Error('El portal no respondió al guardar'), { stalled: true })
}

/**
 * Mientras guarda, el portal muestra por un momento notas de otros trimestres en las filas.
 * Hay que esperar su aviso y cerrarlo antes de leer o escribir la siguiente.
 */
async function closeResult() {
  const title = await answerDialog(/^(DATOS GUARDADOS|ERROR AL GUARDAR)/)
  if (title.startsWith('ERROR')) throw new Error('El portal informó un error al guardar')
}

async function saveGrade(item) {
  if (resultDialog()) throw new Error('El portal tiene un aviso abierto. Ciérralo y vuelve a intentarlo')
  const row = rowFor(item)
  const input = gradeInput(row)
  const save = saveButton(row)
  if (!input || !save || disabled(input) || input.readOnly || disabled(save)) {
    throw new Error('El campo o el botón Guardar no está disponible')
  }

  input.focus()
  input.value = String(item.grade)
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: String(item.grade) }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  input.blur()
  await wait(250)

  const refreshedRow = rowFor(item)
  const refreshedSave = saveButton(refreshedRow)
  if (!refreshedSave || disabled(refreshedSave)) throw new Error('El botón Guardar dejó de estar disponible')
  if (!sameGrade(inputValue(refreshedRow), item.grade)) throw new Error('El portal cambió la nota antes de guardarla')
  refreshedSave.click()
  await closeResult()
}

/** Recorre todas las páginas. Con `apply` escribe las notas distintas; sin él solo compara. */
async function sweep(payload, apply, label) {
  const found = new Map()
  const extra = new Map()
  let academicContext = validateAcademicContext(payload)
  let numericField = false
  await settle()
  assertTrimester(payload)
  for (let count = 0; count < 60 && await turnPage('anterior'); count += 1);

  for (let page = 1; page <= 60; page += 1) {
    checkStop()
    academicContext = validateAcademicContext(payload)
    assertTrimester(payload)
    reportProgress(`${label}: página ${pageIndicator()?.page ?? page}…`)
    const pageItems = []
    for (const row of studentRows()) {
      const item = payload.grades.find((candidate) => rowMatches(row, candidate))
      if (item) pageItems.push(item)
      else {
        const student = [...row.cells].map((cell) => cell.textContent.trim()).filter(Boolean).slice(0, 3).join(' · ')
        extra.set(student, { name: student, current: inputValue(row) })
      }
    }
    for (const item of pageItems) {
      if (found.has(item.dni)) continue
      checkStop()
      // Se vuelve a buscar la fila: el portal puede redibujar la tabla al guardar.
      const row = rowFor(item)
      const input = gradeInput(row)
      // El campo de notas del portal es de texto, pero declara 10 como máximo.
      if (input?.type === 'number' || input?.getAttribute('max') === '10') numericField = true
      const save = saveButton(row)
      const current = inputValue(row)
      const same = sameGrade(current, item.grade)
      const blocked = !same && (!input || disabled(input) || input.readOnly || !save || disabled(save))
      const entry = { dni: item.dni, name: item.name, grade: item.grade, current, same, blocked, page }
      found.set(item.dni, entry)
      if (apply && !same && !blocked) {
        try {
          await saveGrade(item)
        } catch (error) {
          // Sin respuesta no se sigue: escribir sobre un guardado pendiente mezclaría notas.
          if (error.stalled) throw error
          entry.reason = error.message
        }
      }
    }
    if (!await turnPage('siguiente')) break
  }

  const rows = [...found.values()]
  return {
    academicContext,
    numericField,
    matches: rows.filter((row) => !row.same && !row.blocked),
    unchanged: rows.filter((row) => row.same),
    blocked: rows.filter((row) => row.blocked),
    missing: payload.grades.filter((item) => !found.has(item.dni)),
    extra: [...extra.values()],
  }
}

/** Impide escribir números donde el portal pide letras. */
function assertNumericScale(payload, check) {
  const values = [...check.matches, ...check.unchanged, ...check.blocked, ...check.extra].map((row) => row.current).filter(Boolean)
  const letter = values.find((value) => !Number.isFinite(Number(value.replace(',', '.'))))
  if (letter) throw new Error(`El portal usa letras en esta materia («${letter}»). El conector solo carga números`)
  const numeric = values.length > 0 || check.numericField
  if (payload.qualitative && !numeric) {
    throw new Error('Materia cualitativa: no se pudo comprobar si el portal pide letras o números. Si acepta números, guarda a mano la primera nota y vuelve a intentarlo')
  }
}

async function compare(payload) {
  const check = await sweep(payload, false, 'Comparando con Auleka')
  assertNumericScale(payload, check)
  return check
}

const MAX_ATTEMPTS = 3

/** Carga, recorre de nuevo todas las páginas para comparar y repite solo lo que no quedó. */
async function applyAndVerify(payload) {
  for (let attempt = 1; ; attempt += 1) {
    const written = await sweep(payload, true, attempt === 1 ? 'Cargando notas' : `Corrigiendo diferencias, intento ${attempt}`)
    const check = await sweep(payload, false, 'Comparando con Auleka')
    if (!check.matches.length || attempt === MAX_ATTEMPTS) {
      const reasons = new Map(written.matches.map((row) => [row.dni, row.reason]))
      return { ...check, matches: check.matches.map((row) => ({ ...row, reason: reasons.get(row.dni) })), applied: true, attempts: attempt }
    }
  }
}

// ─── Trimestre ───────────────────────────────────────────────────────────────

const trimesterLabels = () => [...document.querySelectorAll('*')]
  .filter((element) => !element.childElementCount && visible(element) && /^TRIMESTRE \d$/.test(normalize(element.textContent)))

/** El trimestre abierto aparece dos veces: en su pestaña y como título de la tabla. */
function openTrimester() {
  const counts = new Map()
  for (const label of trimesterLabels()) {
    const number = Number(normalize(label.textContent).slice(-1))
    counts.set(number, (counts.get(number) ?? 0) + 1)
  }
  const repeated = [...counts].filter(([, count]) => count > 1)
  return repeated.length === 1 ? repeated[0][0] : null
}

function assertTrimester(payload) {
  const open = openTrimester()
  if (payload.periodNumber && open && open !== payload.periodNumber) {
    throw new Error(`Trimestre incorrecto: Auleka preparó el ${payload.periodNumber}, pero el portal muestra el ${open}`)
  }
}

async function selectTrimester(number) {
  if (!number) throw new Error('Auleka no indicó el trimestre')
  if (openTrimester() !== number) {
    trimesterLabels().find((label) => normalize(label.textContent) === `TRIMESTRE ${number}`)?.click()
    await waitFor(() => openTrimester() === number, `No se pudo confirmar que esté abierto el trimestre ${number}`)
  }
  await waitFor(() => studentRows().length > 0, 'No aparecieron los estudiantes de la materia')
  await settle()
}

// ─── Todas las materias ──────────────────────────────────────────────────────

async function waitFor(condition, message) {
  for (let count = 0; count < 75; count += 1) {
    if (condition()) return
    await wait(200)
  }
  throw new Error(message)
}

/** Filas de «Calificación Ordinaria», leídas por el nombre de sus columnas. */
function listEntries() {
  const rows = currentRows()
  const header = rows.find((row) => {
    const names = [...row.cells].map((cell) => normalize(cell.textContent))
    return ['ASIGNATURA', 'GRADO', 'PARALELO'].every((name) => names.includes(name))
  })
  if (!header) return []
  const names = [...header.cells].map((cell) => normalize(cell.textContent))
  const text = (row, name) => normalize(row.cells[names.indexOf(name)]?.textContent)
  return rows
    .filter((row) => row !== header && row.cells.length === header.cells.length)
    .map((row) => ({ row, subject: text(row, 'ASIGNATURA'), grade: text(row, 'GRADO'), parallel: text(row, 'PARALELO'), shift: text(row, 'JORNADA') }))
}

const isBachillerato = (value) => /BACHILLERATO|BGU|\bBT\b/.test(normalize(value))
const entryKey = (entry) => [entry.subject, entry.grade, entry.parallel, entry.shift].join('|')

// Auleka une paralelo y jornada («A-V»); el portal los muestra en columnas distintas.
function parallelParts(value) {
  const parallel = normalize(value)
  const [, name, code] = parallel.match(/^(.+?)\s*-\s*([MVN])$/) ?? []
  return name ? { name, shift: { M: 'MATUTINA', V: 'VESPERTINA', N: 'NOCTURNA' }[code] } : { name: parallel, shift: null }
}

function matchesEntry(payload, entry) {
  const { name, shift } = parallelParts(payload.parallel)
  return normalize(payload.subject) === entry.subject &&
    gradeNumber(payload.level) !== null && gradeNumber(payload.level) === gradeNumber(entry.grade) &&
    isBachillerato(payload.level) === isBachillerato(entry.grade) &&
    (normalize(payload.parallel) === entry.parallel || (name === entry.parallel && (!shift || shift === entry.shift)))
}

async function backToList() {
  if (!listEntries().length) {
    const findBack = () => [...document.querySelectorAll('button, a, input[type="button"]')]
      .find((control) => visible(control) && controlText(control) === 'volver')
    // En Preparatoria, el botón Volver solo aparece después de elegir un ámbito.
    if (!findBack() && ambitSelect()?.options.length) {
      choose(ambitSelect(), plain(ambitSelect().options[0].textContent))
      await waitFor(findBack, 'El portal no mostró el botón Volver')
    }
    const back = findBack()
    if (!back) throw new Error('Abre en el portal la lista de Calificación Ordinaria')
    back.click()
    await waitFor(() => listEntries().length > 0, 'El portal no volvió a la lista de materias')
  }
  await settle()
}

async function firstListPage() {
  await backToList()
  for (let count = 0; count < 60 && await turnPage('anterior'); count += 1);
}

async function readList() {
  const entries = []
  await firstListPage()
  do {
    entries.push(...listEntries().map(({ row: _row, ...entry }) => entry))
  } while (await turnPage('siguiente'))
  return entries
}

/**
 * Si la lectura de una materia falla, el portal deja en pantalla los estudiantes de la anterior.
 * Solo se continúa cuando el servidor respondió bien después de abrirla.
 */
async function serverAnswered(pattern, since) {
  let answer
  const last = () => performance.getEntriesByType('resource').filter((item) => item.startTime >= since && pattern.test(item.name)).at(-1)
  await waitFor(() => (answer = last()), 'El portal no consultó las notas guardadas')
  if (answer.responseStatus < 200 || answer.responseStatus > 299) throw new Error('El portal no pudo leer las notas guardadas. Inténtalo otra vez')
}

// El servidor del portal falla por momentos y se recupera en segundos.
// Leer se puede repetir sin riesgo; guardar, solo después de comprobar qué quedó.
async function retryRead(read) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await read()
    } catch (error) {
      if (attempt === 5) throw error
      checkStop()
      await wait(attempt * 2000)
    }
  }
}

/** El portal abre la materia al presionar el botón del ratón, no al completar el clic. */
function press(control) {
  for (const type of ['mousedown', 'mouseup', 'click']) control.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
}

async function openEntry(entry) {
  await firstListPage()
  let since
  for (;;) {
    const target = listEntries().find((candidate) => entryKey(candidate) === entryKey(entry))
    if (target) {
      const edit = target.row.querySelector('button, a, input[type="button"], [role="button"]')
      if (!edit || disabled(edit)) throw new Error('La materia no se puede abrir en el portal')
      performance.setResourceTimingBufferSize(5000)
      since = performance.now()
      press(edit)
      break
    }
    if (!await turnPage('siguiente')) throw new Error('La materia ya no aparece en la lista')
  }
  await waitFor(() => !listEntries().length, 'El portal no abrió la materia')
  return since
}

async function openSubject(entry, payload) {
  await retryRead(async () => serverAnswered(/matriculaNotas/i, await openEntry(entry)))
  await waitFor(() => trimesterLabels().length > 0, 'La materia no mostró sus trimestres')
  validateAcademicContext(payload)
  await selectTrimester(payload.periodNumber)
}

async function processSubject(payload, entry, apply) {
  await openSubject(entry, payload)
  let check = await compare(payload)
  // Segundo control del paralelo: la mayoría de los estudiantes debe coincidir.
  if ((payload.grades.length - check.missing.length) * 2 <= payload.grades.length) {
    throw new Error('Los estudiantes del portal no corresponden a este paralelo')
  }
  if (!apply) return check
  let attempts = 0
  while (check.matches.length && attempts < 2) {
    attempts += 1
    let written = { matches: [] }
    try {
      written = await applyAndVerify(payload)
    } catch (error) {
      // Sin respuesta al guardar: se vuelve a entrar y se compara con el servidor.
      if (!error.stalled) throw error
    }
    // Salir y volver a entrar obliga al portal a mostrar otra vez la materia.
    await backToList()
    await openSubject(entry, payload)
    check = await sweep(payload, false, 'Comprobando lo guardado')
    const reasons = new Map(written.matches.map((row) => [row.dni, row.reason]))
    check.matches = check.matches.map((row) => ({ ...row, reason: reasons.get(row.dni) }))
  }
  return { ...check, applied: true, attempts }
}

async function runBatch(batch, apply) {
  reportProgress('Leyendo la lista de materias…')
  const entries = await readList()
  const targets = batch.items.map((payload) => entries.filter((entry) => matchesEntry(payload, entry)))
  const results = []
  let stopped = null
  for (const [index, payload] of batch.items.entries()) {
    const base = { subject: payload.subject, level: payload.level, parallel: payload.parallel, total: isLetters(payload) ? letterCount(payload) : payload.grades.length }
    const [entry, duplicate] = targets[index]
    const shared = entry && targets.filter(([other]) => other && entryKey(other) === entryKey(entry)).length > 1
    const reason = stopped ?? (!entry ? 'No aparece en la lista del portal con el mismo nombre, grado y paralelo'
      : duplicate || shared ? 'Hay más de una materia igual; cárgala por separado' : null)
    if (reason) {
      results.push({ ...base, ok: false, skipped: true, error: reason })
      continue
    }
    progressPrefix = `${index + 1} de ${batch.items.length} · ${payload.subject} ${payload.level} ${payload.parallel}\n`
    try {
      results.push({ ...base, ok: true, ...await (isLetters(payload) ? processLetters : processSubject)(payload, entry, apply) })
    } catch (error) {
      results.push({ ...base, ok: false, error: error.message })
      if (error.stopped) stopped = error.message
    }
    try {
      await backToList()
    } catch (error) {
      stopped ??= `No se procesó: ${error.message}`
    }
  }
  return { batch: true, applied: apply, subjects: results }
}

const RESULT_KEY = 'aulekaEducarEcuadorResult'
let running = false

async function run(payload, apply) {
  if (running) throw new Error('Ya hay una revisión en curso en esta pestaña. Espera a que termine')
  running = true
  stopRequested = false
  try {
    // Desde la lista, una sola materia también se abre y se comprueba sola.
    if (payload.items || (payload.periodNumber && listEntries().length)) return { ok: true, ...await runBatch(payload.items ? payload : { items: [payload] }, apply) }
    const check = await compare(payload)
    return { ok: true, ...(apply ? await applyAndVerify(payload) : check) }
  } finally {
    running = false
    progressPrefix = ''
  }
}

async function execute(payload, apply) {
  const alreadyRunning = running
  const result = await run(payload, apply).catch((error) => ({ ok: false, applied: apply, error: error.message }))
  // El resultado queda guardado para cuando se reabra el popup o se recargue el portal.
  if (apply && !alreadyRunning) {
    await chrome.storage.local.set({ [RESULT_KEY]: { exportedAt: payload.exportedAt, result } }).catch(() => {})
  }
  return result
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!['AULEKA_PREVIEW', 'AULEKA_APPLY'].includes(message.type)) return
  execute(message.payload, message.type === 'AULEKA_APPLY').then(sendResponse)
  return true
})
