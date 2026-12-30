import { isDeepStrictEqual } from 'node:util'
import { validateApproval, type MinutesApproval } from '../domain/minutes-approval'
import { buffer as readBuffer } from 'node:stream/consumers'
import { finalDocuments, matchesDocument, meetingArchive } from '../domain/meeting-documents'
import { orderedConsolidated } from './consolidated-order'
import { invitationState, scheduleText } from '../domain/invitation-history'
import { z } from 'zod'
import { assertMeetingReady, readMeeting, meetingDetailsSchema } from '../domain/meeting-details'
import { convocationHash, resolveConvocationRecipients } from '../domain/convocation-recipients'
import { buildMeetingPdf, MEETING_TITLES } from './meeting-pdf'
import crypto from 'node:crypto'
import { sendPushToUser } from '../../../shared/infrastructure/services/push.service'
import path from 'node:path'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../shared/infrastructure/database/prisma'
import { storage } from '../../../shared/infrastructure/services/storage.service'
import { hasPermission, isAuthority, type Actor } from '../../../shared/infrastructure/services/actor'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../../shared/domain/errors/app.errors'
import { extractReportsFlow } from '../../../shared/domain/reports-flow'
import { boardConfig, boardConfigSchema, reportInputSchema, type BoardConfig } from '../domain/course-board-config'
import type { BoardSnapshot, BoardReportDocument } from '../domain/course-board.types'
import { buildBoardSnapshot, closedBoardView } from './course-board-snapshot'
import { buildBoardPdf, renderArchivedMinutes } from './course-board-pdf'

const person = { id: true, profile: { select: { firstName: true, lastName: true } } } as const
const name = (p: { firstName: string; lastName: string } | null) => p ? `${p.lastName} ${p.firstName}`.trim() : 'Sin nombre'
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value))
function broad(actor: Actor) { return isAuthority(actor) || actor.roles.includes('inspector') }
function accessWhere(actor: Actor, secretaryParallelIds: string[] = []): Prisma.ParallelWhereInput {
  return broad(actor) ? {} : { OR: [
    ...(secretaryParallelIds.length ? [{ id: { in: secretaryParallelIds } }] : []),
    { tutorId: actor.userId },
  ] }
}
function chairWhere(institutionId: string): Prisma.UserWhereInput {
  return { institutionId, isActive: true, userRoles: { some: { role: { OR: [
    { name: { in: ['admin', 'rector'] } },
    { rolePermissions: { some: { permission: { resource: { in: ['reports', '*'] }, action: { in: ['read', 'manage', '*'] } } } } },
  ] } } } }
}
async function context(institutionId: string, actor: Actor, parallelId: string, periodId: string, secretaryId?: string) {
  const parallel = await prisma.parallel.findFirst({
    where: { id: parallelId, institutionId, ...accessWhere(actor, secretaryId === actor.userId ? [parallelId] : []) },
    include: { level: { select: { code: true, subnivel: true } }, tutor: { select: person }, academicYear: true, courseAssignments: { where: { institutionId, isActive: true }, select: { id: true, teacherId: true, teacher: { select: person }, subject: { select: { name: true } } } } },
  })
  if (!parallel) throw new NotFoundError('Curso no encontrado o sin acceso')
  const period = await prisma.academicPeriod.findFirst({ where: { id: periodId, academicYearId: parallel.academicYearId } })
  if (!period) throw new BadRequestError('El período no pertenece al año lectivo del curso')
  return { parallel, period }
}
async function accessibleBoard(institutionId: string, actor: Actor, id: string) {
  const board = await prisma.courseBoard.findFirst({ where: { id, institutionId }, include: { institution: { select: { settings: true } }, chair: { select: person }, invitation: { select: { id: true, publishedAt: true } } } })
  if (!board) throw new NotFoundError('Junta no encontrada')
  const config = boardConfig(board.institution.settings)
  const ctx = await context(institutionId, actor, board.parallelId, board.academicPeriodId, config.secretaries[board.parallelId])
  const meeting = readMeeting(board.meeting)
  if (board.status === 'OPEN' && !meeting.background) meeting.background = boardConfig(board.institution.settings).convocationBackground
  return { board: { ...board, meeting }, ...ctx }
}
function requireSecretary(actor: Actor, board: { parallelId: string; institution: { settings: unknown } }) {
  if (boardConfig(board.institution.settings).secretaries[board.parallelId] !== actor.userId) throw new ForbiddenError('Solo la secretaría asignada prepara y cierra el acta')
}
export async function boardAccess(institutionId: string, actor: Actor) {
  if (broad(actor)) return { canAccess: true }
  const institution = await prisma.institution.findUniqueOrThrow({ where: { id: institutionId }, select: { settings: true } })
  const secretaryIds = Object.entries(boardConfig(institution.settings).secretaries).filter(([, userId]) => userId === actor.userId).map(([id]) => id)
  const course = await prisma.parallel.findFirst({ where: { institutionId, ...accessWhere(actor, secretaryIds) }, select: { id: true } })
  return { canAccess: !!course }
}
export function gradesHash(matrix: BoardSnapshot): string {
  return crypto.createHash('sha256').update(JSON.stringify({ subjects: matrix.subjects.map(({ id, name }) => ({ id, name })), rows: matrix.rows.map(({ id, name, grades }) => ({ id, name, grades: grades.map(({ assignmentId, value, display, partial }) => ({ assignmentId, value, display, partial })) })) })).digest('hex')
}
function confirmedGrades(evidence: Array<{ kind: string; snapshot: unknown; uploadedBy: string }>, matrix: BoardSnapshot, tutorId: string | null) {
  const file = evidence.find((e) => e.kind === 'GRADES_CONFIRMATION' && e.uploadedBy === tutorId)
  return !!file && (file.snapshot as { gradesHash?: string } | null)?.gradesHash === gradesHash(matrix)
}
export async function confirmBoardGrades(institutionId: string, actor: Actor, id: string, expectedHash: string) {
  const { board, parallel } = await accessibleBoard(institutionId, actor, id)
  if (parallel.tutorId !== actor.userId) throw new ForbiddenError('Solo el tutor del curso puede confirmar las notas')
  if (board.status !== 'OPEN') throw new ConflictError('La junta está cerrada')
  const matrix = await snapshot(institutionId, board.parallelId, board.academicPeriodId)
  if (gradesHash(matrix) !== expectedHash) throw new ConflictError('Las notas cambiaron. Actualiza y revisa antes de confirmar')
  const evidence = await prisma.courseBoardEvidence.findMany({ where: { boardId: id, kind: 'GRADES_CONFIRMATION' }, orderBy: { createdAt: 'desc' } })
  if (confirmedGrades(evidence, matrix, parallel.tutorId)) return { ok: true }
  matrix.meeting = readMeeting(board.meeting)
  await saveEvidence(institutionId, actor, board, { kind: 'GRADES_CONFIRMATION', label: 'Consolidado confirmado por el tutor', buffer: await buildBoardPdf(matrix), mimeType: 'application/pdf', fileName: 'consolidado-confirmado.pdf', snapshot: { gradesHash: expectedHash, tutorId: actor.userId, matrix } })
  return { ok: true }
}
export function matrixHash(matrix: BoardSnapshot): string {
  const { generatedAt: _generatedAt, ...content } = matrix
  return crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex')
}
async function snapshot(institutionId: string, parallelId: string, periodId: string) {
  return prisma.$transaction((db) => buildBoardSnapshot(db, institutionId, parallelId, periodId), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 })
}

