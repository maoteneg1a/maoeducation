import { approvalText } from '../domain/minutes-approval'
import { orderedConsolidated } from './consolidated-order'
import { drawBoardReport } from './board-report-pdf'
import { boardPdfText, documentStyle, installBoardWatermark } from './board-pdf-style'
import { drawMeetingContent } from './meeting-pdf'
import PDFDocument from 'pdfkit'
import type { BoardSnapshot, BoardReportDocument } from '../domain/course-board.types'
import { toQualitativeCode } from '../../../shared/domain/grade-math'

export function buildBoardPdf(snapshot: BoardSnapshot, options: { currentScale?: boolean; version?:number; approvalOnly?: boolean; correctedAt?:string; report?: BoardReportDocument; conclusions?: string; chairName?: string; reports?: BoardReportDocument[] } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const paperSize = !options.report && (snapshot.subjects.length + 1 > 11 || snapshot.rows.length > 27) ? 'A3' : 'A4'
    const doc = new PDFDocument({ size: paperSize, layout: options.report ? 'portrait' : 'landscape', margin: 34, bufferPages: true })
    const chunks: Buffer[] = []
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('error', reject)
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    const style = documentStyle(snapshot)
    const qualitativeReporting = snapshot.qualitativeReporting
    const averageRangeColor = (value: number | null, bands = qualitativeReporting?.scale as Array<{min:number}> | undefined) => {
      if (value == null) return '#E2E8F0'
      const scale = bands?.length
        ? [...bands].sort((a, b) => b.min - a.min)
        : [{ min: 7 }, { min: 5 }, { min: 0 }]
      const index = scale.findIndex((band, bandIndex) => value >= band.min && (bandIndex === 0 || value < scale[bandIndex - 1].min))
      if (index <= 0) return '#DCFCE7'
      if (index >= scale.length - 1) return '#FEE2E2'
      return '#FEF3C7'
    }
    installBoardWatermark(doc, snapshot)
    doc.fillColor(style.textColor)
    function header(title: string) {
      const y = doc.y, width = doc.page.width - 68
      doc.font('Helvetica-Bold').fontSize(13)
      const height = doc.heightOfString(snapshot.institutionName, { width }) + doc.fontSize(11).heightOfString(title, { width }) + 26
      doc.save().fillColor(style.headerBackground).rect(34, y - 4, width, height).fill().restore()
      doc.fillColor(style.textColor).font('Helvetica-Bold').fontSize(13).text(snapshot.institutionName, { align: 'center' })
      doc.fontSize(11).text(title, { align: 'center' })
      doc.font('Helvetica').fontSize(9).text(`${snapshot.parallelName}${snapshot.meeting?.shift ? ` ${snapshot.meeting.shift}` : ''} · ${snapshot.yearName} · ${snapshot.periodName}`, { align: 'center' })
      doc.moveDown(0.6)
    }
    function paragraph(label: string, text: string) {
      if (doc.y > doc.page.height - 90) doc.addPage()
      doc.font('Helvetica-Bold').fontSize(10).text(boardPdfText(label))
      doc.font('Helvetica').fontSize(10).text(boardPdfText(text || '—'), { width: doc.page.width - 68 })
      doc.moveDown(0.7)
    }
    if (options.report) {
      drawBoardReport(doc, snapshot, options.report)
    } else {
      // Una sola matriz: nunca separa las materias en bloques.
      const subjects = orderedConsolidated(snapshot).subjects
      const headings = [...subjects.map(subject => subject.name), 'Comportamiento']
      const table = () => {
        const nameWidth = 190, numberWidth = 24, tableWidth = doc.page.width - 68
        const colWidth = (tableWidth - nameWidth - numberWidth) / headings.length
        const fontSize = colWidth < 45 ? 7 : 8
        doc.font('Helvetica-Bold').fontSize(fontSize)
        const headingHeight = Math.max(22, ...headings.map((heading) => doc.heightOfString(heading, { width: colWidth - 6 }))) + 8
        doc.font('Helvetica').fontSize(fontSize)
        const heights = snapshot.rows.map((row) => Math.max(14, doc.heightOfString(row.name, { width: nameWidth - 8 }) + 5))
        function tableHeader() {
          header(`${snapshot.config.title} · Consolidado`)
          const y = doc.y
          doc.font('Helvetica-Bold').fontSize(fontSize)
          doc.save().fillColor(style.tableHeaderBackground).rect(34, y - 3, tableWidth, headingHeight).fill().restore()
          doc.text('N.º', 37, y, { width: numberWidth - 4, height: headingHeight - 4 })
          doc.text('Apellidos y nombres', 34 + numberWidth + 3, y, { width: nameWidth - 6, height: headingHeight - 4 })
          headings.forEach((heading, i) => doc.text(heading, 34 + numberWidth + nameWidth + i * colWidth + 3, y, { width: colWidth - 6, height: headingHeight - 4, align: 'center' }))
          doc.x = 34; doc.y = y + headingHeight
        }
        tableHeader()
        snapshot.rows.forEach((row, index) => {
          const height = heights[index]
          if (doc.y + height > doc.page.height - 64) { doc.addPage({ size: paperSize, layout: 'landscape', margin: 34 }); tableHeader() }
          const y = doc.y
          doc.font('Helvetica').fontSize(fontSize).text(String(index + 1), 37, y, { width: numberWidth - 4 })
          doc.text(row.name, 34 + numberWidth + 3, y, { width: nameWidth - 8 })
          subjects.forEach((subject, i) => {
            const grade = row.grades.find((item) => item.assignmentId === subject.id)
            const gradeDisplay = qualitativeReporting?.enabled && grade?.qualitativeCode
              ? `${grade.qualitativeCode}  ${grade.numericDisplay ?? (grade.value == null ? '—' : grade.value.toFixed(2))}`
              : grade?.display ?? '—'
            doc.text(`${gradeDisplay}${grade?.partial ? ' *' : ''}`, 34 + numberWidth + nameWidth + i * colWidth + 3, y, { width: colWidth - 6, align: 'center' })
          })
          doc.text(row.behavior || '—', 34 + numberWidth + nameWidth + subjects.length * colWidth + 3, y, { width: colWidth - 6, align: 'center' })
          doc.moveTo(34, y + height - 3).lineTo(doc.page.width - 34, y + height - 3).strokeColor(style.borderColor).lineWidth(0.3).stroke()
          doc.x = 34; doc.y = y + height
        })
        const averageHeight = 24
        if (doc.y + averageHeight > doc.page.height - 64) { doc.addPage({ size: paperSize, layout: 'landscape', margin: 34 }); tableHeader() }
        const averageY = doc.y
        doc.save().fillColor(style.tableHeaderBackground).rect(34, averageY - 2, numberWidth + nameWidth, averageHeight).fill().restore()
        doc.fillColor(style.textColor).font('Helvetica-Bold').fontSize(Math.max(7, fontSize))
        doc.text(snapshot.evaluationMode === 'preparatory' ? 'RESULTADOS DEL CURSO' : 'PROMEDIO POR MATERIA', 34 + numberWidth + 3, averageY + 4, { width: nameWidth - 8 })
        subjects.forEach((subject, i) => {
          if (snapshot.evaluationMode === 'preparatory') {
            const counts = Object.fromEntries((snapshot.preparatoryScale ?? []).map((scale) => [scale.code, snapshot.rows.filter((row) => row.grades.find((item) => item.assignmentId === subject.id)?.qualitativeCode === scale.code).length]))
            const missing = snapshot.rows.filter((row) => !row.grades.find((item) => item.assignmentId === subject.id)?.qualitativeCode).length
            const display = (snapshot.preparatoryScale ?? []).filter((scale) => counts[scale.code] > 0).map((scale) => `${scale.code}×${counts[scale.code]}`).concat(missing > 0 ? [`Pend.×${missing}`] : []).join(' · ') || '—'
            const cellX = 34 + numberWidth + nameWidth + i * colWidth
            doc.save().fillColor('#EEF2FF').rect(cellX, averageY - 2, colWidth, averageHeight).fill().restore()
            doc.fillColor('#172033').text(display, cellX + 3, averageY + 4, { width: colWidth - 6, align: 'center' })
            return
          }
          const values = snapshot.rows
            .map((row) => row.grades.find((item) => item.assignmentId === subject.id)?.value)
            .filter((value): value is number => value != null)
          const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
          const numeric = average == null ? '—' : average.toFixed(2)
          const bands = subject.isQualitative && qualitativeReporting?.subjectScale || qualitativeReporting?.scale
          const qualitative = qualitativeReporting?.enabled && average != null
            ? toQualitativeCode(Number(numeric), bands ?? [])
            : null
          const cellX = 34 + numberWidth + nameWidth + i * colWidth
          doc.save().fillColor(averageRangeColor(average, bands)).rect(cellX, averageY - 2, colWidth, averageHeight).fill().restore()
          doc.fillColor('#172033').text(qualitative ? `${qualitative}  ${numeric}` : numeric, cellX + 3, averageY + 4, { width: colWidth - 6, align: 'center' })
        })
        doc.x = 34; doc.y = averageY + averageHeight
        doc.fillColor(style.textColor).font('Helvetica').fontSize(7).text('— Sin calificación registrada. * Faltan componentes de la nota del período.', 34, doc.y + 4, { width: tableWidth })
        if (snapshot.evaluationMode === 'preparatory') {
          const legend = (snapshot.preparatoryScale ?? []).map((item) => `${item.code}: ${item.label}`).join(' · ')
          const legendY = doc.y + 4
          const legendHeight = Math.max(20, doc.font('Helvetica-Bold').fontSize(7).heightOfString(`ESCALA DE PREPARATORIA · ${legend}`, { width: tableWidth - 16 }) + 10)
          doc.save().fillColor(style.headerBackground).roundedRect(34, legendY, tableWidth, legendHeight, 4).fill().restore()
          doc.fillColor(style.textColor).text(`ESCALA DE PREPARATORIA · ${legend} · No se calcula promedio numérico.`, 42, legendY + 5, { width: tableWidth - 16, align: 'center' })
          doc.y = legendY + legendHeight
        } else if (qualitativeReporting?.enabled) {
          const legend = qualitativeReporting.scale.map((band) => `${band.code}: ${band.label} (${band.min.toFixed(2)}–${band.max.toFixed(2)})`).concat(`${qualitativeReporting.notEvaluatedCode}: ${qualitativeReporting.notEvaluatedLabel}`).join(' · ')
          const extra = qualitativeReporting.subjectScale
            ? '\n' + snapshot.subjects.filter(s=>s.isQualitative).map(s=>s.name).join(' / ') + ' · ' + qualitativeReporting.subjectScale.map(b=>b.code+' ('+b.min.toFixed(2)+'–'+b.max.toFixed(2)+')').join(' · ') : ''
          const legendY = doc.y + 4
          const legendHeight = Math.max(20, doc.font('Helvetica-Bold').fontSize(7).heightOfString(`ESCALA CUALITATIVA · ${legend}${extra}`, { width: tableWidth - 16 }) + 10)
          doc.save().fillColor(style.headerBackground).roundedRect(34, legendY, tableWidth, legendHeight, 4).fill().restore()
          doc.fillColor(style.textColor).text(`ESCALA CUALITATIVA · ${legend}${extra}`, 42, legendY + 5, { width: tableWidth - 16, align: 'center' })
          doc.y = legendY + legendHeight
        }
        return 0
      }
      table()
      if (options.conclusions !== undefined) {
        if (snapshot.meeting) {
          doc.addPage({ size: 'A4', layout: 'portrait', margin: 34 })
          drawMeetingContent(doc, snapshot, 'MINUTES', options)
        } else {
        doc.addPage(); header(`${snapshot.config.title} · Acta de cierre`)
        paragraph('Tutor/a', snapshot.tutorName)
        paragraph('Dirige la reunión', options.chairName || snapshot.tutorName)
        for (const report of options.reports ?? []) {
          paragraph(`${report.title} · ${report.authorName}${report.subjectName ? ` · ${report.subjectName}` : ''}`, `${report.labels.situation}: ${report.situation}\n${report.labels.actions}: ${report.actions || '—'}\n${report.labels.recommendations}: ${report.recommendations || '—'}`)
        }
        paragraph('Acuerdos y conclusiones', options.conclusions)
        if (snapshot.approval) paragraph('APROBACIÓN', approvalText(snapshot.approval))
        doc.moveDown(2).text('Firma de quien dirige: _________________________     Firma del tutor: _________________________')
        }
      }
    }
    const range = doc.bufferedPageRange()
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i)
      const bottomMargin = doc.page.margins.bottom
      doc.page.margins.bottom = 0
      doc.font('Helvetica').fontSize(7).fillColor('#555555').text(
        `${options.currentScale ? "Copia de consulta · Escala vigente · " : ""}${options.version ? "Acta v"+options.version+(options.approvalOnly ? " con aprobación" : options.correctedAt ? " corregida" : "")+" · " : ""}Emitido: ${new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' }).format(new Date(options.correctedAt ?? snapshot.generatedAt))} · Página ${i + 1} de ${range.count}`,
        34, doc.page.height - 32, { width: doc.page.width - 68, lineBreak: false, align: 'center' },
      )
      doc.page.margins.bottom = bottomMargin
    }
    doc.end()
  })
}

export function renderArchivedMinutes(archive: {
  matrix: BoardSnapshot
  conclusions: string
  version?: number
  approvalOnly?: boolean
  correctedAt?: string
  reports?: Array<{ snapshot: BoardReportDocument }>
}, currentScale = false) {
  return buildBoardPdf(archive.matrix, {
    currentScale,
    version: archive.version, approvalOnly: archive.approvalOnly, correctedAt: archive.correctedAt, conclusions: archive.conclusions,
    chairName: archive.matrix.chairName,
    reports: archive.reports?.map(report => report.snapshot),
  })
}
