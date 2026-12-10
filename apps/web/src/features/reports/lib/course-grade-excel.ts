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
const subjectHeaderRow = 5

interface CourseGradeLetterhead {
  title: string
  institution?: string
  logoSource?: string
  academicYear: string
  context: string[]
}

function styleCell(cell: Cell, kind: CourseGradeColumnKind, header: boolean, firstInSubject: boolean) {
  const color = colors[kind]
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${header ? color.header : color.cell}` } }
  cell.font = { name: 'Calibri', size: 11, bold: header || kind === 'total', color: { argb: `FF${color.text ?? '0F172A'}` } }
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: header }
  cell.border = { top: gridLine, right: gridLine, bottom: gridLine, left: firstInSubject ? subjectLine : gridLine }
}

async function readLogo(source?: string) {
  if (!source) return null
  const image = new Image()
  if (!source.startsWith('data:')) image.crossOrigin = 'anonymous'
  image.src = source
  let timeout: number | undefined
  try {
    await Promise.race([
      image.decode(),
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => reject(new Error('Logo no disponible')), 3000)
      }),
    ])
    const ratio = 80 / Math.max(image.naturalWidth, image.naturalHeight)
    const width = Math.max(1, Math.round(image.naturalWidth * ratio))
    const height = Math.max(1, Math.round(image.naturalHeight * ratio))
    const canvas = document.createElement('canvas')
    canvas.width = width * 2
    canvas.height = height * 2
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { base64: canvas.toDataURL('image/png'), width, height }
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function exportCourseGradeSheet(
  sheet: CourseGradeSheet,
  { title, institution, logoSource, academicYear, context }: CourseGradeLetterhead,
) {
  const logo = await readLogo(logoSource)
  const workbook = new Workbook()
  const columnHeaderRow = subjectHeaderRow + 1
  const headerRows = sheet.wide ? columnHeaderRow : subjectHeaderRow
  const worksheet = workbook.addWorksheet('Calificaciones', {
    views: [{ state: 'frozen', xSplit: identificationColumns, ySplit: headerRows, showGridLines: false }],
  })
  const columns = sheet.groups.flatMap(group => group.columns)
  const lastColumn = identificationColumns + columns.length
  worksheet.columns = [{ width: 43 }, { width: 15 }, ...columns.map(() => ({ width: sheet.wide ? 23 : 26 }))]

  const firstHeadingColumn = logo ? 2 : 1
  const lastHeadingColumn = Math.min(lastColumn, 5)
  const headingLines = [
    { text: institution?.toLocaleUpperCase('es') ?? '', height: 26, size: 14, bold: true },
    { text: academicYear ? `Año lectivo ${academicYear}` : '', height: 19, size: 11 },
    { text: title, height: 24, size: 13, bold: true },
    { text: context.filter(Boolean).join(' · '), height: 20, size: 11 },
  ]
  headingLines.forEach(({ text, height, size, bold }, index) => {
    const row = index + 1
    worksheet.mergeCells(row, firstHeadingColumn, row, lastHeadingColumn)
    worksheet.getRow(row).height = height
    const cell = worksheet.getCell(row, firstHeadingColumn)
    cell.value = text
    cell.font = { name: 'Calibri', size, bold, color: { argb: 'FF0F172A' } }
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  if (logo) {
    const imageId = workbook.addImage({ base64: logo.base64, extension: 'png' })
    worksheet.addImage(imageId, { tl: { col: 0.55, row: 0.55 }, ext: { width: logo.width, height: logo.height } })
  }

  for (const [index, label] of ['Estudiante', 'Cédula'].entries()) {
    const column = index + 1
    if (sheet.wide) worksheet.mergeCells(subjectHeaderRow, column, columnHeaderRow, column)
    const cell = worksheet.getCell(subjectHeaderRow, column)
    cell.value = label
    styleCell(cell, 'activity', true, false)
  }

  worksheet.getRow(subjectHeaderRow).height = 30
  if (sheet.wide) worksheet.getRow(columnHeaderRow).height = 66
  let offset = identificationColumns
  const subjectStarts = new Set<number>()
  for (const [groupIndex, group] of sheet.groups.entries()) {
    const first = offset + 1
    offset += group.columns.length
    if (groupIndex > 0) subjectStarts.add(first)
    if (first < offset) worksheet.mergeCells(subjectHeaderRow, first, subjectHeaderRow, offset)
    const header = worksheet.getCell(subjectHeaderRow, first)
    header.value = group.name
    styleCell(header, sheet.wide ? 'activity' : 'total', true, groupIndex > 0)
    header.alignment = { ...header.alignment, horizontal: 'left', indent: 1 }
  }

  if (sheet.wide) {
    columns.forEach((column, index) => {
      const number = index + identificationColumns + 1
      const cell = worksheet.getCell(columnHeaderRow, number)
      cell.value = column.label
      styleCell(cell, column.kind, true, subjectStarts.has(number))
    })
  }

  for (const student of sheet.rows) {
    const row = worksheet.addRow([student.name, student.dni ?? '', ...student.values.map(value => value == null ? null : Number(value.toFixed(2)))])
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
  anchor.download = `${safeSpreadsheetName(`${title}_${[...context, academicYear].filter(Boolean).join('_')}`)}.xlsx`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
