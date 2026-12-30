const test = require('node:test')
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { createServer } = require('node:http')
const { promisify } = require('node:util')
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((path) => path && existsSync(path))

const skip = !chrome && 'Requiere Chrome (CHROME_PATH)'
const tools = join(__dirname, '..')

/** Abre el portal simulado en Chrome real, con tiempo virtual, y devuelve su informe final. */
async function browse(query = '') {
  const profile = mkdtempSync(join(tmpdir(), 'auleka-conector-'))
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname
    const file = /^\/(tests\/fixtures|educarecuador-connector)\/[\w.-]+$/.test(path) && join(tools, path)
    if (!file || !existsSync(file)) return response.writeHead(404).end()
    response.writeHead(200, { 'Content-Type': path.endsWith('.js') ? 'text/javascript' : 'text/html' }).end(readFileSync(file))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const { stdout } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=2500000', '--dump-dom',
      `http://127.0.0.1:${server.address().port}/tests/fixtures/portal.html${query}`], { encoding: 'utf8', timeout: 60000, maxBuffer: 1e7 })
    const match = stdout.match(/<pre id="out">RESULTADO(.*)FIN<\/pre>/s)
    assert.ok(match, 'el recorrido no terminó')
    return JSON.parse(match[1])
  } finally {
    server.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

test('al iniciar sesión compara solo y, con un clic, carga y comprueba', { skip }, async () => {
  const report = await browse('?auto')
  assert.match(report.login, /Inicia sesión/)
  assert.match(report.review, /7 notas por cargar/)
  assert.equal(report.savesBefore, 0)
  assert.equal(report.covered, true)
  assert.match(report.done, /7 notas guardadas/)
  assert.equal(report.kept, true)
  assert.deepEqual(report.saves, [0, 0, 7, 0, 0, 0, 0, 0, 0])
  assert.equal(Object.keys(report.server).length, 7)
  assert.equal(report.closed, true)
  assert.deepEqual(report.left, [])
})

test('carga letras de Preparatoria solo donde coinciden indicador y estudiante', { skip }, async () => {
  const { preview, savesBefore, applied, server, saves } = await browse('?letras')
  assert.equal(savesBefore, 0)
  const [before, wrongCourse] = preview.subjects
  assert.equal(before.error, undefined)
  assert.equal(before.matches.length, 10)
  assert.match(wrongCourse.error, /no corresponden a este paralelo/)

  const [after] = applied.subjects
  assert.equal(after.unchanged.length, 10)
  assert.equal(after.matches.length, 0)
  assert.equal(after.attempts, 2) // un guardado falló aunque el portal anunció éxito
  assert.equal(saves, 8)
  // Mismo código con otro texto, o ausente: se informa y no se escribe.
  assert.deepEqual(after.absent.map((item) => item.code), ['I.EF.1.3.1', 'PROYECTO'])
  assert.deepEqual(after.missing.map((item) => item.name), ['Gemelo Igual Juan'])
  assert.deepEqual(after.extra.map((item) => item.name), ['NUEVO EN PORTAL LEO'])
  assert.deepEqual(server[0], {
    '0|0|0': 'A+', '0|0|1': 'B-', '0|1|0': 'A+', '0|1|1': 'B-', '0|2|0': 'A+', '0|2|1': 'B-', '0|4|0': 'D+',
    '2|0|0': 'C+', '2|1|0': 'C+', '2|2|0': 'C+',
  })
  assert.deepEqual(server[1], {})
})

test('recorre todas las materias en un portal simulado', { skip }, async () => {
  const { preview, savesAfterPreview, applied, server, saves } = await browse()

  assert.equal(savesAfterPreview, 0)
  assert.deepEqual(preview.map((s) => s.pending ?? null), [7, 7, 7, null, null, 7, null, null, null])
  // El servidor falló al leer: la pantalla puede conservar la materia anterior.
  assert.match(preview[8].error, /no pudo leer las notas/)

  assert.deepEqual(applied.map((s) => s.ok), [true, true, true, false, false, true, false, false, true])
  assert.match(applied[3].error, /no corresponden a este paralelo/)
  assert.match(applied[4].error, /más de una materia igual/)
  assert.match(applied[6].error, /No aparece en la lista/)
  assert.match(applied[7].error, /No aparece en la lista/) // misma materia y paralelo, otra jornada

  // 8vo B: el servidor perdió una nota que la pantalla mostraba; se detecta al volver a entrar.
  assert.deepEqual(applied.map((s) => s.attempts ?? null), [1, 2, 1, null, null, 1, null, null, 1])
  assert.deepEqual(saves, [7, 8, 7, 0, 0, 0, 7, 7, 0])
  for (const index of [0, 1, 2, 6, 7]) {
    assert.deepEqual(Object.entries(server[index]).sort().map(([key, value]) => [key[0], value]),
      Array.from({ length: 7 }, (_, i) => ['1', String(7 + i / 4)]))
  }
})