export async function boardOptions(institutionId: string, actor: Actor, yearId?: string) {
  const [years, institution] = await Promise.all([
    prisma.academicYear.findMany({ where: { institutionId }, select: { id: true, name: true, isActive: true }, orderBy: { startDate: 'desc' } }),
    prisma.institution.findUniqueOrThrow({ where: { id: institutionId }, select: { settings: true } }),
  ])
  const effectiveYearId = yearId || years.find((y) => y.isActive)?.id || years[0]?.id
  const config = boardConfig(institution.settings)
  const secretaryParallelIds = Object.entries(config.secretaries).filter(([, userId]) => userId === actor.userId).map(([parallelId]) => parallelId)
  const [parallels, periods, chairs, secretaryCandidates] = await Promise.all([
    effectiveYearId ? prisma.parallel.findMany({
      where: { institutionId, academicYearId: effectiveYearId, ...accessWhere(actor, secretaryParallelIds) },
      select: { id: true, name: true, tutorId: true, level: { select: { name: true } },
        courseBoards: { select: { id: true, academicPeriodId: true, status: true, chairId: true, closedAt: true } },
      }, orderBy: [{ level: { sortOrder: 'asc' } }, { name: 'asc' }],
    }) : [],
    effectiveYearId ? prisma.academicPeriod.findMany({ where: { academicYearId: effectiveYearId, academicYear: { institutionId } }, select: { id: true, name: true, isActive: true }, orderBy: { periodNumber: 'asc' } }) : [],
    isAuthority(actor) ? prisma.user.findMany({
      where: chairWhere(institutionId),
      select: person, orderBy: [{ profile: { lastName: 'asc' } }, { profile: { firstName: 'asc' } }],
    }) : [],
    isAuthority(actor) ? prisma.user.findMany({
      where: { institutionId, isActive: true, userRoles: { some: { role: { name: 'teacher' } } } },
      select: person, orderBy: [{ profile: { lastName: 'asc' } }, { profile: { firstName: 'asc' } }],
    }) : [],
  ])
  return { years, yearId: effectiveYearId, periods,
    parallels: parallels.map((p) => ({ id: p.id, name: `${p.level.name} ${p.name}`, participant: broad(actor) || p.tutorId === actor.userId || config.secretaries[p.id] === actor.userId, secretaryId: config.secretaries[p.id] ?? null, boards: p.courseBoards })),
    chairs: chairs.map((u) => ({ id: u.id, name: name(u.profile) })), secretaryCandidates: secretaryCandidates.map((u) => ({ id: u.id, name: name(u.profile) })), config, canConfigure: isAuthority(actor),
  }
}

export async function createBoard(institutionId: string, actor: Actor, parallelId: string, periodId: string) {
  const institution = await prisma.institution.findUniqueOrThrow({ where: { id: institutionId }, select: { settings: true } })
  const config = boardConfig(institution.settings)
  const secretaryId = config.secretaries[parallelId]
  if (!secretaryId) throw new BadRequestError('La autoridad debe asignar secretaría a este paralelo antes de crear la convocatoria')
  if (secretaryId !== actor.userId) throw new ForbiddenError('Solo la secretaría asignada puede crear la convocatoria')
  const { parallel, period } = await context(institutionId, actor, parallelId, periodId, secretaryId)
  const people = new Map<string, { userId: string; name: string; role: string; attendance: 'pending' }>()
  if (parallel.tutor) people.set(parallel.tutor.id, { userId: parallel.tutor.id, name: name(parallel.tutor.profile), role: 'Tutor/a', attendance: 'pending' })
  for (const a of parallel.courseAssignments) {
    const previous = people.get(a.teacherId)
    people.set(a.teacherId, { userId: a.teacherId, name: name(a.teacher.profile), role: `${previous ? `${previous.role}; ` : ''}Docente de ${a.subject.name}`.slice(0, 200), attendance: 'pending' })
  }
  const secretary = secretaryId ? await prisma.user.findFirst({ where: { id: secretaryId, institutionId, isActive: true }, select: person }) : null
  if (secretary) {
    const previous = people.get(secretary.id)
    people.set(secretary.id, { userId: secretary.id, name: name(secretary.profile), role: `${previous ? `${previous.role}; ` : ''}Secretaría`.slice(0, 200), attendance: 'pending' })
  }
  const meeting = readMeeting({ background: config.convocationBackground, number: String(period.periodNumber).padStart(2, '0'), responsible: secretary ? name(secretary.profile) : parallel.tutor ? name(parallel.tutor.profile) : '', agenda: '1. Saludo e instalación de la sesión.\n2. Constatación del quórum.\n3. Lectura y aprobación del acta anterior.', participants: [...people.values()] })
  const board = await prisma.courseBoard.upsert({
    where: { parallelId_academicPeriodId: { parallelId, academicPeriodId: periodId } },
    create: { institutionId, parallelId, academicPeriodId: periodId, createdBy: actor.userId, chairId: parallel.tutorId, meeting: json(meeting) }, update: {},
    select: { id: true },
  })
  return board
}

const grantSchema = z.object({
  authorizedBy: z.string(),
  authorizedName: z.string(),
  secretaryId: z.string(),
  expiresAt: z.string().datetime(),
  reason: z.string(),
})
type Grant = z.infer<typeof grantSchema>
type Correction = { approvalOnly: boolean; grant: Grant; development: string; conclusions: string; previousId: string }

