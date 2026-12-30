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
const pageKey = () => studentRows().map((row) => rowTokens(row).join(' ')).join('|')

function pageIndicator() {
  for (const element of document.querySelectorAll('span, p, div, li')) {
    if (!visible(element)) continue
    const match = normalize(element.textContent).match(/^PAGINA (\d+) DE (\d+)$/)
    if (match) return { page: Number(match[1]), total: Number(match[2]) }
  }
  return null
}

/** Espera a que filas y notas dejen de cambiar; no basta con un tiempo fijo. */
async function settle() {
  let previous = null
  let stable = 0
  for (let count = 0; count < 50; count += 1) {
    const state = `${pageKey()}#${studentRows().map(inputValue).join('|')}`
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

function reportProgress(text) {
  try {
    chrome.runtime.sendMessage({ type: 'AULEKA_PROGRESS', text }, () => void chrome.runtime.lastError)
  } catch { /* El popup puede haberse cerrado durante la carga. */ }
}

const resultDialog = () => {
  const popup = [...document.querySelectorAll('.swal2-popup')].find((element) => visible(element) && !element.classList.contains('swal2-hide'))
  return popup ? { popup, title: normalize(popup.querySelector('.swal2-title')?.textContent), confirm: popup.querySelector('.swal2-confirm') } : null
}

/**
 * Mientras guarda, el portal muestra por un momento notas de otros trimestres en las filas.
 * Hay que esperar su aviso y cerrarlo antes de leer o escribir la siguiente.
 */
async function closeResult() {
  for (let count = 0; count < 150; count += 1) {
    const dialog = resultDialog()
    if (dialog?.confirm && /^(DATOS GUARDADOS|ERROR AL GUARDAR)/.test(dialog.title)) {
      dialog.confirm.click()
      for (let closing = 0; closing < 25 && resultDialog()?.popup === dialog.popup; closing += 1) await wait(100)
      if (dialog.title.startsWith('ERROR')) throw new Error('El portal informó un error al guardar')
      return
    }
    await wait(200)
  }
  throw Object.assign(new Error('El portal no respondió al guardar'), { stalled: true })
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
  await settle()
  for (let count = 0; count < 60 && await turnPage('anterior'); count += 1);

  for (let page = 1; page <= 60; page += 1) {
    academicContext = validateAcademicContext(payload)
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
      // Se vuelve a buscar la fila: el portal puede redibujar la tabla al guardar.
      const row = rowFor(item)
      const input = gradeInput(row)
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
    matches: rows.filter((row) => !row.same && !row.blocked),
    unchanged: rows.filter((row) => row.same),
    blocked: rows.filter((row) => row.blocked),
    missing: payload.grades.filter((item) => !found.has(item.dni)),
    extra: [...extra.values()],
  }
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

const RESULT_KEY = 'aulekaEducarEcuadorResult'
let running = false

async function run(payload, apply) {
  if (running) throw new Error('Ya hay una revisión en curso en esta pestaña. Espera a que termine')
  running = true
  try {
    const result = apply ? await applyAndVerify(payload) : await sweep(payload, false, 'Comparando con Auleka')
    return { ok: true, ...result }
  } finally {
    running = false
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!['AULEKA_PREVIEW', 'AULEKA_APPLY'].includes(message.type)) return
  const apply = message.type === 'AULEKA_APPLY'
  const alreadyRunning = running
  run(message.payload, apply)
    .catch((error) => ({ ok: false, applied: apply, error: error.message }))
    .then(async (result) => {
      // El popup se cierra al hacer clic fuera: el resultado queda para cuando se reabra.
      if (apply && !alreadyRunning) {
        await chrome.storage.local.set({ [RESULT_KEY]: { exportedAt: message.payload.exportedAt, result } }).catch(() => {})
      }
      sendResponse(result)
    })
  return true
})
