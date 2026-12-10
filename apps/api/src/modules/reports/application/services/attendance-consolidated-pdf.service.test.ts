import { expect, it } from 'vitest'
import { buildAttendanceConsolidatedPdf } from './attendance-consolidated-pdf.service'

it('pagina una tabla larga sin crear páginas adicionales para el pie', async () => {
  const students = Array.from({ length: 40 }, (_, index) => ({
    id: String(index), name: `Estudiante de prueba ${index + 1}`, attended: 63, excused: 1, absent: 0, late: 2,
  }))
  const pdf = await buildAttendanceConsolidatedPdf({
    institutionName: 'Escuela de prueba',
    period: {
      id: 'period', name: 'Primer Trimestre', isActive: true, isClosed: false,
      academicYear: { id: 'year', name: '2026-2027' },
      startDate: new Date('2026-09-01'), endDate: new Date('2026-12-11'),
    },
    grades: [{
      id: 'grade', name: 'Sexto', parallels: [{ id: 'parallel', name: 'B', students }],
      totals: { attended: 2520, excused: 40, absent: 0, late: 80 },
    }],
  })

  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(2)
})