function activeGrant(raw: unknown, secretaryId: string | null) {
  const grant = grantSchema.safeParse(raw)
  return grant.success &&
    grant.data.secretaryId === secretaryId &&
    Date.parse(grant.data.expiresAt) > Date.now()
    ? grant.data
    : null
}

export async function authorizeCorrection(
  institutionId: string,
  actor: Actor,
  id: string,
  reason: string,
  revision: number,
) {
  const { board } = await accessibleBoard(institutionId, actor, id)
  if (!isAuthority(actor))
    throw new ForbiddenError('Solo administración o rectorado puede autorizar una corrección')
  if (board.status !== 'CLOSED' || board.revision !== revision)
    throw new ConflictError('Actualiza la junta cerrada')
  const secretaryId = boardConfig(board.institution.settings).secretaries[board.parallelId]
  if (!secretaryId) throw new ConflictError('Asigna una secretaría antes de autorizar')
  if (activeGrant(board.minutesAuthorization, secretaryId))
    throw new ConflictError('Ya hay una autorización vigente')
  const user = await prisma.user.findFirstOrThrow({
    where: { id: actor.userId, institutionId },
    select: person,
  })
  const grant: Grant = {
    authorizedBy: actor.userId,
    authorizedName: name(user.profile),
    secretaryId,
    reason: checkedReason(reason),
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
  }
  await prisma.$transaction(async (tx) => {
    const updated = await tx.courseBoard.updateMany({
      where: { id, institutionId, revision, status: 'CLOSED' },
      data: { minutesAuthorization: json(grant), revision: { increment: 1 } },
    })
    if (!updated.count) throw new ConflictError('La junta cambió. Actualiza antes de autorizar')
    await tx.auditLog.create({
      data: {
        institutionId,
        userId: actor.userId,
        resourceType: 'course_board',
        resourceId: id,
        action: 'course_board.authorize_correction',
        newValue: json(grant),
      },
    })
  })
  return { expiresAt: grant.expiresAt }
}

function checkedReason(reason: string) {
  if (!reason || reason.trim().length < 5 || reason.length > 500)
    throw new BadRequestError('Indica el motivo en 5 a 500 caracteres')
  return reason.trim()
}

export async function correctMinutes(
  institutionId: string,
  actor: Actor,
  id: string,
  input: { revision: number; development: string; conclusions: string; approval?: MinutesApproval | null },
) {
  const { board } = await accessibleBoard(institutionId, actor, id)
  requireSecretary(actor, board)
  const grant = activeGrant(board.minutesAuthorization, actor.userId)
  if (!grant) throw new ForbiddenError('No hay una autorización vigente para corregir el acta')
  if (board.status !== 'CLOSED' || board.revision !== input.revision)
    throw new ConflictError('La junta cambió. Actualiza antes de corregir')
  const previous = await prisma.courseBoardEvidence.findFirst({
    where: { boardId: id, kind: 'MINUTES' },
    orderBy: { createdAt: 'desc' },
  })
  const archive = previous?.snapshot as unknown as Parameters<typeof renderArchivedMinutes>[0] | null
  if (!previous || !archive?.matrix || typeof archive.conclusions !== 'string')
    throw new ConflictError('Falta la copia original del acta')
  const development = input.development.trim()
  const conclusions = input.conclusions.trim()
  const original = archive.matrix.meeting?.development ?? ''
  if (
    conclusions.length < 5 ||
    conclusions.length > 12000 ||
    development.length > 12000 ||
    (!development && original.trim())
  )
    throw new BadRequestError('Revisa el desarrollo y los acuerdos del acta')
  const previousApproval = archive.matrix.approval ?? null
  const approval = input.approval === undefined ? previousApproval
    : input.approval === null ? null : validateApproval(input.approval, archive.matrix.meeting)
  const textUnchanged = development === original.trim() && conclusions === archive.conclusions.trim()
  const approvalOnly = textUnchanged && !previousApproval && !!approval
  if (textUnchanged && isDeepStrictEqual(approval, previousApproval))
    throw new BadRequestError('No hay cambios que guardar')
  if (development && !archive.matrix.meeting)
    throw new ConflictError('Esta acta antigua solo permite corregir conclusiones')
  const version = 1 + (await prisma.courseBoardEvidence.count({ where: { boardId: id, kind: 'MINUTES' } }))
  const matrix = {
    ...archive.matrix,
    approval,
    ...(archive.matrix.meeting ? { meeting: { ...archive.matrix.meeting, development } } : {}),
  }
  const next = {
    matrix,
    reports: archive.reports ?? [],
    conclusions,
    version,
    approvalOnly,
    correctedAt: new Date().toISOString(),
    previousId: previous.id,
    grant,
  }
  return saveEvidence(
    institutionId,
    actor,
    board,
    {
      label: (approvalOnly ? 'Acta con aprobación · v' : 'Acta corregida · v') + version,
      kind: 'MINUTES',
      buffer: await renderArchivedMinutes(next),
      mimeType: 'application/pdf',
      fileName: 'acta-v' + version + '.pdf',
      snapshot: next,
    },
    undefined,
    undefined,
    { approvalOnly, grant, development, conclusions, previousId: previous.id },
  )
}

