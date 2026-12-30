const PAYLOAD_KEY = 'aulekaEducarEcuadorPayload'

function validPayload(payload) {
  return payload?.format === 'auleka-educarecuador-grades' &&
    (payload.version === 1 || (payload.version === 2 && payload.qualitative === true)) &&
    payload.gradeType === 'trimester_final_average' &&
    [payload.subject, payload.level, payload.parallel].every((value) => typeof value === 'string' && value.trim()) &&
    Array.isArray(payload.grades) && payload.grades.length > 0 &&
    payload.grades.every((row) => typeof row?.dni === 'string' && row.dni.trim() && Number.isFinite(row.grade))
}

const LETTERS = new Set(['A+', 'A-', 'B+', 'B-', 'C+', 'C-', 'D+', 'D-', 'E+', 'E-'])
const text = (value) => typeof value === 'string' && value.trim() !== ''

function validLetters(payload) {
  return payload?.format === 'auleka-educarecuador-letters' && payload.version === 1 && Number.isInteger(payload.periodNumber) &&
    [payload.subject, payload.level, payload.parallel].every(text) &&
    Array.isArray(payload.indicators) && payload.indicators.length > 0 && payload.indicators.every((item) => text(item?.code) && text(item.text)) &&
    Array.isArray(payload.students) && payload.students.length > 0 &&
    payload.students.every((student) => text(student?.name) && Object.values(student.letters ?? {}).every((letter) => LETTERS.has(letter)))
}

function validBatch(batch) {
  return batch?.format === 'auleka-educarecuador-batch' && batch.version === 1 &&
    Array.isArray(batch.items) && batch.items.length > 0 &&
    batch.items.every((item) => validLetters(item) || (validPayload(item) && Number.isInteger(item.periodNumber)))
}

window.addEventListener('message', async (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return
  const message = event.data
  if (message?.type !== 'AULEKA_EDUCAR_ECUADOR_PREPARE' || typeof message.requestId !== 'string') return
  try {
    if (![validPayload, validLetters, validBatch].some((valid) => valid(message.payload))) throw new Error('Los promedios preparados por Auleka no son válidos')
    await chrome.storage.local.remove('aulekaEducarEcuadorResult')
    await chrome.storage.local.set({ [PAYLOAD_KEY]: { payload: message.payload, savedAt: Date.now() } })
    window.postMessage({ type: 'AULEKA_EDUCAR_ECUADOR_READY', requestId: message.requestId, ok: true }, event.origin)
  } catch (error) {
    window.postMessage({ type: 'AULEKA_EDUCAR_ECUADOR_READY', requestId: message.requestId, ok: false, error: error.message }, event.origin)
  }
})
