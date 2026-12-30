const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { existsSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((path) => path && existsSync(path))

test('recorre todas las materias en un portal simulado', { skip: !chrome && 'Requiere Chrome (CHROME_PATH)' }, () => {
  const profile = mkdtempSync(join(tmpdir(), 'auleka-conector-'))
  let html
  try {
    html = execFileSync(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=1500000', '--dump-dom',
      pathToFileURL(join(__dirname, 'fixtures/portal.html')).href], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000 })
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  const match = html.match(/<pre id="out">RESULTADO(.*)FIN<\/pre>/)
  assert.ok(match, 'el recorrido no terminó')
  const { preview, savesAfterPreview, applied, server, saves } = JSON.parse(match[1])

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
