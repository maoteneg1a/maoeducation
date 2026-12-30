// Preparatoria: una letra por estudiante e indicador, en tablas separadas por ámbito y sin cédula.
const ambitSelect = () => document.querySelector('#ambitoSeleccionado')
const trimesterSelect = () => document.querySelector('#trimestreSeleccionado')
const isLetters = (payload) => payload.format === 'auleka-educarecuador-letters'
const letterCount = (payload) => payload.students.reduce((sum, student) => sum + Object.keys(student.letters).length, 0)

// El portal escribe algunas tildes como un signo suelto detrás de la letra («funcio´n»).
const plain = (value) => normalize(String(value ?? '').replace(/[´`¨~]/g, ''))
const personKey = (value) => plain(value).replace(/[^A-Z ]+/g, ' ').split(' ').filter(Boolean).sort().join(' ')
const INDICATOR_CODE = /I\.\s?[A-Z]{2,4}(?:\.\d+){3}/g
const indicatorCode = (value) => (String(value ?? '').match(INDICATOR_CODE)?.[0] ?? '').replace(/\s/g, '')
const indicatorText = (value) => plain(String(value ?? '').replace(INDICATOR_CODE, ' ')).replace(/\bREF\b/g, ' ').replace(/[^A-Z0-9]+/g, ' ').trim()

// Por nombre y no por elemento: el portal puede volver a crear las opciones.
function choose(select, name) {
  select.selectedIndex = [...select.options].findIndex((option) => plain(option.textContent) === name)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

const letterInputs = (row) => [...row.querySelectorAll('input')]
const letterRows = () => currentRows().filter((row) => letterInputs(row).length > 0)
const lettersShown = () => currentRows().map((row) => `${row.textContent}:${letterInputs(row).map((input) => input.value).join(',')}`).join('|')

/** Vuelve a pedir el ámbito al servidor; también descarta letras escritas que no se guardaron. */
const loadAmbit = (ambit) => retryRead(async () => {
  performance.setResourceTimingBufferSize(5000)
  const since = performance.now()
  choose(ambitSelect(), ambit)
  await serverAnswered(/listarMatriculaNotasDestreza/i, since)
  await serverAnswered(/listarDestrezasPorAmbCodigo/i, since)
  await waitFor(() => letterRows().length > 0, 'El ámbito no mostró estudiantes')
  await settle(lettersShown)
})

/** Columnas del ámbito que son el mismo indicador: igual código e igual texto. */
function matchedColumns(payload) {
  const header = currentRows().find((row) => [...row.cells].some((cell) => plain(cell.textContent) === 'NOMBRE ESTUDIANTES'))
  if (!header) throw new Error('No se reconoció la tabla de Preparatoria')
  const columns = [...header.cells].map((cell, index) => ({ index, code: indicatorCode(cell.textContent), text: indicatorText(cell.textContent) }))
  return payload.indicators.flatMap((indicator) => {
    const same = columns.filter((column) => column.code === indicator.code && column.text === indicatorText(indicator.text))
    return same.length === 1 ? [{ code: indicator.code, index: same[0].index }] : []
  })
}

function assertLettersPage(payload, ambit) {
  validateAcademicContext(payload)
  const trimester = normalize(trimesterSelect()?.selectedOptions[0]?.textContent)
  if (trimester !== `TRIMESTRE ${payload.periodNumber}`) throw new Error(`No se pudo confirmar que esté abierto el trimestre ${payload.periodNumber}`)
  if (plain(ambitSelect()?.selectedOptions[0]?.textContent) !== ambit) throw new Error('El portal cambió de ámbito durante la revisión')
}

async function saveLetters(find, cells) {
  if (resultDialog()) throw new Error('El portal tiene un aviso abierto. Ciérralo y vuelve a intentarlo')
  for (const cell of cells) {
    const input = find()?.cells[cell.index]?.querySelector('input')
    if (!input || disabled(input) || input.readOnly) throw new Error('El campo no está disponible')
    input.focus()
    input.value = cell.grade
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: cell.grade }))
    input.blur()
  }
  await wait(250)
  const row = find()
  const save = row && saveButton(row)
  if (!save || disabled(save)) throw new Error('El botón Guardar no está disponible')
  if (cells.some((cell) => row.cells[cell.index].querySelector('input').value !== cell.grade)) throw new Error('El portal cambió una letra antes de guardarla')
  const since = performance.now()
  save.click()
  await answerDialog(/^¿ESTAS SEGURO/)
  await answerDialog(/^(EXITO|ERROR)/)
  // El portal anuncia éxito aunque el servidor haya fallado.
  const answer = performance.getEntriesByType('resource').filter((item) => item.startTime >= since && /registrarDestreza/i.test(item.name)).at(-1)
  if (answer && (answer.responseStatus < 200 || answer.responseStatus > 299)) throw new Error('El servidor del portal no aceptó el guardado')
}

/** Recorre las páginas del ámbito abierto. Con `apply` guarda, por fila, las letras distintas. */
async function sweepAmbit(payload, ambit, columns, apply, label, repeated = new Set()) {
  const byName = new Map()
  for (const student of payload.students) byName.set(personKey(student.name), [...(byName.get(personKey(student.name)) ?? []), student])
  const cells = []
  const names = []
  await settle(lettersShown)
  for (let count = 0; count < 60 && await turnPage('anterior'); count += 1);
  for (let page = 1; page <= 60; page += 1) {
    await settle(lettersShown)
    checkStop()
    assertLettersPage(payload, ambit)
    reportProgress(`${label}\n${ambit}: página ${pageIndicator()?.page ?? page}…`)
    for (const name of letterRows().map((row) => row.cells[0].textContent.trim())) {
      checkStop()
      const key = personKey(name)
      names.push({ key, name })
      const [student, twin] = byName.get(key) ?? []
      if (!student || twin || repeated.has(key)) continue
      const find = () => {
        const rows = letterRows().filter((row) => personKey(row.cells[0].textContent) === key)
        return rows.length === 1 ? rows[0] : null
      }
      const row = find()
      if (!row) continue
      const own = columns.filter((column) => student.letters[column.code]).map((column) => {
        const input = row.cells[column.index]?.querySelector('input')
        const current = input?.value.trim().toUpperCase() ?? ''
        const grade = student.letters[column.code]
        const same = current === grade
        return { key, name: student.name, code: column.code, index: column.index, grade, current, same, blocked: !same && (!input || disabled(input) || input.readOnly) }
      })
      cells.push(...own)
      const pending = own.filter((cell) => !cell.same && !cell.blocked)
      if (apply && pending.length) {
        try {
          await saveLetters(find, pending)
        } catch (error) {
          if (error.stalled) throw error
          for (const cell of pending) cell.reason = error.message
        }
      }
    }
    if (!await turnPage('siguiente')) break
  }
  // Homónimos en el portal, aunque estén en páginas distintas.
  const twins = new Set(names.map((person) => person.key).filter((key, index, all) => all.indexOf(key) !== index))
  return { cells: cells.filter((cell) => !twins.has(cell.key)), names, twins }
}

async function processLetters(payload, entry, apply) {
  await retryRead(async () => serverAnswered(/listarAmbitosPorApreCodigo/i, await openEntry(entry)))
  await waitFor(() => trimesterSelect() && ambitSelect()?.options.length > 0, 'La materia no mostró sus ámbitos')
  validateAcademicContext(payload)
  const trimester = `TRIMESTRE ${payload.periodNumber}`
  if (![...trimesterSelect().options].some((option) => plain(option.textContent) === trimester)) throw new Error(`El portal no tiene abierto el trimestre ${payload.periodNumber}`)
  choose(trimesterSelect(), trimester)
  // Un instante después, el portal reinicia el ámbito elegido.
  await wait(1500)

  const cells = []
  const found = new Set()
  let names = []
  let attempts = 0
  for (const ambit of [...ambitSelect().options].map((option) => plain(option.textContent))) {
    if (found.size === payload.indicators.length) break
    checkStop()
    await loadAmbit(ambit)
    const columns = matchedColumns(payload).filter((column) => !found.has(column.code))
    if (!columns.length) continue
    columns.forEach((column) => found.add(column.code))
    let check = await sweepAmbit(payload, ambit, columns, false, 'Comparando con Auleka')
    names = check.names
    assertSameCourse(payload, names)
    const reasons = new Map()
    for (let attempt = 1; apply && attempt <= MAX_ATTEMPTS && check.cells.some((cell) => !cell.same && !cell.blocked); attempt += 1) {
      attempts = Math.max(attempts, attempt)
      let failure = null
      try {
        const written = await sweepAmbit(payload, ambit, columns, true, attempt === 1 ? 'Cargando letras' : `Corrigiendo diferencias, intento ${attempt}`, check.twins)
        for (const cell of written.cells) reasons.set(`${cell.key}|${cell.code}`, cell.reason)
      } catch (error) {
        if (!error.stalled) throw error
        failure = error
      }
      await loadAmbit(ambit)
      check = await sweepAmbit(payload, ambit, columns, false, 'Comprobando lo guardado')
      if (failure && attempt === MAX_ATTEMPTS && check.cells.some((cell) => !cell.same)) throw failure
    }
    cells.push(...check.cells.map((cell) => ({ ...cell, reason: reasons.get(`${cell.key}|${cell.code}`) })))
  }

  const times = (list, key) => list.filter((item) => item === key).length
  const portal = names.map((person) => person.key)
  const own = payload.students.map((student) => personKey(student.name))
  const relevant = found.size ? payload.students.filter((student) => Object.keys(student.letters).some((code) => found.has(code))) : []
  return {
    applied: apply, attempts,
    matches: cells.filter((cell) => !cell.same && !cell.blocked),
    unchanged: cells.filter((cell) => cell.same),
    blocked: cells.filter((cell) => cell.blocked),
    // Los homónimos no se escriben: sin cédula no hay forma segura de distinguirlos.
    missing: relevant.filter((student) => times(portal, personKey(student.name)) !== 1 || times(own, personKey(student.name)) !== 1)
      .map((student) => ({ name: student.name, grade: plural(Object.keys(student.letters).length, 'letra', 'letras') })),
    extra: names.filter((person) => !own.includes(person.key)).map((person) => ({ name: person.name, current: 'no está en Auleka' })),
    absent: payload.indicators.filter((indicator) => !found.has(indicator.code)),
  }
}

function assertSameCourse(payload, names) {
  const own = new Set(payload.students.map((student) => personKey(student.name)))
  if (names.filter((person) => own.has(person.key)).length * 2 <= Math.max(names.length, own.size)) {
    throw new Error('Los estudiantes del portal no corresponden a este paralelo')
  }
}