export async function boardDetail(institutionId: string, actor: Actor, id: string) {
  const { board, parallel } = await accessibleBoard(institutionId, actor, id)
  const [matrix, evidence, institution] = await Promise.all([
    board.status === 'CLOSED' && board.snapshot ? board.snapshot as unknown as BoardSnapshot : snapshot(institutionId, board.parallelId, board.academicPeriodId),
    prisma.courseBoardEvidence.findMany({ where: { boardId: id }, include: { uploader: { select: person } }, orderBy: newestDocument }),
    prisma.institution.findUniqueOrThrow({ where: { id: institutionId }, select: { settings: true } }),
  ])
  const flow = extractReportsFlow(institution.settings)
  const config = boardConfig(institution.settings)
  const secretaryId = config.secretaries[parallel.id] ?? null
  const secretary = secretaryId ? await prisma.user.findFirst({ where: { id: secretaryId, institutionId }, select: person }) : null
  const isSecretary = secretaryId === actor.userId
  const isTutor = parallel.tutorId === actor.userId
  const authorization = activeGrant(board.minutesAuthorization, secretaryId)
  const minutes = evidence.filter((f) => f.kind === 'MINUTES')
  const history =
    isAuthority(actor) || isSecretary
      ? await prisma.auditLog.findMany({
          where: {
            institutionId,
            resourceType: 'course_board',
            resourceId: id,
            action: {
              in: [
                'course_board.reopen',
                'course_board.authorize_correction',
                'course_board.correct_minutes',
                'course_board.record_approval',
                'course_board.close',
              ],
            },
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true, action: true, userId: true, createdAt: true, newValue: true },
        })
      : []
  const actors = history.length
    ? await prisma.user.findMany({
        where: { institutionId, id: { in: history.flatMap((h) => (h.userId ? [h.userId] : [])) } },
        select: person,
      })
    : []
  const notesConfirmed = confirmedGrades(evidence, matrix, parallel.tutorId)
  const view = board.status === 'CLOSED' && board.snapshot
    ? closedBoardView(matrix, institution.settings, parallel)
    : matrix
  const meeting = readMeeting(board.meeting)
  return {
    id: board.id, yearId: parallel.academicYearId, status: board.status, revision: board.revision, closedAt: board.closedAt, conclusions: board.conclusions,
    chairId: board.chairId, chairName: board.status === 'CLOSED' && matrix.chairName ? matrix.chairName : board.chair ? name(board.chair.profile) : 'Sin responsable asignado',
    hasDraft: !!(board.meeting as { draftSaved?: boolean } | null)?.draftSaved || !!(meeting.meetingDate || meeting.invitationDate || meeting.shift || meeting.location || meeting.startTime || meeting.scheduledEndTime),
    invitation: board.invitation ? { ...board.invitation, ...invitationState(evidence, board.invitation.id, meeting) } : null,
    meeting, canEditInvitation: board.status === 'OPEN' && isSecretary, canEditMeeting: board.status === 'OPEN' && isSecretary, canPublishInvitation: board.status === 'OPEN' && isSecretary,
    canDirect: isSecretary, canReopen: isAuthority(actor), canUpload: isSecretary, canAssignChair: isAuthority(actor), canReport: board.status === 'OPEN' && isTutor && hasPermission(actor, 'formal_reports', 'write', 'own'),
    gradesHash: gradesHash(matrix), notesConfirmed, canConfirmGrades: board.status === 'OPEN' && isTutor && !notesConfirmed,
    isTutor: parallel.tutorId === actor.userId, isSecretary, secretaryId, secretaryName: secretary ? name(secretary.profile) : null, isAuthority: broad(actor),
    ownAssignmentIds: parallel.courseAssignments.filter((a) => a.teacherId === actor.userId).map((a) => a.id),
    matrix: orderedConsolidated(view), currentScale: view !== matrix, matrixHash: matrixHash(matrix),
    authorization: authorization && (isAuthority(actor) || isSecretary) ? authorization : null,
    history: history.map(h=>({id:h.id,action:h.action,createdAt:h.createdAt,author:name(actors.find(a=>a.id===h.userId)?.profile??null),
      reason:(h.newValue as {reason?:string}|null)?.reason??null})),
    evidence: finalDocuments(evidence).map((f) => ({ id: f.id, version: f.kind==='MINUTES'?minutes.length-minutes.indexOf(f):null, current: board.status==='CLOSED' && minutes[0]?.id===f.id, kind: f.kind, label: f.label, fileName: f.fileName, mimeType: f.mimeType, isSigned: f.isSigned, createdAt: f.createdAt, authorName: name(f.uploader.profile), document: f.kind === 'REPORT' ? f.snapshot : null })),
    uploadSettings: { maxSizeMb: Math.min(flow.attachments.maxSizeMb, 10), allowedMime: flow.attachments.allowedMime.filter((m) => ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(m)) },
  }
}

const newestDocument = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.CourseBoardEvidenceOrderByWithRelationInput[]

async function matchingDocument(boardId: string, kind: 'CALL' | 'ATTENDANCE', matrix: BoardSnapshot) {
  const latest = await prisma.courseBoardEvidence.findFirst({
    where: { boardId, kind }, orderBy: newestDocument,
    select: { id: true, snapshot: true, storedName: true },
  })
  return latest && matchesDocument(kind, latest.snapshot, matrix) ? latest : null
}

type InvitationPublication = { reuseId?: string; id: string; title: string; body: string; eventAt: Date; location: string; recipientIds: string[]; storedName: string }

