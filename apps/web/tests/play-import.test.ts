import assert from 'node:assert/strict'
import test from 'node:test'
import { importQuestions } from '../src/features/play/content'

const bank = {
  title: 'Ciencias · 5.º',
  items: [
    {
      text: '¿Qué planeta es más grande? 🪐',
      options: ['Marte', 'Júpiter', 'Venus', 'Saturno'],
      answer: 1,
      note: 'Júpiter.',
    },
  ],
}
const json = JSON.stringify(bank)

test('importa el mensaje completo con bloque de código, marcas invisibles y referencias', () => {
  const code = json
    .replace('title', 'ti\u200Btle')
    .replace('Júpiter.', 'Júpiter.\uE200cite\uE202turn0search1\uE201')
  const fence = '```'
  assert.deepEqual(
    importQuestions(
      'Aquí tienes:\n' +
        fence +
        'json id="prueba"\n\uFEFF' +
        code +
        '\n' +
        fence +
        '\n:contentReference[oaicite:0]{index=0}',
    ),
    bank,
  )
})
test('repara comillas tipográficas, espacios especiales y comas finales', () => {
  const copy = json
    .replace(/"([^"]*)"/g, '“$1”')
    .replace(':', ':\u00a0')
    .replace(']}', '],}')
  assert.deepEqual(importQuestions(copy), bank)
})
test('mantiene las comillas, llaves y símbolos que forman parte de la pregunta', () => {
  const text = '¿Qué significa “año”? {x,} "sí" 👩‍🏫'
  const data = { ...bank, items: [{ ...bank.items[0], text }] }
  assert.deepEqual(importQuestions(JSON.stringify(data).replace(':', ':\u202F')), data)
})
test('rechaza copias incompletas o ambiguas e identifica la pregunta inválida', () => {
  assert.throws(() => importQuestions(json.slice(0, -5)), /completa/)
  assert.throws(() => importQuestions(json + json), /un solo banco/)
  assert.throws(() => importQuestions(json.replace('"answer":1', '"answer":4')), /Pregunta 1.*0 a 3/)
})
