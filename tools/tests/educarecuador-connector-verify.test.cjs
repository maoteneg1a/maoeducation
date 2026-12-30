const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')

const source = readFileSync(join(__dirname, '../educarecuador-connector/content.js'), 'utf8')

/** Portal simulado, paginado y con respuestas demoradas; el tiempo es virtual. */
function portal(students, { pageSize = 5, pageDelay = 1500, onSave = () => true, answer = 'Datos Guardados', saveDelay = 3000 } = {}) {
  let page = 0
  let now = 0
  const timers = []
  const later = (fn, ms = 0) => { timers.push({ fn, at: now + ms }); setImmediate(tick) }
  const tick = () => {
    if (!timers.length) return
    timers.sort((a, b) => a.at - b.at)
    const next = timers.shift()
    now = Math.max(now, next.at)
    next.fn()
  }
  const total = Math.ceil(students.length / pageSize)
  const box = (props) => Object.defineProperties(
    { getClientRects: () => [{}], getAttribute: () => null, disabled: false }, Object.getOwnPropertyDescriptors(props))
  const shown = students.map((student) => ({ ...student, value: student.value ?? '' }))
  const saves = []
  let rows
  let popup = null
  const showResult = (title) => {
    const opened = box({ classList: { contains: () => false }, querySelector: (selector) => selector === '.swal2-title'
      ? { textContent: title } : { click() { later(() => { if (popup === opened) popup = null }, 150) } } })
    popup = opened
  }
  const render = () => {
    rows = shown.slice(page * pageSize, (page + 1) * pageSize).map((student, index) => {
      const input = { value: student.value, disabled: !!student.blocked, readOnly: false, getAttribute: () => null, focus() {}, blur() {}, dispatchEvent() {} }
      const button = box({ textContent: 'Guardar', click() {
        saves.push([student.dni, input.value])
        const value = input.value
        // Igual que el portal: mientras guarda, las filas muestran valores que no son suyos.
        rows.forEach((row, position) => { row.querySelector().value = String(position) })
        if (answer) later(() => {
          if (onSave(student.dni, saves)) student.value = value
          render()
          showResult(answer)
        }, saveDelay)
      } })
      return box({
        cells: [String(index + 1), student.dni, student.name, '', 'Guardar'].map((textContent) => ({ textContent })),
        querySelector: () => input, querySelectorAll: () => [button],
      })
    })
  }
  render()
  const pager = (textContent, step) => box({ textContent, get disabled() { return page + step < 0 || page + step >= total },
    click() { later(() => { page += step; render() }, pageDelay) } })
  const previous = pager('Anterior', -1)
  const next = pager('Siguiente', 1)
  let listener
  const stored = {}
  const context = vm.createContext({
    setTimeout: later, InputEvent: class {}, Event: class {},
    chrome: {
      runtime: { sendMessage() {}, onMessage: { addListener(fn) { listener = fn } } },
      storage: { local: { async set(value) { Object.assign(stored, value) } } },
    },
    document: { querySelectorAll(selector) {
      if (selector === 'tr') return rows
      if (selector === '.swal2-popup') return popup ? [popup] : []
      if (selector.startsWith('h1')) return [box({ textContent: 'ANIMACIÓN A LA LECTURA - 10MO DE EDUCACION GENERAL BASICA' })]
      if (selector.startsWith('button')) return [previous, next]
      return [box({ textContent: `Página ${page + 1} de ${total}` })]
    } },
  })
  vm.runInContext(source, context)
  const send = (type, grades, extra = {}) => new Promise((resolve) => listener(
    { type, payload: { subject: 'Animación a la lectura', level: '10mo', parallel: 'A', exportedAt: 'x', grades, ...extra } }, null,
    (result) => resolve(JSON.parse(JSON.stringify(result)))))
  return { shown, saves, stored, send, values: () => shown.map((student) => student.value) }
}

const people = Array.from({ length: 12 }, (_, i) => ({ dni: `01000000${String(i).padStart(2, '0')}`, name: `ALUMNO NUMERO ${i}` }))
const grades = people.map((person, i) => ({ ...person, grade: 5 + i / 4 }))
const expected = grades.map((item) => String(item.grade))

test('comparar no escribe y nombra a quien falta y a quien sobra', async () => {
  const page = portal(people)
  const absent = { dni: '0999999999', name: 'NO ESTA', grade: 9 }
  const result = await page.send('AULEKA_PREVIEW', [...grades.slice(1), absent])
  assert.equal(page.saves.length, 0)
  assert.equal(result.matches.length, 11)
  assert.deepEqual(result.missing, [absent])
  assert.match(result.extra[0].name, /ALUMNO NUMERO 0/)
})