// Toda escritura toca la revisión de la carpeta: el cierre detecta informes o adjuntos concurrentes.
async function saveEvidence(institutionId: string, actor: Actor, board: { id: string; revision: number }, file: { label: string; kind: string; buffer: Buffer; mimeType: string; fileName: string; snapshot?: unknown; isSigned?: boolean }, close?: { matrix: BoardSnapshot; conclusions: string }, notice?: InvitationPublication, correction?: Correction) {
  const extension: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
  const storedName = `course-boards/${crypto.randomUUID()}.${extension[file.mimeType]}`
  const createdKeys: string[] = []
  async function store(key: string, bytes: Buffer) {
    createdKeys.push(key)
    await storage.save(key, bytes, file.mimeType)
  }
  try {
    if (!notice?.reuseId) await store(storedName, file.buffer)
    if (notice) await store(`announcements/${notice.storedName}`, file.buffer)
    // Si la junta cambió tras imprimir la asistencia, cerrar con la ficha final.
    // La convocatoria conserva la última emisión real, sin publicar avisos durante el cierre.
    let attendance: Prisma.CourseBoardEvidenceUncheckedCreateInput | undefined
    if (close) {
      const last = await prisma.courseBoardEvidence.findFirst({
        where: { boardId: board.id, kind: 'ATTENDANCE' },
        orderBy: newestDocument, select: { snapshot: true },
      })
      if (last && !matchesDocument('ATTENDANCE', last.snapshot, close.matrix)) {
        const bytes = await buildMeetingPdf(close.matrix, 'ATTENDANCE')
        const key = `course-boards/${crypto.randomUUID()}.pdf`
        await store(key, bytes)
        attendance = {
          boardId: board.id, kind: 'ATTENDANCE', label: MEETING_TITLES.ATTENDANCE,
          storedName: key, fileName: 'asistencia.pdf', mimeType: 'application/pdf',
          fileSize: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
          snapshot: json(meetingArchive(close.matrix)), uploadedBy: actor.userId,
        }
      }
    }
    return await prisma.$transaction(async (tx) => {
      if (correction) {
        if (Date.parse(correction.grant.expiresAt) <= Date.now())
          throw new ForbiddenError('La autorización caducó')
        const inst = await tx.institution.findUniqueOrThrow({
          where: { id: institutionId },
          select: { settings: true },
        })
        const current = await tx.courseBoard.findUniqueOrThrow({
          where: { id: board.id },
          select: { parallelId: true, meeting: true },
        })
        requireSecretary(actor, { ...current, institution: inst })
        const count = await tx.courseBoard.updateMany({
          where: {
            id: board.id,
            institutionId,
            status: 'CLOSED',
            revision: board.revision,
            minutesAuthorization: { equals: json(correction.grant) },
          },
          data: {
            revision: { increment: 1 },
            minutesAuthorization: Prisma.DbNull,
            conclusions: correction.conclusions,
            meeting: json({ ...(current.meeting as object), development: correction.development }),
            snapshot: json((file.snapshot as { matrix: BoardSnapshot }).matrix),
          },
        })
        if (!count.count) throw new ConflictError('La autorización cambió o ya se utilizó')
      } else {
        const changed = await tx.courseBoard.updateMany({
          where: {
            id: board.id,
            institutionId,
            revision: board.revision,
            ...(file.kind === 'UPLOAD' ? {} : { status: 'OPEN' }),
          },
          data: {
            revision: { increment: 1 },
            ...(close
              ? {
                  status: 'CLOSED',
                  conclusions: close.conclusions,
                  snapshot: json(close.matrix),
                  closedAt: new Date(),
                  closedBy: actor.userId,
                }
              : {}),
          },
        })
        if (changed.count !== 1)
          throw new ConflictError(
            'La junta cambió o ya fue cerrada. Actualiza la pantalla y vuelve a intentar',
          )
      }
      if (attendance) await tx.courseBoardEvidence.create({ data: attendance })
      // Publicar una convocatoria ya descargada vincula el aviso al mismo PDF.
      const evidence = notice?.reuseId
        ? await tx.courseBoardEvidence.update({
            where: { id: notice.reuseId, boardId: board.id, kind: 'CALL' },
            data: { label: file.label, snapshot: json(file.snapshot) },
            select: { id: true },
          })
        : await tx.courseBoardEvidence.create({ data: {
        boardId: board.id, kind: file.kind, label: file.label, storedName,
        fileName: file.fileName, mimeType: file.mimeType, fileSize: file.buffer.length,
        sha256: crypto.createHash('sha256').update(file.buffer).digest('hex'),
        snapshot: file.snapshot === undefined ? undefined : json(file.snapshot), isSigned: file.isSigned ?? false, uploadedBy: actor.userId,
      }, select: { id: true } })
      if (notice) {
        const fields = { title: notice.title, body: notice.body, eventAt: notice.eventAt, location: notice.location,
          audience: 'selected_users', recipientIds: notice.recipientIds, communicationType: 'convocation', priority: 'important',
          publishedAt: new Date(), attachmentName: 'convocatoria.pdf', attachmentStoredName: notice.storedName,
          attachmentMimeType: file.mimeType, attachmentSize: file.buffer.length }
        await tx.announcement.upsert({ where: { courseBoardId: board.id },
          create: { ...fields, id: notice.id, courseBoardId: board.id, institutionId, createdBy: actor.userId }, update: fields })
        await tx.announcementRead.deleteMany({ where: { announcementId: notice.id } })
        await tx.announcementRsvp.deleteMany({ where: { announcementId: notice.id } })
      }
      await tx.auditLog.create({ data: { institutionId, userId: actor.userId, action: correction ? (correction.approvalOnly ? 'course_board.record_approval' : 'course_board.correct_minutes') : notice ? 'course_board.publish_invitation' : close ? 'course_board.close' : 'course_board.evidence', resourceType: 'course_board', resourceId: board.id, newValue: { evidenceId: evidence.id, kind: file.kind, label: file.label, ...(correction ? { previousId:correction.previousId,reason:correction.grant.reason,authorizedBy:correction.grant.authorizedBy } : {}) } } })
      return evidence
    })
  } catch (err) {
    await Promise.allSettled(createdKeys.map(key => storage.remove(key)))
    throw err
  }
}

