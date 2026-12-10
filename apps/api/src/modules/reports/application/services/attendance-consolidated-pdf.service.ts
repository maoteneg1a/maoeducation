import PDFDocument from 'pdfkit'
import type { getAttendanceConsolidated } from './attendance-consolidated.service'

type Report = Awaited<ReturnType<typeof getAttendanceConsolidated>>
const date = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'UTC' })
const headings = ['Nombre', 'Asistidos', 'Justificados', 'Injustificados']

export function buildAttendanceConsolidatedPdf(report: Report) {
  const doc = new PDFDocument({
    autoFirstPage: false,
    size: 'A4',
    margin: 42,
    info: { Title: 'Consolidado trimestral de asistencia' },
  })
  const pdf = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    doc.on('data', chunk => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  const left = 42
  const widths = [259, 70, 83, 99]
  const width = widths.reduce((sum, cell) => sum + cell, 0)
  let y = left

  function line(text: string, size: number, bold = false) {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor('#172033')
      .text(text, left, y, { width })
    y = doc.y + 5
  }

  function row(values: string[], height: number, emphasized = false) {
    if (emphasized) doc.rect(left, y, width, height).fill('#edf2f8')
    let x = left
    values.forEach((value, index) => {
      doc.font(emphasized ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#172033')
        .text(value, x + 7, y + 5, { width: widths[index] - 14, align: index ? 'right' : 'left' })
      x += widths[index]
    })
    y += height
    doc.strokeColor('#dce3ec').lineWidth(0.5).moveTo(left, y).lineTo(left + width, y).stroke()
  }

  function page(grade?: string) {
    doc.addPage()
    y = left
    line(report.institutionName, 11, true)
    line('Consolidado trimestral de asistencia', 17, true)
    line(`${report.period.academicYear.name} · ${report.period.name}`, 11)
    line(`${date.format(report.period.startDate)} al ${date.format(report.period.endDate)}`, 10)
    line('Se cuentan los días con registro. Los atrasos cuentan como asistidos.', 9)
    y += 12
    if (grade) {
      line(grade, 13, true)
      row(headings, 22, true)
    }
  }

  const numbers = (totals: Report['grades'][number]['totals']) =>
    [String(totals.attended), String(totals.excused), String(totals.absent)]

  if (!report.grades.length) {
    page()
    line('No hay grados disponibles para este período.', 10)
  }
  for (const grade of report.grades) {
    page(grade.name)
    const remaining = () => doc.page.height - doc.page.margins.bottom - y
    for (const parallel of grade.parallels) {
      const label = `Paralelo ${parallel.name}`
      if (remaining() < 44) page(grade.name)
      row([label], 22, true)
      if (!parallel.students.length) row(['Sin estudiantes'], 22)
      for (const student of parallel.students) {
        doc.font('Helvetica').fontSize(10)
        const height = Math.max(22, doc.heightOfString(student.name, { width: widths[0] - 14 }) + 10)
        if (remaining() < height) {
          page(grade.name)
          row([label], 22, true)
        }
        row([student.name, ...numbers(student)], height)
      }
    }
    if (remaining() < 22) page(grade.name)
    row(['Total del grado', ...numbers(grade.totals)], 22, true)
  }

  doc.end()
  return pdf
}
