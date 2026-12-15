import PDFDocument from 'pdfkit'
import type { getAttendanceConsolidated } from './attendance-consolidated.service'

type Report = Awaited<ReturnType<typeof getAttendanceConsolidated>>
const date = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'UTC' })
const headings = ['Nombre', 'Asistidos', 'Justificados', 'Injustificados', 'Atrasos']

const rowStyles = {
  heading: { fill: '#204063', text: '#ffffff', bold: true },
  parallel: { fill: '#e8eef5', text: '#204063', bold: true },
  student: { fill: '#ffffff', text: '#172033', bold: false },
  alternate: { fill: '#f4f7fa', text: '#172033', bold: false },
  total: { fill: '#dbe8f5', text: '#152f4b', bold: true },
} as const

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
  const widths = [207, 67, 83, 92, 62]
  const width = widths.reduce((sum, cell) => sum + cell, 0)
  let y = left
  let pageNumber = 0

  function line(text: string, size: number, bold = false) {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor('#172033')
      .text(text, left, y, { width })
    y = doc.y + 5
  }

  function row(values: string[], height: number, kind: keyof typeof rowStyles = 'student') {
    const style = rowStyles[kind]
    doc.rect(left, y, width, height).fill(style.fill)
    let x = left
    values.forEach((value, index) => {
      if (index) {
        doc.strokeColor(kind === 'heading' ? '#50708e' : '#d9e3ed').lineWidth(0.5)
          .moveTo(x, y).lineTo(x, y + height).stroke()
      }
      doc.font(style.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor(style.text)
        .text(value, x + 8, y + 5, {
          width: values.length === 1 ? width - 16 : widths[index] - 16,
          align: index ? 'right' : 'left',
        })
      x += widths[index]
    })
    doc.strokeColor('#d9e3ed').lineWidth(0.5).rect(left, y, width, height).stroke()
    y += height
  }

  function page(grade?: string) {
    doc.addPage()
    y = left
    pageNumber++
    doc.rect(left, y, width, 4).fill('#204063')
    y += 14
    line(report.institutionName, 10, true)
    line('Consolidado trimestral de asistencia', 18, true)
    line(`${report.period.academicYear.name} · ${report.period.name} · ${date.format(report.period.startDate)} al ${date.format(report.period.endDate)}`, 10)
    if (grade) {
      y += 10
      line(grade, 13, true)
      row(headings, 24, 'heading')
    }

    const footer = doc.page.height - 42
    doc.strokeColor('#d9e3ed').lineWidth(0.5).moveTo(left, footer).lineTo(left + width, footer).stroke()
    const bottomMargin = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    doc.font('Helvetica').fontSize(8).fillColor('#475569')
      .text('Asistidos incluye los días registrados con atraso.', left, footer + 8, { lineBreak: false })
      .text(`Página ${pageNumber}`, left, footer + 8, { width, align: 'right', lineBreak: false })
    doc.page.margins.bottom = bottomMargin
  }

  const numbers = (totals: Report['grades'][number]['totals']) =>
    [String(totals.attended), String(totals.excused), String(totals.absent), String(totals.late)]

  if (!report.grades.length) {
    page()
    line('No hay grados disponibles para este período.', 10)
  }
  for (const grade of report.grades) {
    page(grade.name)
    const remaining = () => doc.page.height - doc.page.margins.bottom - 12 - y
    for (const parallel of grade.parallels) {
      const label = `Paralelo ${parallel.name}`
      if (remaining() < 44) page(grade.name)
      row([label], 22, 'parallel')
      if (!parallel.students.length) row(['Sin estudiantes'], 22)
      for (const [index, student] of parallel.students.entries()) {
        doc.font('Helvetica').fontSize(10)
        const height = Math.max(20, doc.heightOfString(student.name, { width: widths[0] - 16 }) + 10)
        if (remaining() < height) {
          page(grade.name)
          row([label], 22, 'parallel')
        }
        row([student.name, ...numbers(student)], height, index % 2 ? 'alternate' : 'student')
      }
    }
    if (remaining() < 22) page(grade.name)
    row(['Total del grado', ...numbers(grade.totals)], 22, 'total')
  }

  doc.end()
  return pdf
}
