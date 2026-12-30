import { useState } from 'react'
import { toast } from 'sonner'
import { button, card, primary, type Config, type Entry } from './model'

export function Report({
  config,
  entries,
  period,
  subject,
}: {
  config: Config
  entries: Entry[]
  period: number
  subject: number
}) {
  const [student, setStudent] = useState(-1)
  const grades = entries.filter((e) => e.activity)
  const attendance = entries.filter((e) => !e.activity)
  const title = [config.name, config.subjects[subject], config.periods[period]].join(' · ')
  const header = ['Estudiante', 'Promedio / ' + config.scale, 'Notas', 'Presente', 'Ausente', 'Tarde']
  const rows = config.students.flatMap((name, i) => {
    if (student !== -1 && i !== student) return []
    const notes = grades.map((e) => e.marks[i]).filter((v): v is number => typeof v === 'number')
    const mean = notes.length
      ? Number((notes.reduce((sum, v) => sum + v, 0) / notes.length).toFixed(2))
      : null
    const counts = ['P', 'A', 'T'].map((code) => attendance.filter((e) => e.marks[i] === code).length)
    return [{ summary: [name, mean, notes.length, ...counts], index: i }]
  })
  async function download() {
    try {
      const xlsx = await import('xlsx')
      const book = xlsx.utils.book_new()
      const summary = xlsx.utils.aoa_to_sheet([[title], header, ...rows.map((r) => r.summary)])
      summary['!cols'] = header.map((_, i) => ({ wch: i ? 18 : 36 }))
      xlsx.utils.book_append_sheet(book, summary, 'Resumen')
      for (const [label, items] of [
        ['Notas', grades],
        ['Asistencia', attendance],
      ] as const) {
        const sheet = xlsx.utils.aoa_to_sheet([
          [title],
          [
            'Estudiante',
            'Fecha',
            'Actividad',
            label === 'Notas' ? 'Nota' : 'P presente · A ausente · T tarde',
          ],
          ...rows.flatMap((r) =>
            items.map((e) => [r.summary[0], e.day, e.activity, e.marks[r.index] ?? null]),
          ),
        ])
        sheet['!cols'] = [36, 16, 32, 32].map((wch) => ({ wch }))
        xlsx.utils.book_append_sheet(book, sheet, label)
      }
      xlsx.writeFile(book, 'Reporte académico.xlsx')
    } catch {
      toast.error('No se pudo descargar el reporte. Vuelve a intentarlo.')
    }
  }
  return (
    <section className={card + ' space-y-4'}>
      <div className="flex flex-wrap gap-2 print:hidden">
        <select
          aria-label="Estudiante"
          className="min-w-0 max-w-full flex-auto rounded-lg border bg-white p-2"
          value={student}
          onChange={(e) => setStudent(+e.target.value)}
        >
          <option value={-1}>Todo el curso</option>
          {config.students.map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
        <button className={button} onClick={download}>
          Descargar Excel
        </button>
        <button className={primary} onClick={() => window.print()}>
          Imprimir / PDF
        </button>
      </div>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="text-slate-600">
        Cada nota tiene el mismo peso. Las pendientes (—) quedan fuera del promedio. La asistencia cuenta solo
        los registros guardados.
      </p>
      {!entries.length && (
        <p className="rounded-lg bg-blue-50 p-3">
          Todavía no hay registros para esta materia en el período elegido.
        </p>
      )}
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full text-center print:text-xs">
          <thead className="bg-slate-100">
            <tr>
              {header.map((h) => (
                <th className="p-3 first:text-left print:p-1" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr className="break-inside-avoid border-b" key={r.index}>
                {r.summary.map((v, j) => (
                  <td key={j} className="p-3 first:text-left print:p-1">
                    {j === 1 && typeof v === 'number' ? v.toFixed(2) : (v ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {student !== -1 && grades.length > 0 && (
        <div>
          <h3 className="mb-2 font-bold">Detalle de notas</h3>
          {grades.map((e) => (
            <div key={e.id} className="flex justify-between gap-3 border-t py-2">
              <span>
                {e.day} · {e.activity}
              </span>
              <strong>{e.marks[student] ?? '—'}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