async function invitationContext(institutionId: string, actor: Actor, id: string) {
  const ctx = await accessibleBoard(institutionId, actor, id)
  const { board, parallel } = ctx
  const secretaryId = boardConfig(board.institution.settings).secretaries[parallel.id]
  if (secretaryId !== actor.userId) throw new ForbiddenError('Solo la secretaría asignada puede publicar la convocatoria')
  const meeting = readMeeting(board.meeting)
  assertMeetingReady(meeting, 'CALL')
  const staff = await prisma.user.findMany({ where: { institutionId, isActive: true, userRoles: { some: { role: { name: { in: ['teacher', 'admin', 'rector', 'inspector', 'dece'] } } } } }, select: person })
  const { recipients, unlinked } = resolveConvocationRecipients(meeting.participants, staff.map((u) => ({ id: u.id, name: name(u.profile) })))
  const evidence = await prisma.courseBoardEvidence.findMany({ where: { boardId: id, kind: 'CALL' }, select: { kind: true, snapshot: true }, orderBy: { createdAt: 'desc' } })
  const invitationHash = convocationHash(meeting)
  const state = board.invitation ? invitationState(evidence, board.invitation.id, meeting) : null
  const alreadyPublished = state?.needsUpdate === false
  const eventAt = new Date(`${meeting.meetingDate}T${meeting.startTime}:00-05:00`)
  if (!alreadyPublished) {
    if (board.status !== 'OPEN') throw new ConflictError('La junta está cerrada')
    if (meeting.invitationDate > meeting.meetingDate) throw new BadRequestError('La fecha de convocatoria no puede ser posterior a la reunión')
    if (meeting.scheduledEndTime && meeting.scheduledEndTime <= meeting.startTime) throw new BadRequestError('La finalización prevista debe ser posterior al inicio')
    if (eventAt.getTime() <= Date.now()) throw new BadRequestError('Publica la convocatoria antes de la fecha y hora de la reunión')
    if (!recipients.length) throw new BadRequestError('No hay cuentas del personal vinculadas a los convocados. Puedes descargar y entregar el PDF')
  }
  return { ...ctx, meeting, recipients, unlinked, eventAt, alreadyPublished, invitationHash, state }
}
export async function previewInvitation(institutionId: string, actor: Actor, id: string) {
  const ctx = await invitationContext(institutionId, actor, id)
  const matrix = await snapshot(institutionId, ctx.board.parallelId, ctx.board.academicPeriodId)
  const title = `Convocatoria · ${matrix.parallelName} · ${matrix.periodName}`.slice(0, 200)
  const rescheduling = !!ctx.state?.rescheduling
  const timing = rescheduling
    ? `Reunión reprogramada. Horario anterior: ${ctx.state?.publishedSchedule}\nNuevo horario: ${scheduleText(ctx.meeting)}`
    : `Horario: ${scheduleText(ctx.meeting)}`
  const body = `Se convoca a la junta de curso de ${matrix.parallelName}, jornada ${ctx.meeting.shift}.\n${timing}\nLugar: ${ctx.meeting.location}\n\n${ctx.meeting.agenda}\n\nResponsable: ${ctx.meeting.responsible}\nConsulta la convocatoria adjunta y confirma tu asistencia.`
  return { rescheduling, revision: ctx.board.revision, title, body, recipients: ctx.recipients, unlinked: ctx.unlinked,
    alreadyPublished: ctx.alreadyPublished, updating: !!ctx.board.invitation, noticeId: ctx.board.invitation?.id ?? null }
}
export async function publishInvitation(institutionId: string, actor: Actor, id: string, revision: number) {
  const ctx = await invitationContext(institutionId, actor, id)
  if (ctx.board.revision !== revision) throw new ConflictError('La convocatoria cambió. Revisa la vista previa antes de publicar')
  if (ctx.alreadyPublished) return { id: ctx.board.invitation!.id }
  const preview = await previewInvitation(institutionId, actor, id)
  if (preview.revision !== revision) throw new ConflictError('La convocatoria cambió. Revisa la vista previa antes de publicar')
  const matrix = await snapshot(institutionId, ctx.board.parallelId, ctx.board.academicPeriodId)
  matrix.meeting = ctx.meeting
  const noticeId = ctx.board.invitation?.id ?? crypto.randomUUID()
  const old = ctx.board.invitation ? await prisma.announcement.findUnique({ where: { id: noticeId }, select: { attachmentStoredName: true } }) : null
  const previous = await matchingDocument(id, 'CALL', matrix)
  const unpublished = previous && !(previous.snapshot as { announcementId?: string }).announcementId
  const stream = unpublished ? await storage.getStream(previous.storedName) : null
  await saveEvidence(institutionId, actor, ctx.board, { kind: 'CALL', label: preview.rescheduling ? 'Convocatoria reprogramada · ' + scheduleText(ctx.meeting) : 'Convocatoria publicada en Avisos',
    buffer: stream ? await readBuffer(stream) : await buildMeetingPdf(matrix, 'CALL'), mimeType: 'application/pdf', fileName: 'convocatoria.pdf',
    snapshot: { ...meetingArchive(matrix), announcementId: noticeId, invitationHash: ctx.invitationHash } }, undefined,
    { reuseId: stream ? previous?.id : undefined, id: noticeId, title: preview.title, body: preview.body, eventAt: ctx.eventAt, location: ctx.meeting.location,
      recipientIds: ctx.recipients.map((u) => u.id), storedName: `${crypto.randomUUID()}.pdf` })
  await Promise.allSettled(ctx.recipients.filter((u) => u.id !== actor.userId).map((u) => sendPushToUser(u.id, {
    title: preview.rescheduling ? 'Convocatoria reprogramada' : ctx.board.invitation ? 'Convocatoria actualizada' : 'Convocatoria a junta de curso', body: preview.rescheduling ? preview.title + ' · ' + scheduleText(ctx.meeting) : preview.title, url: `/announcements?notice=${noticeId}`,
  })))
  if (old?.attachmentStoredName) await storage.remove(`announcements/${old.attachmentStoredName}`).catch(() => {})
  return { id: noticeId }
}

export async function emitConsolidated(institutionId: string, actor: Actor, id: string) {
  const { board } = await accessibleBoard(institutionId, actor, id)
  if (board.status === 'CLOSED') {
    const file = await prisma.courseBoardEvidence.findFirst({ where: { boardId: id, kind: 'MINUTES' }, orderBy: { createdAt: 'desc' }, select: { id: true } })
    if (!file) throw new NotFoundError('No se encontró el documento de cierre')
    return file
  }
  const matrix = await snapshot(institutionId, board.parallelId, board.academicPeriodId)
  matrix.meeting = readMeeting(board.meeting)
  return saveEvidence(institutionId, actor, board, { label: 'Consolidado de calificaciones', kind: 'CONSOLIDATED', buffer: await buildBoardPdf(matrix), mimeType: 'application/pdf', fileName: 'consolidado.pdf', snapshot: matrix })
}

export async function emitBoardReport(institutionId: string, actor: Actor, id: string, body: unknown) {
  if (!hasPermission(actor, 'formal_reports', 'write', 'own')) throw new ForbiddenError('No tienes permiso para generar informes')
  const parsed = reportInputSchema.safeParse(body)
  if (!parsed.success) throw new BadRequestError('Completa la situación y revisa la longitud de los campos del informe')
  const data = parsed.data
  const { board, parallel } = await accessibleBoard(institutionId, actor, id)
  if (parallel.tutorId !== actor.userId) throw new ForbiddenError('Los informes de esta junta corresponden al tutor')
  if (board.status !== 'OPEN') throw new ConflictError('La junta está cerrada')
  const matrix = await snapshot(institutionId, board.parallelId, board.academicPeriodId)
  const template = matrix.config.reportTypes.find((t) => t.enabled && t.key === data.typeKey)
  if (!template) throw new BadRequestError('Tipo de informe no disponible')
  const assignment = data.courseAssignmentId ? parallel.courseAssignments.find((a) => a.id === data.courseAssignmentId) : null
  const tutor = parallel.tutorId === actor.userId
  const authority = isAuthority(actor)
  if (data.courseAssignmentId && !assignment) throw new BadRequestError('La asignatura no pertenece a este curso')
  if (assignment) {
    if (template.authors === 'tutor' || (!authority && assignment.teacherId !== actor.userId)) throw new ForbiddenError('Solo el docente de la asignatura puede emitir este informe')
  } else if (template.authors === 'teacher' || (!authority && !tutor)) throw new ForbiddenError('Selecciona tu asignatura; el informe general corresponde al tutor')
  const existing = await prisma.courseBoardEvidence.findMany({ where: { boardId: id, kind: 'REPORT' }, select: { id: true, snapshot: true }, orderBy: { createdAt: 'desc' } })
  const previous = existing.find((file) => {
    const report = file.snapshot as unknown as BoardReportDocument | null
    return report?.typeKey === data.typeKey && (report.courseAssignmentId ?? null) === (assignment?.id ?? null)
  })
  if (previous) return { id: previous.id }
  const author = await prisma.user.findFirstOrThrow({ where: { id: actor.userId, institutionId }, select: person })
  const document: BoardReportDocument = {
    pdfFormatVersion: 2, typeKey: data.typeKey, title: template.label, authorId: actor.userId, authorName: name(author.profile),
    courseAssignmentId: assignment?.id ?? null, subjectName: assignment?.subject.name ?? null,
    situation: data.situation, actions: data.actions, recommendations: data.recommendations,
    labels: { situation: matrix.config.situationLabel, actions: matrix.config.actionsLabel, recommendations: matrix.config.recommendationsLabel },
    institutionName: matrix.institutionName, parallelName: matrix.parallelName, periodName: matrix.periodName, yearName: matrix.yearName, generatedAt: matrix.generatedAt,
  }
  matrix.meeting = readMeeting(board.meeting)
  return saveEvidence(institutionId, actor, board, { label: template.label, kind: 'REPORT', buffer: await buildBoardPdf(matrix, { report: document }), mimeType: 'application/pdf', fileName: 'informe.pdf', snapshot: document })
}

