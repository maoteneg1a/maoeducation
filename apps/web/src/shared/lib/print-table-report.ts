interface TableReportOptions {
  table: HTMLTableElement
  title: string
  institution?: string | null
  context: string[]
  letterhead?: { logoSource?: string; academicYear: string }
}

const DATA_COLUMNS_PER_PAGE = 9

function cellText(cell: HTMLTableCellElement) {
  return (cell.dataset.printText ?? cell.querySelector<HTMLElement>('[data-print-text]')?.dataset.printText ?? cell.innerText)
    .replace(/\s+/g, ' ')
    .trim()
}

function tableHeadings(table: HTMLTableElement) {
  const rows = Array.from(table.tHead?.rows ?? [])
  const grid: HTMLTableCellElement[][] = rows.map(() => [])
  rows.forEach((row, rowIndex) => {
    let column = 0
    for (const cell of row.cells) {
      while (grid[rowIndex][column]) column++
      const rowEnd = cell.rowSpan === 0 ? rows.length : Math.min(rowIndex + cell.rowSpan, rows.length)
      for (let y = rowIndex; y < rowEnd; y++) {
        for (let x = column; x < column + cell.colSpan; x++) grid[y][x] = cell
      }
      column += cell.colSpan
    }
  })
  return Array.from({ length: Math.max(0, ...grid.map(row => row.length)) }, (_, column) => (
    [...new Set(grid.flatMap(row => row[column] ? [row[column]] : []))].map(cellText).filter(Boolean)
  ))
}

/** Abre una vista de impresión aislada y repite la primera columna en las tablas anchas. */
export function printTableReport({ table, title, institution, context, letterhead }: TableReportOptions): boolean {
  const headings = tableHeadings(table)
  const rows = Array.from(table.tBodies).flatMap(body =>
    Array.from(body.rows, row => Array.from(row.cells, cellText)),
  )
  if (!headings.length) return false

  const preview = window.open('', '_blank')
  if (!preview) return false
  preview.opener = null
  const { document } = preview
  document.title = title
  document.documentElement.lang = 'es'
  const style = document.createElement('style')
  style.textContent = `
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font: 10pt system-ui, sans-serif; color: #152536; background: white; }
    section + section { break-before: page; }
    h1 { margin: 2mm 0; font-size: 16pt; }
    p { margin: 0 0 2mm; }
    .context { color: #334155; }
    .letterhead { position: relative; border-bottom: .4mm solid #94a3b8; padding: 0 20mm 2mm; text-align: center; }
    .letterhead .institution { font-size: 12pt; font-weight: 700; }
    .letterhead h1 { margin: 1mm 0; font-size: 14pt; }
    .letterhead img { position: absolute; inset: 0 auto 0 1mm; margin: auto 0; width: 15mm; height: 15mm; object-fit: contain; }
    table { width: 100%; table-layout: fixed; border-collapse: collapse; margin-top: 4mm; font-size: 8pt; }
    col:first-child { width: 48mm; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th, td { border: .25mm solid #a8b6c5; padding: 1.2mm; overflow-wrap: anywhere; }
    thead th { background: #e7eef6; }
    tbody th, tbody td { padding-block: .65mm; }
    td, thead th { text-align: center; }
    th:first-child { text-align: left; }
    .group { display: block; color: #475569; font-size: .9em; font-weight: normal; }
    @media screen {
      body { margin: 16px; }
      .print-action {
        margin-bottom: 12px; padding: 6px 10px; border: 1px solid #a8b6c5; border-radius: 6px;
        font: inherit; color: inherit; background: white; cursor: pointer;
      }
      section + section { margin-top: 24px; }
    }
    @media print {
      body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      .print-action { display: none; }
    }
  `
  document.head.append(style)

  function appendText(parent: HTMLElement, tag: string, value: string, className?: string) {
    const child = document.createElement(tag)
    child.textContent = value
    if (className) child.className = className
    parent.append(child)
    return child
  }

  const printAction = document.createElement('button')
  printAction.type = 'button'
  printAction.className = 'print-action'
  printAction.textContent = 'Imprimir PDF'
  printAction.addEventListener('click', () => preview.print())
  document.body.append(printAction)

  const columns = headings.slice(1).map((_, index) => index + 1)
  const sections = Math.max(1, Math.ceil(columns.length / DATA_COLUMNS_PER_PAGE))
  for (let index = 0; index < sections; index++) {
    const start = index * DATA_COLUMNS_PER_PAGE
    const chunk = columns.slice(start, start + DATA_COLUMNS_PER_PAGE)
    const selected = [0, ...chunk]
    const section = document.createElement('section')
    document.body.append(section)
    const heading = document.createElement('header')
    section.append(heading)
    if (letterhead) {
      heading.className = 'letterhead'
      if (letterhead.logoSource) {
        const logo = document.createElement('img')
        logo.alt = ''
        logo.addEventListener('error', () => logo.remove(), { once: true })
        logo.src = letterhead.logoSource
        heading.append(logo)
      }
      if (institution) appendText(heading, 'p', institution.toLocaleUpperCase('es'), 'institution')
      if (letterhead.academicYear) appendText(heading, 'p', `Año lectivo ${letterhead.academicYear}`, 'context')
    } else if (institution) appendText(heading, 'p', institution, 'context')
    appendText(heading, 'h1', title)
    appendText(heading, 'p', context.filter(Boolean).join(' · '), 'context')
    if (sections > 1) appendText(section, 'p', `Columnas ${start + 1}–${start + chunk.length} de ${columns.length}`, 'context')

    const output = document.createElement('table')
    section.append(output)
    const colgroup = document.createElement('colgroup')
    selected.forEach(() => colgroup.append(document.createElement('col')))
    output.append(colgroup)
    const header = output.createTHead().insertRow()
    for (const column of selected) {
      const th = document.createElement('th')
      th.scope = 'col'
      header.append(th)
      headings[column].forEach((label, i, all) => appendText(th, 'span', label, i < all.length - 1 ? 'group' : undefined))
    }

    const body = output.createTBody()
    for (const row of rows) {
      const tr = body.insertRow()
      for (const column of selected) {
        if (column === 0) {
          const th = document.createElement('th')
          th.scope = 'row'
          th.textContent = row[0] ?? ''
          tr.append(th)
        } else {
          tr.insertCell().textContent = row[column] ?? '—'
        }
      }
    }
  }

  preview.focus()
  let printScheduled = false
  const print = () => {
    if (printScheduled || preview.closed) return
    printScheduled = true
    preview.requestAnimationFrame(() => preview.requestAnimationFrame(() => preview.print()))
  }
  const logo = document.images[0]
  if (logo) {
    const timeout = preview.setTimeout(print, 3000)
    void logo.decode().catch(() => undefined).then(() => {
      preview.clearTimeout(timeout)
      if (!preview.closed) print()
    })
  } else print()
  return true
}
