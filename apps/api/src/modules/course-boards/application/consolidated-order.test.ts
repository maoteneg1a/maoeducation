import { expect, it } from 'vitest'
import { subjectPosition } from './consolidated-order'

it('orders assigned subjects and retains electives before accompaniment', () => {
  const names = ['Lengua y Literatura', 'MATEMÁTICA', 'Ciencias Naturales', 'Estudios Sociales',
    'Educación Física', 'Educación Cultural y Artística', 'Lengua Extranjera - Inglés',
    'Animación a la Lectura', 'Orientación Vocacional y Profesional', 'Robótica', 'Acompañamiento Integral']
  expect([...names].reverse().sort((a, b) => subjectPosition(a) - subjectPosition(b))).toEqual(names)
  expect(subjectPosition('E.C.A.')).toBe(5)
  expect(subjectPosition('OVP')).toBe(8)
})
