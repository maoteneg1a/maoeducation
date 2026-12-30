export type Config = {
  name: string
  subjects: string[]
  periods: string[]
  students: string[]
  scale: number
}
export type Entry = {
  id: string
  day: string
  activity: string
  period: number
  subject: number
  marks: (number | string | null)[]
}
export type Course = { id: string; config: Config; revision: number; entries: Entry[] }
export const field =
  'mt-1 block w-full min-w-0 rounded-lg border bg-white p-2.5 text-base font-normal disabled:bg-slate-100'
export const button =
  'rounded-lg border bg-white px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50'
export const primary =
  'rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50'
export const card =
  'rounded-2xl border bg-white p-4 shadow-sm sm:p-6 print:border-0 print:p-0 print:shadow-none'
