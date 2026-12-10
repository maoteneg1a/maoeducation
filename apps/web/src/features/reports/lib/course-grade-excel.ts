import { Workbook, type Border, type Cell } from 'exceljs'
import { safeSpreadsheetName } from '@/shared/lib/utils'
import type { CourseGradeColumnKind, CourseGradeSheet } from './course-grade-sheet'

const colors: Record<CourseGradeColumnKind, { header: string; cell: string; text?: string }> = {
  activity: { header: 'F1F5F9', cell: 'FFFFFF' },
  average: { header: 'E2E8F0', cell: 'F8FAFC' },
  component: { header: 'EDE9FE', cell: 'F5F3FF', text: '2E1065' },
  formative: { header: 'CCFBF1', cell: 'F0FDFA', text: '042F2E' },
  summative: { header: 'FEF3C7', cell: 'FFFBEB', text: '451A03' },
  total: { header: 'E0F2FE', cell: 'F0F9FF', text: '082F49' },
}

const gridLine: Partial<Border> = { style: 'thin', color: { argb: 'FFE2E8F0' } }
const subjectLine: Partial<Border> = { style: 'medium', color: { argb: 'FF94A3B8' } }
const identificationColumns = 2

function styleCell(cell: Cell, kind: CourseGradeColumnKind, header: boolean, firstInSubject: boolean) {
  const color = colors[kind]
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${header ? color.header : color.cell}` } }
  cell.font = { name: 'Calibri', size: 11, bold: header || kind === 'total', color: { argb: `FF${color.text ?? '0F172A'}` } }
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: header }
  cell.border = { top: gridLine, right: gridLine, bottom: gridLine, left: firstInSubject ? subjectLine : gridLine }
}

export async function exportCourseGradeSheet(sheet: CourseGradeSheet, title: string, institution: string | undefined, context: string[]) {
  const workbook = new Workbook()
  const headerRows = sheet.wide ? 4 : 3
  const worksheet = workbook.addWorksheet('Calificaciones', {
    views: [{ state: 'frozen', xSplit: identificationColumns, ySplit: headerRows, showGridLines: false }],
  })
  const columns = sheet.groups.flatMap(group => group.columns)
  const lastColumn = identificationColumns + columns.length
  worksheet.columns = [{ width: 43 }, { width: 15 }, ...columns.map(() => ({ width: sheet.wide ? 23 : 26 }))]

  worksheet.getCell('A1').value = institution || title
  worksheet.getCell('A2').value = context.filter(Boolean).join(' · ')
  for (const row of [1, 2]) {
    worksheet.mergeCells(row, 1, row, Math.min(lastColumn, 5))
    worksheet.getRow(row).height = row === 1 ? 24 : 20
    worksheet.getCell(row, 1).font = { name: 'Calibri', size: row === 1 ? 14 : 11, bold: row === 1, color: { argb: 'FF0F172A' } }
    worksheet.getCell(row, 1).alignment = { vertical: 'middle' }
  }

  for (const [index, label] of ['Estudiante', 'Cédula'].entries()) {
    const column = index + 1
    if (sheet.wide) worksheet.mergeCells(3, column, 4, column)
    const cell = worksheet.getCell(3, column)
    cell.value = label
    styleCell(cell, 'activity', true, false)
  }

  worksheet.getRow(3).height = 30
  if (sheet.wide) worksheet.getRow(4).height = 66
  let offset = identificationColumns
  const subjectStarts = new Set<number>()
  for (const [groupIndex, group] of sheet.groups.entries()) {
    const first = offset + 1
    offset += group.columns.length
    if (groupIndex > 0) subjectStarts.add(first)
    if (first < offset) worksheet.mergeCells(3, first, 3, offset)
    const header = worksheet.getCell(3, first)
    header.value = group.name
    styleCell(header, sheet.wide ? 'activity' : 'total', true, groupIndex > 0)
    header.alignment = { ...header.alignment, horizontal: 'left', indent: 1 }
  }

  if (sheet.wide) {
    columns.forEach((column, index) => {
      const number = index + identificationColumns + 1
      const cell = worksheet.getCell(4, number)
      cell.value = column.label
      styleCell(cell, column.kind, true, subjectStarts.has(number))
    })
  }

  for (const student of sheet.rows) {
    const row = worksheet.addRow([student.name, student.dni ?? '', ...student.values])
    row.height = 28
    for (const number of [1, 2]) {
      const cell = row.getCell(number)
      styleCell(cell, 'activity', false, false)
      cell.alignment = { ...cell.alignment, horizontal: 'left', wrapText: true }
    }
    columns.forEach((column, index) => {
      const number = index + identificationColumns + 1
      const cell = row.getCell(number)
      styleCell(cell, column.kind, false, subjectStarts.has(number))
      cell.numFmt = '0.00'
    })
  }

  const bytes = await workbook.xlsx.writeBuffer()
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${safeSpreadsheetName(`${title}_${context.join('_')}`)}.xlsx`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