export async function closeBoard(institutionId: string, actor: Actor, id: string, conclusions: string, expectedRevision: number, expectedMatrixHash: string, approval?: MinutesApproval) {
  const { board, parallel } = await accessibleBoard(institutionId, actor, id)
  requireSecretary(actor, board)
  if (board.status !== 'OPEN') throw new ConflictError('La junta ya está cerrada')
  if (board.revision !== expectedRevision) throw new ConflictError('Hay nuevos documentos o cambios en la junta. Actualiza y revísalos antes de cerrar')
  if (conclusions.trim().length < 5 || conclusions.length > 12000) throw new BadRequestError('Registra los acuerdos y conclusiones de la junta (5 a 12000 caracteres)')
  const matrix = await snapshot(institutionId, board.parallelId, board.academicPeriodId)
  if (matrixHash(matrix) !== expectedMatrixHash) throw new ConflictError('Las notas o el resumen cambiaron. Actualiza y revisa el consolidado antes de cerrar')
  const confirmations = await prisma.courseBoardEvidence.findMany({ where: { boardId: id, kind: 'GRADES_CONFIRMATION' }, orderBy: { createdAt: 'desc' } })
  if (!confirmedGrades(confirmations, matrix, parallel.tutorId)) throw new ConflictError('El tutor debe confirmar las notas actuales antes de cerrar el acta')
  matrix.meeting = readMeeting(board.meeting)
  assertMeetingReady(matrix.meeting, 'MINUTES')
  if (approval !== undefined) matrix.approval = validateApproval(approval, matrix.meeting)
  matrix.chairName = board.chair ? name(board.chair.profile) : matrix.tutorName
  const reports = await prisma.courseBoardEvidence.findMany({ where: { boardId: id, kind: 'REPORT' }, select: { id: true, snapshot: true } })
  const version = 1 + await prisma.courseBoardEvidence.count({ where: { boardId: id, kind: 'MINUTES' } })
  const buffer = await buildBoardPdf(matrix, { version, conclusions: conclusions.trim(), chairName: matrix.chairName, reports: reports.map((r) => r.snapshot as unknown as BoardReportDocument) })
  return saveEvidence(institutionId, actor, board, { label: 'Acta y consolidado de cierre', kind: 'MINUTES', buffer, mimeType: 'application/pdf', fileName: 'acta-junta.pdf', snapshot: { matrix, version, conclusions: conclusions.trim(), reports } }, { matrix, conclusions: conclusions.trim() })
}

export async function updateMeeting(institutionId: string, actor: Actor, id: string, body: unknown) {
  const parsed = z.object({ revision: z.number().int().nonnegative(), meeting: meetingDetailsSchema }).safeParse(body)
  if (!parsed.success) throw new BadRequestError('Revisa fechas, horas, nombres y funciones de los participantes')
  const { board } = await accessibleBoard(institutionId, actor, id)
  requireSecretary(actor, board)
  const meeting = parsed.data.meeting
  return prisma.$transaction(async (tx) => {
    const updated = await tx.courseBoard.updateMany({ where: { id, institutionId, status: 'OPEN', revision: parsed.data.revision }, data: { meeting: json({ ...meeting, draftSaved: true }), revision: { increment: 1 } } })
    if (!updated.count) throw new ConflictError('La junta cambió o está cerrada. Actualiza antes de guardar')
    await tx.auditLog.create({ data: { institutionId, userId: actor.userId, action: 'course_board.meeting_update', resourceType: 'course_board', resourceId: id } })
    const files = board.invitation ? await tx.courseBoardEvidence.findMany({
      where: { boardId: id, kind: 'CALL' }, select: { kind: true, snapshot: true }, orderBy: { createdAt: 'desc' },
    }) : []
    return {
      revision: parsed.data.revision + 1, meeting,
      invitation: board.invitation ? { ...board.invitation, ...invitationState(files, board.invitation.id, meeting) } : null,
    }
  })
}

export async function emitMeetingDocument(institutionId: string, actor: Actor, id: string, kind: 'CALL' | 'ATTENDANCE' | 'MINUTES') {
  const { board } = await accessibleBoard(institutionId, actor, id)
  if (board.status === 'OPEN') requireSecretary(actor, board)
  if (board.status === 'CLOSED' || kind === 'MINUTES') {
    const file = await prisma.courseBoardEvidence.findFirst({ where: { boardId: id, kind }, orderBy: newestDocument, select: { id: true } })
    if (!file) throw new BadRequestError(kind === 'MINUTES' ? 'El acta se genera al cerrar la junta' : 'Este documento no se emitió antes del cierre')
    return file
  }
  const matrix = await snapshot(institutionId, board.parallelId, board.academicPeriodId)
  matrix.meeting = readMeeting(board.meeting)
  assertMeetingReady(matrix.meeting, kind)
  const previous = await matchingDocument(id, kind, matrix)
  if (previous) return { id: previous.id }
  const buffer = await buildMeetingPdf(matrix, kind)
  return saveEvidence(institutionId, actor, board, { label: MEETING_TITLES[kind], kind, buffer, mimeType: 'application/pdf', fileName: kind === 'CALL' ? 'convocatoria.pdf' : 'asistencia.pdf', snapshot: meetingArchive(matrix) })
}

