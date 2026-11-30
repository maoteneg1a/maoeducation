import { AMBITS, type AmbitId } from './preparatoria-policy'

const workbookAmbits = [
  { id: 'personal', name: 'Ámbito 1 · Personal Social y Cultural' },
  { id: 'discovery', name: 'Ámbito 2 · Descubrimiento del Medio Natural' },
  { id: 'expression', name: 'Ámbito 3 · Expresión y Comunicación' },
  { id: 'project', name: 'Ámbito 4 · Proyecto' },
] as const

type WorkbookAmbit = typeof workbookAmbits[number]['id']
type GradingGroup = { id: string; name: string; subject: string }

const integratedSubject = 'Currículo Integrado'
const artSubject = 'Educación Cultural y Artística (ECA)'
const physicalSubject = 'Educación Física'
const projectSubject = 'Proyecto institucional'

const gradingGroups: GradingGroup[] = [
  { id: 'personal', name: 'Personal, Social y Cultural', subject: integratedSubject },
  { id: 'discovery', name: 'Descubrimiento del Medio Natural', subject: integratedSubject },
  { id: 'expression', name: 'Expresión y Comunicación', subject: integratedSubject },
  { id: 'eca-personal', name: 'Identidad y Expresión Personal', subject: artSubject },
  { id: 'eca-collective', name: 'Relación y Creación Colectiva', subject: artSubject },
  { id: 'eca-culture', name: 'Arte, Cultura y Entorno', subject: artSubject },
  { id: 'ef-games', name: 'Prácticas lúdicas', subject: physicalSubject },
  { id: 'ef-gymnastics', name: 'Prácticas gimnásticas', subject: physicalSubject },
  { id: 'ef-expression', name: 'Prácticas corporales expresivo-comunicativas', subject: physicalSubject },
  { id: 'project', name: projectSubject, subject: projectSubject },
]

// Competencias de las matrices ECA y EF del currículo piloto de Preparatoria.
const blockByCompetency = new Map([
  ['CE.ECA.1.1', 'eca-personal'],
  ['CE.ECA.1.2', 'eca-culture'],
  ['CE.ECA.1.3', 'eca-personal'],
  ['CE.ECA.1.4', 'eca-collective'],
  ['CE.EF.1.1', 'ef-games'],
  ['CE.EF.1.2', 'ef-games'],
  ['CE.EF.1.3', 'ef-gymnastics'],
  ['CE.EF.1.4', 'ef-gymnastics'],
  ['CE.EF.1.5', 'ef-expression'],
  ['CE.EF.1.6', 'ef-expression'],
])

const byCurricularAmbit: Record<AmbitId, WorkbookAmbit> = {
  identity: 'personal',
  coexistence: 'personal',
  environment: 'discovery',
  math: 'discovery',
  language: 'expression',
  artistic: 'expression',
  body: 'expression',
  project: 'project',
}

// Encabezados combinados C13:M13 y códigos de la fila 14 en la lista de cotejo de la institución.
const workbookAssignments = new Map<string, WorkbookAmbit>([
  ['I.CI.1.13.1', 'personal'],
  ['I.CI.1.13.2', 'personal'],
  ['I.CI.1.13.4', 'personal'],
  ['I.CI.1.12.1', 'discovery'],
  ['I.CI.1.7.2', 'discovery'],
  ['I.CI.0.9.26', 'discovery'],
  ['I.CI.1.10.1', 'expression'],
])

export function preparatoryAmbitLayout(institutionCode: string, yearName: string) {
  const useWorkbook = institutionCode === 'UEEU' && yearName === '2026-2027'
  return {
    ambits: useWorkbook ? workbookAmbits : AMBITS,
    gradingGroups,
    gradingGroupFor(item: { code: string; ambit: AmbitId; competencyCode: string }) {
      if (item.code === 'PROYECTO') return 'project'
      return blockByCompetency.get(item.competencyCode)
        ?? (useWorkbook ? workbookAssignments.get(item.code) : undefined)
        ?? byCurricularAmbit[item.ambit]
    },
    curricularAmbitFor: (ambit: AmbitId) => useWorkbook ? byCurricularAmbit[ambit] : ambit,
    ambitFor(item: { code: string; ambit: AmbitId }) {
      return useWorkbook ? workbookAssignments.get(item.code) ?? byCurricularAmbit[item.ambit] : item.ambit
    },
  }
}
