import type { BoardSnapshot } from '../domain/course-board.types'

const subjects = [
  /^lengua y literatura\b/,
  /^matematicas?\b/,
  /^ciencias naturales\b/,
  /^(estudios sociales|ciencias sociales)\b/,
  /^educacion fisica\b/,
  /^(educacion cultural y artistica|eca)\b/,
  /\b(ingles|english)\b|^lengua extranjera$/,
  /^animacion a la lectura\b/,
  /^(orientacion vocacional|ovp)\b/,
]

export function subjectPosition(name: string) {
  const normalized = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f.]/g, '').trim().replace(/\s+/g, ' ')
  if (/^(civica y )?acompanamiento\b/.test(normalized)) return subjects.length + 1
  const index = subjects.findIndex(pattern => pattern.test(normalized))
  return index < 0 ? subjects.length : index
}

// Keep the original snapshot order for tutor confirmations and stored evidence.
export function orderedConsolidated(matrix: BoardSnapshot): BoardSnapshot {
  if (matrix.evaluationMode === 'preparatory') return matrix
  const subjects = [...matrix.subjects].sort((a, b) => subjectPosition(a.name) - subjectPosition(b.name))
  const positions = new Map(subjects.map((subject, index) => [subject.id, index]))
  const rows = matrix.rows.map(row => ({
    ...row,
    grades: [...row.grades].sort((a, b) =>
      (positions.get(a.assignmentId) ?? subjects.length) - (positions.get(b.assignmentId) ?? subjects.length)),
  }))
  return { ...matrix, subjects, rows }
}