export async function reopenBoard(institutionId: string, actor: Actor, id: string, reason: string, revision: number) {
  const { board } = await accessibleBoard(institutionId, actor, id)
  if (!isAuthority(actor)) throw new ForbiddenError('Solo la autoridad puede reabrir la junta')
  const motive = checkedReason(reason)
  if (board.status !== 'CLOSED' || board.revision !== revision) throw new ConflictError('La junta cambió o ya está abierta')
  await prisma.$transaction(async (tx) => {
    await tx.courseBoardEvidence.updateMany({ where: { boardId: id, kind: 'GRADES_CONFIRMATION' }, data: { kind: 'PREVIOUS_CONFIRMATION' } })
    const updated = await tx.courseBoard.updateMany({ where: { id, institutionId, status: 'CLOSED', revision: board.revision }, data: { status: 'OPEN', minutesAuthorization: Prisma.DbNull, revision: { increment: 1 }, snapshot: Prisma.DbNull, closedAt: null, closedBy: null } })
    if (!updated.count) throw new ConflictError('La junta cambió. Actualiza la pantalla')
    await tx.auditLog.create({ data: { institutionId, userId: actor.userId, action: 'course_board.reopen', newValue: {reason:motive}, resourceType: 'course_board', resourceId: id } })
  })
}

export async function assignBoardChair(institutionId: string, actor: Actor, id: string, chairId: string) {
  if (!isAuthority(actor)) throw new ForbiddenError()
  const { board } = await accessibleBoard(institutionId, actor, id)
  const chair = await prisma.user.findFirst({ where: { id: chairId, ...chairWhere(institutionId) }, select: { id: true } })
  if (!chair) throw new BadRequestError('Selecciona una persona activa de la institución')
  await prisma.$transaction(async (tx) => {
    const updated = await tx.courseBoard.updateMany({ where: { id, institutionId, status: 'OPEN', revision: board.revision }, data: { chairId, revision: { increment: 1 } } })
    if (!updated.count) throw new ConflictError('La junta cambió o está cerrada')
    await tx.auditLog.create({ data: { institutionId, userId: actor.userId, action: 'course_board.assign_chair', resourceType: 'course_board', resourceId: id, oldValue: { chairId: board.chairId }, newValue: { chairId } } })
  })
}

export async function uploadBoardEvidence(institutionId: string, actor: Actor, id: string, file: { filename: string; mimetype: string; buffer: Buffer }, signed: boolean) {
  const { board } = await accessibleBoard(institutionId, actor, id)
  requireSecretary(actor, board)
  const institution = await prisma.institution.findUniqueOrThrow({ where: { id: institutionId }, select: { settings: true } })
  const flow = extractReportsFlow(institution.settings)
  const headers: Record<string, boolean> = {
    'application/pdf': file.buffer.subarray(0, 1024).includes(Buffer.from('%PDF-')),
    'image/jpeg': file.buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
    'image/png': file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'image/webp': file.buffer.subarray(0, 4).toString() === 'RIFF' && file.buffer.subarray(8, 12).toString() === 'WEBP',
  }
  if (!headers[file.mimetype] || !flow.attachments.allowedMime.includes(file.mimetype)) throw new BadRequestError('Adjunta un PDF o una imagen escaneada válida')
  if (!file.buffer.length || file.buffer.length > Math.min(flow.attachments.maxSizeMb, 10) * 1024 * 1024) throw new BadRequestError('El archivo supera el tamaño permitido')
  const fileName = path.basename(file.filename.replace(/\\/g, '/')).slice(0, 255) || 'evidencia'
  return saveEvidence(institutionId, actor, board, { label: fileName.slice(0, 200), kind: 'UPLOAD', buffer: file.buffer, mimeType: file.mimetype, fileName, isSigned: signed })
}

export async function boardFile(institutionId: string, actor: Actor, id: string, currentLayout = false) {
  const file = await prisma.courseBoardEvidence.findFirst({ where: { id, board: { institutionId } } })
  if (!file) throw new NotFoundError('Documento no encontrado')
  const { board, parallel } = await accessibleBoard(institutionId, actor, file.boardId)
  if (currentLayout && file.kind === 'MINUTES') {
    const archive = file.snapshot as unknown as Parameters<typeof renderArchivedMinutes>[0] | null
    if (archive?.matrix && typeof archive.conclusions === 'string') {
      const matrix = closedBoardView(archive.matrix, board.institution.settings, parallel)
      const buffer = await renderArchivedMinutes({ ...archive, matrix }, matrix !== archive.matrix)
      return { ...file, buffer }
    }
  }
  const report = file.kind === 'REPORT' ? file.snapshot as unknown as BoardReportDocument | null : null
  if (report && report.pdfFormatVersion !== 2) {
    // Recompone el formato desde el texto archivado: no crea otro informe ni modifica el original.
    const matrix: BoardSnapshot = { institutionName: report.institutionName, parallelName: report.parallelName, yearName: report.yearName, periodName: report.periodName,
      tutorName: report.authorName, generatedAt: report.generatedAt, meeting: readMeeting(board.meeting), config: boardConfig(board.institution.settings),
      logoUrl: (board.institution.settings as { branding?: { logoUrl?: string } })?.branding?.logoUrl ?? null, subjects: [], rows: [] }
    return { ...file, buffer: await buildBoardPdf(matrix, { report }) }
  }
  return { ...file, buffer: undefined }
}

export async function updateBoardConfig(institutionId: string, actor: Actor, body: unknown): Promise<BoardConfig> {
  if (!isAuthority(actor)) throw new ForbiddenError()
  const parsed = boardConfigSchema.safeParse(body)
  if (!parsed.success) throw new BadRequestError('Revisa los títulos, campos y tipos de informe; las claves deben ser únicas')
  const secretaryEntries = Object.entries(parsed.data.secretaries)
  if (secretaryEntries.length) {
    const [parallelCount, teacherCount] = await Promise.all([
      prisma.parallel.count({ where: { institutionId, id: { in: secretaryEntries.map(([parallelId]) => parallelId) } } }),
      prisma.user.count({ where: { institutionId, isActive: true, id: { in: secretaryEntries.map(([, userId]) => userId) }, userRoles: { some: { role: { name: 'teacher' } } } } }),
    ])
    if (parallelCount !== secretaryEntries.length || teacherCount !== new Set(secretaryEntries.map(([, userId]) => userId)).size) throw new BadRequestError('Selecciona paralelos y docentes activos de esta institución')
  }
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE institutions SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{courseBoards}', ${JSON.stringify(parsed.data)}::jsonb, true) WHERE id = ${institutionId}`
    await tx.auditLog.create({ data: { institutionId, userId: actor.userId, action: 'course_board.config', resourceType: 'institution', resourceId: institutionId, newValue: json(parsed.data) } })
  })
  return parsed.data
}