test('corrige notas corridas aunque el portal cambie de página con demora', async () => {
  const page = portal(people.map((person, i) => ({ ...person, value: i ? expected[i - 1] : '9.25' })), { pageDelay: 4000 })
  const result = await page.send('AULEKA_APPLY', grades)
  assert.deepEqual(page.values(), expected)
  assert.equal(result.unchanged.length, 12)
  assert.equal(result.attempts, 1)
  assert.equal(page.stored.aulekaEducarEcuadorResult.result.ok, true)
})

test('repite solo la nota que el portal no guardó', async () => {
  const dni = people[7].dni
  const page = portal(people, { onSave: (saved, all) => saved !== dni || all.filter(([id]) => id === dni).length > 1 })
  const result = await page.send('AULEKA_APPLY', grades)
  assert.deepEqual(page.values(), expected)
  assert.equal(page.saves.length, 13)
  assert.equal(result.attempts, 2)
})

test('informa la nota que no se guarda tras tres intentos', async () => {
  const page = portal(people, { onSave: (dni) => dni !== people[7].dni })
  const result = await page.send('AULEKA_APPLY', grades)
  assert.equal(result.attempts, 3)
  assert.deepEqual(result.matches.map((row) => row.dni), [people[7].dni])
})

test('acepta la cédula sin cero inicial solo si coincide el nombre', async () => {
  const student = { dni: '750414237', name: 'VIVEROS BRITO DYLAN JOSHUE' }
  const item = { dni: '0750414237', name: 'Viveros Brito Dylan Joshué', grade: 9 }
  const page = portal([student])
  assert.equal((await page.send('AULEKA_APPLY', [item])).unchanged.length, 1)
  assert.deepEqual(page.values(), ['9'])
  const other = portal([{ ...student, name: 'OTRA PERSONA' }])
  assert.equal((await other.send('AULEKA_APPLY', [item])).missing.length, 1)
  assert.equal(other.saves.length, 0)
})

test('una casilla vacía no equivale a cero y un campo bloqueado se informa', async () => {
  const page = portal([people[0], { ...people[1], blocked: true }])
  const result = await page.send('AULEKA_PREVIEW', [{ ...grades[0], grade: 0 }, grades[1]])
  assert.equal(result.matches.length, 1)
  assert.equal(result.blocked.length, 1)
})

test('no escribe números donde el portal usa letras', async () => {
  const page = portal(people.map((person, i) => ({ ...person, value: i === 11 ? 'A+' : '' })))
  const result = await page.send('AULEKA_APPLY', grades)
  assert.match(result.error, /usa letras.*A\+/)
  assert.equal(page.saves.length, 0)
})

test('en una materia cualitativa exige comprobar que el portal acepta números', async () => {
  const empty = portal(people)
  assert.match((await empty.send('AULEKA_APPLY', grades, { qualitative: true })).error, /Materia cualitativa/)
  assert.equal(empty.saves.length, 0)
  const numeric = portal(people.map((person, i) => ({ ...person, value: i ? '' : '5' })))
  await numeric.send('AULEKA_APPLY', grades, { qualitative: true })
  assert.deepEqual(numeric.values(), expected)
})

test('espera cada guardado: no confunde los valores momentáneos con notas correctas', async () => {
  // Sin esperar, la segunda fila mostraría «1», igual a su nota, y se omitiría.
  const own = people.slice(0, 5).map((person, i) => ({ ...person, grade: i || 9 }))
  const page = portal(people.slice(0, 5), { saveDelay: 8000 })
  const result = await page.send('AULEKA_APPLY', own)
  assert.deepEqual(page.values(), own.map((item) => String(item.grade)))
  assert.equal(page.saves.length, 5)
  assert.equal(result.attempts, 1)
})

test('se detiene si el portal no responde y muestra el error que informa', async () => {
  const silent = portal(people, { answer: null })
  assert.match((await silent.send('AULEKA_APPLY', grades)).error, /no respondió/)
  assert.equal(silent.saves.length, 1)
  const failing = portal(people.slice(0, 1), { answer: 'Error al Guardar', onSave: () => false })
  const result = await failing.send('AULEKA_APPLY', grades.slice(0, 1))
  assert.match(result.matches[0].reason, /informó un error/)
})
