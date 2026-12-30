// Compartido por el popup y el panel del portal.
function addList(container, title, className, rows, describe) {
  if (!rows.length) return
  const heading = document.createElement('strong')
  heading.className = className
  heading.textContent = `${rows.length} ${title}`
  const list = document.createElement('ul')
  for (const row of rows) {
    const item = document.createElement('li')
    item.textContent = describe(row)
    list.append(item)
  }
  container.append(heading, list)
}

function showGrades(container, result, total) {
  const correct = document.createElement('p')
  correct.className = 'ok'
  correct.textContent = `${result.unchanged.length} de ${total} notas coinciden con Auleka`
  container.append(correct)
  const student = (row) => row.code ? `${row.name}, ${row.code}` : row.dni ? `${row.name} (${row.dni})` : row.name
  addList(container, result.applied ? 'no quedaron guardadas' : 'por cargar', result.applied ? 'bad' : 'warn', result.matches,
    (row) => `${student(row)}: portal ${row.current || 'vacío'}, Auleka ${row.grade}${row.reason ? ` · ${row.reason}` : ''}`)
  addList(container, 'con campo bloqueado', 'bad', result.blocked, (row) => `${student(row)}: portal ${row.current || 'vacío'}, Auleka ${row.grade}`)
  addList(container, 'no encontrados en el portal', 'bad', result.missing, (row) => `${student(row)}: Auleka ${row.grade}`)
  addList(container, 'indicadores que no están en el portal; se registran a mano si corresponde', 'warn', result.absent ?? [], (row) => row.text)
  addList(container, 'del portal que no vienen de Auleka', 'warn', result.extra, (row) => `${row.name}: ${row.current || 'vacío'}`)
}

const pendingCount = (result) => result.matches.length + result.blocked.length + result.missing.length

/** Un renglón desplegable por materia, con su resultado. */
function showSubject(container, subject) {
  const pending = subject.ok ? pendingCount(subject) : 0
  const details = document.createElement('details')
  const title = document.createElement('summary')
  title.className = !subject.ok ? 'bad' : pending ? 'warn' : 'ok'
  title.textContent = `${subject.subject} ${subject.level} ${subject.parallel}: ${subject.ok ? `${subject.unchanged.length} de ${subject.total} coinciden` : subject.skipped ? 'omitida' : 'con error'}`
  details.append(title)
  if (subject.ok) showGrades(details, subject, subject.total)
  else {
    const reason = document.createElement('p')
    reason.textContent = subject.error
    details.append(reason)
  }
  container.append(details)
}
