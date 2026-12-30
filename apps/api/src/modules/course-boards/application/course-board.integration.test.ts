import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor } from '../../../shared/infrastructure/services/actor'
import { DEFAULT_BOARD_CONFIG } from '../domain/course-board-config'

vi.mock('../../../shared/infrastructure/services/push.service', () => ({ sendPushToUser: vi.fn(async () => {}) }))
import { sendPushToUser } from '../../../shared/infrastructure/services/push.service'

const stored = vi.hoisted(() => new Map<string, Buffer>())
vi.mock('../../../shared/infrastructure/database/prisma', async () => {
  const { PrismaClient } = await import('@prisma/client')
  const url = process.env.COURSE_BOARDS_TEST_DATABASE_URL || 'postgresql://juntas:juntas-test-only@127.0.0.1:55439/juntas_test'
  const parsed = new URL(url)
  if (parsed.hostname !== '127.0.0.1' || parsed.port !== '55439' || parsed.pathname !== '/juntas_test') throw new Error('Use only the disposable local juntas_test database')
  return { prisma: new PrismaClient({ datasources: { db: { url } } }) }
})
vi.mock('../../../shared/infrastructure/services/storage.service', () => ({ storage: {
  save: vi.fn(async (key: string, buffer: Buffer) => { stored.set(key, buffer) }),
  remove: vi.fn(async (key: string) => { stored.delete(key) }),
  getStream: vi.fn(async (key: string) => stored.has(key) ? Readable.from(stored.get(key)!) : null),
} }))
import { prisma } from '../../../shared/infrastructure/database/prisma'
import * as boards from './course-board.service'

const suite = process.env.COURSE_BOARDS_TEST_DATABASE_URL ? describe : describe.skip
suite('course boards with PostgreSQL', () => {
  const db = prisma as PrismaClient
  let school: string, parallelId: string, periodId: string, secondPeriodId: string, boardId: string, assignmentId: string, otherAssignmentId: string, studentId: string, manualId: string
  let tutor: Actor, teacher: Actor, outsider: Actor, authority: Actor, secretary: Actor
  beforeEach(async () => {
    const institution = await db.institution.create({ data: { name: 'Escuela ficticia', code: `BOARD_${randomUUID()}`, settings: { branding: { primaryColor: 'blue' }, courseBoards: DEFAULT_BOARD_CONFIG } } })
    school = institution.id
    const role = await db.role.create({ data: { institutionId: school, name: 'teacher', label: 'Docente' } })
    const permission = await db.permission.upsert({ where: { resource_action_scope: { resource: 'reports', action: 'read', scope: 'own' } }, create: { resource: 'reports', action: 'read', scope: 'own' }, update: {} })
    await db.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } })
    const user = async (firstName: string, lastName: string) => db.user.create({ data: { institutionId: school, email: `${randomUUID()}@example.test`, passwordHash: 'unused-test', profile: { create: { firstName, lastName } }, userRoles: { create: { roleId: role.id } } } })
    const [t, d, o, a, s1, s2, q] = await Promise.all([user('Ana', 'Tutor'), user('Luis', 'Docente'), user('Otro', 'Docente'), user('Rector', 'Autoridad'), user('Zoé', 'Pérez'), user('Ana', 'Álvarez'), user('Sara', 'Secretaría')])
    const actor = (id: string): Actor => ({ userId: id, roles: ['teacher'], permissions: ['reports:read:own', 'formal_reports:write:own'] })
    tutor = actor(t.id); teacher = actor(d.id); outsider = actor(o.id); authority = { ...actor(a.id), roles: ['admin'] }
    secretary = actor(q.id)
    studentId = s1.id
    const year = await db.academicYear.create({ data: { institutionId: school, name: '2026-2027', startDate: new Date('2026-09-01'), endDate: new Date('2027-07-31'), isActive: true } })
    const scheme = await db.academicPeriodScheme.create({ data: { institutionId: school, name: 'Períodos configurados', code: 'custom', periodsCount: 2 } })
    const period = await db.academicPeriod.create({ data: { academicYearId: year.id, schemeId: scheme.id, name: 'Período configurado', periodNumber: 1, startDate: year.startDate, endDate: new Date('2026-12-31'), isActive: true } })
    periodId = period.id
    secondPeriodId = (await db.academicPeriod.create({ data: { academicYearId: year.id, schemeId: scheme.id, name: 'Otro período', periodNumber: 2, startDate: new Date('2027-01-01'), endDate: year.endDate } })).id
    const level = await db.level.create({ data: { institutionId: school, name: 'Octavo', code: '8', sortOrder: 8 } })
    const parallel = await db.parallel.create({ data: { institutionId: school, academicYearId: year.id, levelId: level.id, name: 'A', tutorId: t.id } })
    parallelId = parallel.id
    await db.institution.update({ where: { id: school }, data: { settings: { branding: { primaryColor: 'blue' }, courseBoards: { ...DEFAULT_BOARD_CONFIG, secretaries: { [parallelId]: secretary.userId } } } } })
    const math = await db.subject.create({ data: { institutionId: school, name: 'Matemática' } })
    const qualitative = await db.subject.create({ data: { institutionId: school, name: 'Valoración cualitativa', isQualitative: true } })
    const assignment = await db.courseAssignment.create({ data: { institutionId: school, teacherId: d.id, subjectId: math.id, parallelId, academicYearId: year.id, examWeight: 0 } })
    assignmentId = assignment.id
    otherAssignmentId = (await db.courseAssignment.create({ data: { institutionId: school, teacherId: t.id, subjectId: qualitative.id, parallelId, academicYearId: year.id, examWeight: 0 } })).id
    for (const s of [s1, s2]) await db.studentEnrollment.create({ data: { institutionId: school, studentId: s.id, parallelId, academicYearId: year.id } })
    const insumo = await db.insumo.create({ data: { institutionId: school, courseAssignmentId: assignmentId, academicPeriodId: periodId, name: 'Promedio manual', createdBy: d.id } })
    manualId = (await db.manualInsumoAverage.create({ data: { institutionId: school, studentId, insumoId: insumo.id, score: 6, recordedBy: d.id } })).id
    await db.manualInsumoAverage.create({ data: { institutionId: school, studentId: s2.id, insumoId: insumo.id, score: 0, recordedBy: d.id } })
    await db.pedagogicRecovery.create({ data: { institutionId: school, studentId, courseAssignmentId: assignmentId, academicPeriodId: periodId, score: 8, recordedBy: d.id } })
    const qualitativeInsumo = await db.insumo.create({ data: { institutionId: school, courseAssignmentId: otherAssignmentId, academicPeriodId: periodId, name: 'Valoración', createdBy: t.id } })
    await db.manualInsumoAverage.create({ data: { institutionId: school, studentId, insumoId: qualitativeInsumo.id, score: 8, recordedBy: t.id } })
    boardId = (await boards.createBoard(school, secretary, parallelId, periodId)).id
    const created = await db.courseBoard.findUniqueOrThrow({ where: { id: boardId } })
    await db.courseBoard.update({ where: { id: boardId }, data: { meeting: { ...(created.meeting as Record<string, unknown>), shift: 'Matutina', invitationDate: '2026-11-01', meetingDate: '2026-11-12', startTime: '09:00', scheduledEndTime: '10:30', actualEndTime: '10:35', location: 'Auditorio' } } })
  }, 30000)
  afterAll(async () => { await db.$disconnect() })
  async function confirm() {
    const detail = await boards.boardDetail(school, tutor, boardId)
    await boards.confirmBoardGrades(school, tutor, boardId, detail.gradesHash)
    return boards.boardDetail(school, secretary, boardId)
  }
  it('lets the tutor review all subjects with canonical grades and Spanish surname order', async () => {
    const detail = await boards.boardDetail(school, tutor, boardId)
    expect(detail.matrix.rows.map((r) => r.name)).toEqual(['Álvarez Ana', 'Pérez Zoé'])
    expect(detail.matrix.subjects).toHaveLength(2)
    expect(detail.matrix.rows[0].grades.find((g) => g.assignmentId === assignmentId)?.value).toBe(0)
    expect(detail.matrix.rows[1].grades.find((g) => g.assignmentId === assignmentId)?.value).toBe(8)
    expect(detail.matrix.rows[0].grades.find((g) => g.assignmentId === otherAssignmentId)?.value).toBeNull()
  })
  it('marks missing weighted components without confusing zero with an absent grade', async () => {
    await db.courseAssignment.update({ where: { id: assignmentId }, data: { examWeight: 30, projectWeight: 15 } })
    const detail = await boards.boardDetail(school, tutor, boardId)
    expect(detail.matrix.rows[0].grades.find((g) => g.assignmentId === assignmentId)).toMatchObject({ value: 0, display: '0.00', partial: true })
    expect(detail.matrix.rows[1].grades.find((g) => g.assignmentId === assignmentId)).toMatchObject({ value: 8, partial: true })
  })

  it('excludes subject teachers even with general report permissions and protects every document route', async () => {
    const broadTeacher = { ...teacher, permissions: ['reports:read:all', 'formal_reports:manage:all'] }
    for (const actor of [teacher, broadTeacher, outsider]) {
      expect(await boards.boardAccess(school, actor)).toEqual({ canAccess: false })
      expect((await boards.boardOptions(school, actor)).parallels).toEqual([])
      await expect(boards.boardDetail(school, actor, boardId)).rejects.toMatchObject({ statusCode: 404 })
      await expect(boards.emitConsolidated(school, actor, boardId)).rejects.toMatchObject({ statusCode: 404 })
      await expect(boards.emitMeetingDocument(school, actor, boardId, 'ATTENDANCE')).rejects.toMatchObject({ statusCode: 404 })
      await expect(boards.uploadBoardEvidence(school, actor, boardId, { filename: 'scan.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }, true)).rejects.toMatchObject({ statusCode: 404 })
      await expect(boards.emitBoardReport(school, actor, boardId, { typeKey: 'subject', courseAssignmentId: assignmentId, situation: 'Test' })).rejects.toMatchObject({ statusCode: 404 })
    }
    const file = await boards.emitConsolidated(school, tutor, boardId)
    await expect(boards.boardFile(school, teacher, file.id)).rejects.toMatchObject({ statusCode: 404 })
    await expect(boards.boardDetail(randomUUID(), authority, boardId)).rejects.toMatchObject({ statusCode: 404 })
  })
  it('returns only the actions for each responsibility', async () => {
    const tutorView = await boards.boardDetail(school, tutor, boardId)
    expect(tutorView).toMatchObject({ isTutor: true, isSecretary: false, canConfirmGrades: true, canEditMeeting: false, canPublishInvitation: false, canUpload: false, canDirect: false })
    expect(await boards.boardDetail(school, secretary, boardId)).toMatchObject({ isTutor: false, isSecretary: true, canConfirmGrades: false, canEditMeeting: true, canUpload: true, canDirect: true, canReport: false })
    expect(await boards.boardDetail(school, authority, boardId)).toMatchObject({ isAuthority: true, canConfirmGrades: false, canEditMeeting: false, canUpload: false, canDirect: false, canReopen: true })
    expect(await boards.boardAccess(school, tutor)).toEqual({ canAccess: true })
    expect(await boards.boardAccess(school, secretary)).toEqual({ canAccess: true })
    expect(await boards.boardAccess(school, authority)).toEqual({ canAccess: true })
  })
  it('reserves invitations and meeting data for the assigned secretary', async () => {
    const detail = await boards.boardDetail(school, tutor, boardId)
    for (const actor of [tutor, authority]) {
      await expect(boards.createBoard(school, actor, parallelId, secondPeriodId)).rejects.toMatchObject({ statusCode: 403 })
      await expect(boards.updateMeeting(school, actor, boardId, { revision: detail.revision, meeting: detail.meeting })).rejects.toMatchObject({ statusCode: 403 })
      await expect(boards.previewInvitation(school, actor, boardId)).rejects.toMatchObject({ statusCode: 403 })
    }
    const saved = await boards.updateMeeting(school, secretary, boardId, { revision: detail.revision, meeting: { ...detail.meeting, development: 'Se revisaron los resultados.' } })
    expect(saved).toMatchObject({ revision: detail.revision + 1, meeting: { development: 'Se revisaron los resultados.' } })
    await expect(boards.updateMeeting(school, secretary, boardId, { revision: detail.revision, meeting: detail.meeting })).rejects.toMatchObject({ statusCode: 409 })
  })
  it('requires the actual tutor to confirm the reviewed grades and archives the confirmation', async () => {
    const detail = await boards.boardDetail(school, tutor, boardId)
    for (const actor of [secretary, authority]) await expect(boards.confirmBoardGrades(school, actor, boardId, detail.gradesHash)).rejects.toMatchObject({ statusCode: 403 })
    await expect(boards.confirmBoardGrades(school, tutor, boardId, '0'.repeat(64))).rejects.toMatchObject({ statusCode: 409 })
    const reviewed = await confirm()
    expect(reviewed.notesConfirmed).toBe(true)
    expect((await boards.boardDetail(school, tutor, boardId)).canConfirmGrades).toBe(false)
    await boards.confirmBoardGrades(school, tutor, boardId, reviewed.gradesHash)
    const files = await db.courseBoardEvidence.findMany({ where: { boardId, kind: 'GRADES_CONFIRMATION' } })
    expect(files).toHaveLength(1)
    expect(files[0].snapshot).toMatchObject({ tutorId: tutor.userId, gradesHash: reviewed.gradesHash })
    expect(stored.get(files[0].storedName)?.subarray(0, 5).toString()).toBe('%PDF-')
  })
  it('applies the subject scale to reading in second grade while retaining the level scale for math', async () => {
    const parallel = await db.parallel.findUniqueOrThrow({ where: { id: parallelId } })
    await db.level.update({ where: { id: parallel.levelId }, data: { code: '2B', name: 'Segundo', subnivel: 'elemental' } })
    const assignment = await db.courseAssignment.findUniqueOrThrow({ where: { id: otherAssignmentId } })
    await db.subject.update({ where: { id: assignment.subjectId }, data: { name: 'Animación a la lectura' } })
    await db.manualInsumoAverage.updateMany({ where: { studentId, insumo: { courseAssignmentId: otherAssignmentId } }, data: { score: 7 } })
    const detail = await boards.boardDetail(school, tutor, boardId)
    const grades = detail.matrix.rows.find(r => r.id === studentId)!.grades
    expect(grades.find(g => g.assignmentId === otherAssignmentId)).toMatchObject({ value: 7, qualitativeCode: 'B-' })
    expect(grades.find(g => g.assignmentId === assignmentId)).toMatchObject({ value: 8, qualitativeCode: 'A' })
  })
  it('uses the current unified scale on closed grades without replacing the archived matrix or PDF', async () => {
    const parallel = await db.parallel.findUniqueOrThrow({ where: { id: parallelId } })
    await db.level.update({ where: { id: parallel.levelId }, data: { code: '2B', subnivel: 'elemental' } })
    const detail = await confirm()
    const file = await boards.closeBoard(school, secretary, boardId, 'Acuerdos originales', detail.revision, detail.matrixHash)
    const original = await boards.boardFile(school, authority, file.id)
    const bytes = stored.get(original.storedName)
    const before = await boards.boardDetail(school, tutor, boardId)
    await db.manualInsumoAverage.update({ where: { id: manualId }, data: { score: 9 } })
    const qualitativeReporting = {
      enabled: true, applyToAllSubjects: true, levelCodes: ['2B'], sublevels: ['elemental'],
      scale: [{ min: 8, max: 8.99, code: 'B+', label: 'Alcanzado' }, { min: 9, max: 9.99, code: 'A-', label: 'Alcanzado' }],
      notEvaluatedCode: 'NE', notEvaluatedLabel: 'No evaluado',
    }
    await db.institution.update({ where: { id: school }, data: { settings: { gradingConfig: { qualitativeReporting } } } })
    const view = await boards.boardDetail(school, tutor, boardId)
    expect(view).toMatchObject({ currentScale: true, notesConfirmed: true, gradesHash: before.gradesHash, revision: before.revision })
    const grades = view.matrix.rows.find(row => row.id === studentId)!.grades
    expect(grades).toHaveLength(2)
    for (const grade of grades) expect(grade).toMatchObject({ value: 8, qualitativeCode: 'B+', display: '8.00 · B+' })
    expect(view.matrix.qualitativeReporting?.subjectScale).toBeUndefined()
    const copy = await boards.boardFile(school, authority, file.id, true)
    expect(copy.buffer?.subarray(0, 5).toString()).toBe('%PDF-')
    expect((await boards.boardFile(school, authority, file.id)).snapshot).toEqual(original.snapshot)
    expect(stored.get(original.storedName)).toEqual(bytes)
    const closed = await db.courseBoard.findUniqueOrThrow({ where: { id: boardId } })
    expect(closed.snapshot).toEqual((original.snapshot as { matrix: unknown }).matrix)
  })
  it('records approval at closure only with complete text and a valid meeting date and time', async () => {
    const detail = await confirm()
    const approval = { date: detail.meeting.meetingDate, time: '10:35', text: 'Tras la lectura, se aprueba el acta.' }
    const close = (value: typeof approval) => boards.closeBoard(school, secretary, boardId, 'Acuerdos finales', detail.revision, detail.matrixHash, value)
    for (const invalid of [{ text: ' ' }, { time: '08:59' }, { date: '2026-02-31' }, { time: '26:00' }]) {
      await expect(close({ ...approval, ...invalid })).rejects.toMatchObject({ statusCode: 400 })
    }
    const file = await close(approval)
    const closed = await boards.boardDetail(school, secretary, boardId)
    expect(closed).toMatchObject({ status: 'CLOSED', notesConfirmed: true, matrix: { approval } })
    const archive = await boards.boardFile(school, authority, file.id)
    expect(archive.snapshot).toMatchObject({ matrix: { approval } })
  })

  it('allows authorized approval at the next meeting without reopening or editing the original', async () => {
    const detail = await confirm()
    const original = await boards.closeBoard(school, secretary, boardId, 'Acuerdos finales', detail.revision, detail.matrixHash)
    const closed = await boards.boardDetail(school, secretary, boardId)
    const approval = { date: '2026-12-15', time: '09:15', text: 'Se aprueba el acta anterior sin observaciones.' }
    const input = { revision: closed.revision, development: closed.meeting.development, conclusions: closed.conclusions, approval }
    await expect(boards.correctMinutes(school, secretary, boardId, input)).rejects.toMatchObject({ statusCode: 403 })
    await boards.authorizeCorrection(school, authority, boardId, 'Registrar aprobación posterior', closed.revision)
    const grant = await boards.boardDetail(school, secretary, boardId)
    const next = await boards.correctMinutes(school, secretary, boardId, { ...input, revision: grant.revision })
    expect(next.id).not.toBe(original.id)
    const saved = await boards.boardDetail(school, secretary, boardId)
    expect(saved).toMatchObject({ status: 'CLOSED', authorization: null, notesConfirmed: true, matrix: { approval } })
    expect(saved.evidence.find(file => file.id === next.id)?.label).toBe('Acta con aprobación · v2')
    expect(saved.history.some(event => event.action === 'course_board.record_approval')).toBe(true)
    expect(saved.matrix.rows).toEqual(closed.matrix.rows)
    expect((await boards.boardFile(school, authority, original.id)).snapshot).not.toHaveProperty('matrix.approval')
    expect((await boards.boardFile(school, authority, next.id)).snapshot).toHaveProperty('matrix.approval', approval)
  })

  it('lets secretariat close only after tutor confirmation and freezes the reviewed matrix', async () => {
    const unconfirmed = await boards.boardDetail(school, secretary, boardId)
    await expect(boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', unconfirmed.revision, unconfirmed.matrixHash)).rejects.toMatchObject({ statusCode: 409 })
    const detail = await confirm()
    for (const actor of [tutor, authority]) await expect(boards.closeBoard(school, actor, boardId, 'Acuerdos del curso', detail.revision, detail.matrixHash)).rejects.toMatchObject({ statusCode: 403 })
    const closed = await boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', detail.revision, detail.matrixHash)
    const file = await boards.boardFile(school, authority, closed.id)
    expect(file.kind).toBe('MINUTES')
    expect((await boards.boardDetail(school, authority, boardId))).toMatchObject({ status: 'CLOSED', notesConfirmed: true })
    await db.manualInsumoAverage.update({ where: { id: manualId }, data: { score: 9 } })
    expect((await boards.boardDetail(school, tutor, boardId)).matrix.rows).toEqual(detail.matrix.rows)
    const original = await boards.boardDetail(school, authority, boardId)
    const reason = 'Rectificar los acuerdos'
    await expect(boards.authorizeCorrection(school, secretary, boardId, reason, original.revision)).rejects.toMatchObject({ statusCode: 403 })
    await expect(boards.authorizeCorrection(school, authority, boardId, ' ', original.revision)).rejects.toMatchObject({ statusCode: 400 })
    await boards.authorizeCorrection(school, authority, boardId, reason, original.revision)
    const grant = await boards.boardDetail(school, secretary, boardId)
    const input = { revision: grant.revision, development: 'Texto corregido de la sesión', conclusions: 'Nuevos acuerdos' }
    await expect(boards.correctMinutes(school, tutor, boardId, input)).rejects.toMatchObject({ statusCode: 403 })
    await db.courseBoard.update({ where: { id: boardId }, data: { minutesAuthorization: { ...grant.authorization!, expiresAt: new Date(0).toISOString() } } })
    await expect(boards.correctMinutes(school, secretary, boardId, input)).rejects.toMatchObject({ statusCode: 403 })
    await boards.authorizeCorrection(school, authority, boardId, reason, grant.revision)
    input.revision = (await boards.boardDetail(school, secretary, boardId)).revision
    const correct = () => boards.correctMinutes(school, secretary, boardId, input)
    const results = await Promise.allSettled([correct(), correct()])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    await expect(correct()).rejects.toMatchObject({ statusCode: 403 })
    const current = await boards.boardDetail(school, authority, boardId)
    expect(current).toMatchObject({ status: 'CLOSED', closedAt: original.closedAt, notesConfirmed: true, authorization: null, conclusions: input.conclusions })
    expect(current.meeting.development).toBe(input.development)
    expect((await boards.boardDetail(school, tutor, boardId)).history).toEqual([])
    expect(current.matrix.rows).toEqual(detail.matrix.rows)
    expect(current.history.some(h => h.action === 'course_board.correct_minutes' && h.reason === reason)).toBe(true)
    expect(current.evidence.filter(e => e.version)).toMatchObject([{ version: 2, current: true }, { version: 1, current: false, id: closed.id }])
    await expect(boards.reopenBoard(school, secretary, boardId, reason, current.revision)).rejects.toMatchObject({ statusCode: 403 })
    await expect(boards.reopenBoard(school, authority, boardId, '', current.revision)).rejects.toMatchObject({ statusCode: 400 })
    await boards.reopenBoard(school, authority, boardId, reason, current.revision)
    expect((await boards.boardDetail(school, tutor, boardId))).toMatchObject({ status: 'OPEN', notesConfirmed: false, canConfirmGrades: true })
    expect(stored.has(file.storedName)).toBe(true)
  })
  it('invalidates confirmation when grades change and requires the tutor to review again', async () => {
    const reviewed = await confirm()
    await db.manualInsumoAverage.update({ where: { id: manualId }, data: { score: 9 } })
    const changed = await boards.boardDetail(school, secretary, boardId)
    expect(changed.notesConfirmed).toBe(false)
    await expect(boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', changed.revision, changed.matrixHash)).rejects.toMatchObject({ statusCode: 409 })
    await expect(boards.confirmBoardGrades(school, tutor, boardId, reviewed.gradesHash)).rejects.toMatchObject({ statusCode: 409 })
    const updated = await confirm()
    await expect(boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', updated.revision, updated.matrixHash)).resolves.toBeDefined()
  })
  it('detects concurrent documents and summary changes without silently approving a stale close', async () => {
    const reviewed = await confirm()
    await boards.emitConsolidated(school, authority, boardId)
    await expect(boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', reviewed.revision, reviewed.matrixHash)).rejects.toMatchObject({ statusCode: 409 })
    const current = await boards.boardDetail(school, secretary, boardId)
    await db.behaviorGrade.create({ data: { institutionId: school, studentId, academicPeriodId: periodId, code: 'B', notes: 'Observación pedagógica', recordedBy: tutor.userId } })
    await expect(boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', current.revision, current.matrixHash)).rejects.toMatchObject({ statusCode: 409 })
    expect((await boards.boardDetail(school, tutor, boardId)).notesConfirmed).toBe(true)
  })
  it('reserves evidence uploads for secretariat and retains copies after closure', async () => {
    const reviewed = await confirm()
    await boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', reviewed.revision, reviewed.matrixHash)
    const scan = { filename: '../copia-firmada.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nscan') }
    for (const actor of [tutor, authority]) await expect(boards.uploadBoardEvidence(school, actor, boardId, scan, true)).rejects.toMatchObject({ statusCode: 403 })
    const result = await boards.uploadBoardEvidence(school, secretary, boardId, scan, true)
    expect(await boards.boardFile(school, authority, result.id)).toMatchObject({ kind: 'UPLOAD', isSigned: true, fileName: 'copia-firmada.pdf' })
    await expect(boards.uploadBoardEvidence(school, secretary, boardId, { ...scan, buffer: Buffer.from('not a pdf') }, true)).rejects.toMatchObject({ statusCode: 400 })
  })
  it('keeps optional tutor reports without giving ordinary teachers access to the board', async () => {
    const result = await boards.emitBoardReport(school, tutor, boardId, { typeKey: 'general', situation: 'Hallazgo del período' })
    expect(await boards.boardFile(school, tutor, result.id)).toMatchObject({ kind: 'REPORT' })
    await expect(boards.emitBoardReport(school, secretary, boardId, { typeKey: 'general', situation: 'Test' })).rejects.toMatchObject({ statusCode: 403 })
    await expect(boards.emitBoardReport(school, tutor, boardId, { typeKey: 'subject', courseAssignmentId: assignmentId, situation: 'Test' })).rejects.toMatchObject({ statusCode: 403 })
  })
  it('returns the saved report instead of creating another of the same type and scope', async () => {
    const input = { typeKey: 'general', situation: 'Hallazgo guardado', actions: 'Seguimiento', recommendations: 'Continuar' }
    const first = await boards.emitBoardReport(school, tutor, boardId, input)
    const before = await db.courseBoardEvidence.findUniqueOrThrow({ where: { id: first.id } })
    const revision = (await boards.boardDetail(school, tutor, boardId)).revision
    expect(await boards.emitBoardReport(school, tutor, boardId, { ...input, situation: 'No debe reemplazar el texto guardado' })).toEqual(first)
    expect(await db.courseBoardEvidence.count({ where: { boardId, kind: 'REPORT' } })).toBe(1)
    expect((await db.courseBoardEvidence.findUniqueOrThrow({ where: { id: first.id } })).snapshot).toEqual(before.snapshot)
    expect((await boards.boardDetail(school, tutor, boardId)).revision).toBe(revision)
    const secondType = await boards.emitBoardReport(school, tutor, boardId, { ...input, typeKey: 'reinforcement' })
    expect(secondType.id).not.toBe(first.id)
  })
  it('reformats legacy reports from their saved text without mutating the original file or creating another report', async () => {
    const first = await boards.emitBoardReport(school, tutor, boardId, { typeKey: 'general', situation: 'Texto original del informe' })
    const file = await db.courseBoardEvidence.findUniqueOrThrow({ where: { id: first.id } })
    const snapshot = { ...file.snapshot as Record<string, unknown> }
    delete snapshot.pdfFormatVersion
    await db.courseBoardEvidence.update({ where: { id: first.id }, data: { snapshot: JSON.parse(JSON.stringify(snapshot)) } })
    const originalBytes = stored.get(file.storedName)!
    const view = await boards.boardFile(school, tutor, first.id)
    expect(view.buffer?.subarray(0, 5).toString()).toBe('%PDF-')
    expect(stored.get(file.storedName)).toEqual(originalBytes)
    const reloaded = await db.courseBoardEvidence.findUniqueOrThrow({ where: { id: first.id } })
    expect(reloaded.snapshot).toEqual(snapshot)
    expect(await db.courseBoardEvidence.count({ where: { boardId, kind: 'REPORT' } })).toBe(1)
    const reviewed = await confirm()
    await boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', reviewed.revision, reviewed.matrixHash)
    expect((await boards.boardDetail(school, tutor, boardId)).evidence.find((e) => e.id === first.id)?.document).toMatchObject({ situation: 'Texto original del informe' })
    expect((await boards.boardFile(school, tutor, first.id)).buffer?.subarray(0, 5).toString()).toBe('%PDF-')
  })
  it('prevents duplicate reports from simultaneous submissions', async () => {
    const results = await Promise.allSettled([1, 2].map(() => boards.emitBoardReport(school, tutor, boardId, { typeKey: 'general', situation: 'Informe enviado una vez' })))
    expect(results.some((result) => result.status === 'fulfilled')).toBe(true)
    expect(await db.courseBoardEvidence.count({ where: { boardId, kind: 'REPORT' } })).toBe(1)
    for (const result of results) if (result.status === 'rejected') expect(result.reason).toMatchObject({ statusCode: 409 })
  })
  it('reuses identical downloads and only lists the last emitted attendance and call', async () => {
    const download = (kind: 'ATTENDANCE' | 'CALL') => boards.emitMeetingDocument(school, secretary, boardId, kind)
    const first = await download('ATTENDANCE')
    const call = await download('CALL')
    const initial = await boards.boardDetail(school, secretary, boardId)
    expect(await download('ATTENDANCE')).toEqual(first)
    expect(await download('CALL')).toEqual(call)
    const edited = await boards.updateMeeting(school, secretary, boardId, {
      revision: initial.revision, meeting: { ...initial.meeting, development: 'Se revisaron los informes' },
    })
    expect(await download('ATTENDANCE')).toEqual(first)
    expect(await download('CALL')).toEqual(call)
    await boards.updateMeeting(school, secretary, boardId, {
      revision: edited.revision, meeting: { ...edited.meeting, startTime: '09:30' },
    })
    const last = await download('ATTENDANCE')
    const finalCall = await download('CALL')
    expect(last.id).not.toBe(first.id)
    expect(finalCall.id).not.toBe(call.id)
    const detail = await confirm()
    await boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', detail.revision, detail.matrixHash)
    const closed = await boards.boardDetail(school, secretary, boardId)
    expect(closed.evidence.filter(f => f.kind === 'ATTENDANCE')).toMatchObject([last])
    expect(closed.evidence.filter(f => f.kind === 'CALL')).toMatchObject([finalCall])
    expect(await download('ATTENDANCE')).toEqual(last)
    expect(await download('CALL')).toEqual(finalCall)
    expect(await db.courseBoardEvidence.count({ where: { boardId, kind: { in: ['CALL','ATTENDANCE'] } } })).toBe(4)
  })

  it('closes with final attendance after rescheduling even without another download', async () => {
    const old = await boards.emitMeetingDocument(school, secretary, boardId, 'ATTENDANCE')
    const before = await boards.boardDetail(school, secretary, boardId)
    await boards.updateMeeting(school, secretary, boardId, {
      revision: before.revision, meeting: { ...before.meeting, meetingDate: '2026-11-16' },
    })
    const detail = await confirm()
    await boards.closeBoard(school, secretary, boardId, 'Acuerdos del curso', detail.revision, detail.matrixHash)
    const closed = await boards.boardDetail(school, secretary, boardId)
    const attendance = closed.evidence.filter(f => f.kind === 'ATTENDANCE')
    expect(attendance).toHaveLength(1)
    expect(attendance[0].id).not.toBe(old.id)
    const final = await boards.boardFile(school, secretary, attendance[0].id)
    expect(final.snapshot).toMatchObject({ meeting: { meetingDate: '2026-11-16' } })
    expect(stored.has(final.storedName)).toBe(true)
  })

  it('links an existing downloaded call to the notice and reuses it after publication', async () => {
    const initial = await boards.boardDetail(school, secretary, boardId)
    const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
    await boards.updateMeeting(school, secretary, boardId, {
      revision: initial.revision, meeting: { ...initial.meeting, meetingDate: date, invitationDate: date },
    })
    const call = await boards.emitMeetingDocument(school, secretary, boardId, 'CALL')
    const preview = await boards.previewInvitation(school, secretary, boardId)
    const result = await boards.publishInvitation(school, secretary, boardId, preview.revision)
    expect(await boards.emitMeetingDocument(school, secretary, boardId, 'CALL')).toEqual(call)
    const files = await db.courseBoardEvidence.findMany({ where: { boardId, kind: 'CALL' } })
    expect(files).toMatchObject([{ id: call.id, snapshot: { announcementId: result.id } }])
    const notice = await db.announcement.findUniqueOrThrow({ where: { id: result.id } })
    expect(stored.get(files[0].storedName)).toEqual(stored.get('announcements/' + notice.attachmentStoredName))
  })

  it('publishes a single targeted notice with an independent archived PDF', async () => {
    const detail = await boards.boardDetail(school, secretary, boardId)
    const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
    await boards.updateMeeting(school, secretary, boardId, { revision: detail.revision, meeting: { ...detail.meeting, meetingDate: date } })
    const preview = await boards.previewInvitation(school, secretary, boardId)
    expect(preview.recipients.map((u) => u.id).sort()).toEqual([tutor.userId, teacher.userId, secretary.userId].sort())
    const result = await boards.publishInvitation(school, secretary, boardId, preview.revision)
    const notice = await db.announcement.findUniqueOrThrow({ where: { id: result.id } })
    const evidence = await db.courseBoardEvidence.findFirstOrThrow({ where: { boardId, kind: 'CALL' } })
    expect(notice.audience).toBe('selected_users')
    expect(stored.get(evidence.storedName)).toEqual(stored.get(`announcements/${notice.attachmentStoredName}`))
    const current = await boards.boardDetail(school, secretary, boardId)
    expect(await boards.publishInvitation(school, secretary, boardId, current.revision)).toEqual(result)
    expect(await db.announcement.count({ where: { courseBoardId: boardId } })).toBe(1)
    expect(sendPushToUser).toHaveBeenCalledWith(teacher.userId, expect.objectContaining({ url: `/announcements?notice=${result.id}` }))
  })
  it('reschedules on the same notice, preserving documents and requesting new confirmations only on publication', async () => {
    const initial = await boards.boardDetail(school, secretary, boardId)
    const date = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
    const first = await boards.updateMeeting(school, secretary, boardId, {
      revision: initial.revision, meeting: { ...initial.meeting, meetingDate: date, invitationDate: date },
    })
    const notice = await boards.publishInvitation(school, secretary, boardId, first.revision)
    const current = await boards.boardDetail(school, secretary, boardId)
    expect(current.invitation).toMatchObject({ rescheduling: false, rescheduled: false, needsUpdate: false })
    await db.announcementRsvp.create({ data: { userId: teacher.userId, announcementId: notice.id, response: 'accepted' } })
    const filter = { where: { announcementId: notice.id } }
    const saved = await boards.updateMeeting(school, secretary, boardId, {
      revision: current.revision, meeting: { ...current.meeting, startTime: '09:30' },
    })
    expect(saved.invitation).toMatchObject({ rescheduling: true, needsUpdate: true })
    const preview = await boards.previewInvitation(school, secretary, boardId)
    expect(preview.body).toContain('09:00')
    expect(preview.body).toContain('09:30')
    expect(await db.announcementRsvp.count(filter)).toBe(1)
    await expect(boards.publishInvitation(school, secretary, boardId, current.revision)).rejects.toMatchObject({ statusCode: 409 })
    expect(await boards.publishInvitation(school, secretary, boardId, saved.revision)).toEqual(notice)
    expect(await db.announcementRsvp.count(filter)).toBe(0)
    const updated = await boards.boardDetail(school, secretary, boardId)
    expect(updated.invitation).toMatchObject({ rescheduling: false, rescheduled: true, needsUpdate: false })
    expect(updated.evidence.filter(f => f.kind === 'CALL')).toHaveLength(1)
    expect(await db.courseBoardEvidence.count({ where: { boardId, kind: 'CALL' } })).toBe(2)
    expect(updated.evidence.find(f => f.kind === 'CALL')?.label).toContain('reprogramada')
    expect(sendPushToUser).toHaveBeenCalledWith(teacher.userId, expect.objectContaining({ title: 'Convocatoria reprogramada' }))
    const correction = await boards.updateMeeting(school, secretary, boardId, {
      revision: updated.revision, meeting: { ...updated.meeting, agenda: 'Revisión de notas' },
    })
    expect(correction.invitation).toMatchObject({ rescheduling: false, rescheduled: true, needsUpdate: true })
  })
  it('does not leak disciplinary descriptions into the board', async () => {
    await db.disciplinaryIncident.create({ data: { institutionId: school, studentId, reportedBy: teacher.userId, incidentDate: new Date('2026-10-12'), category: 'Convivencia', description: 'Descripción reservada' } })
    const detail = await boards.boardDetail(school, authority, boardId)
    expect(detail.matrix.rows.find((r) => r.id === studentId)?.incidents).toBe(1)
    expect(JSON.stringify(detail)).not.toContain('Descripción reservada')
  })
  it('rolls back a confirmation and stored PDF when metadata cannot be saved', async () => {
    const count = stored.size
    await expect(boards.emitConsolidated(school, { ...authority, userId: randomUUID() }, boardId)).rejects.toBeDefined()
    expect(stored.size).toBe(count)
    expect((await db.courseBoard.findUniqueOrThrow({ where: { id: boardId } })).revision).toBe(0)
  })
})
