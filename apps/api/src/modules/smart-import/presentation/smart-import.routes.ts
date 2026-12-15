import type { FastifyInstance } from 'fastify'
import { authMiddleware } from '../../../shared/infrastructure/middleware/auth.middleware'
import { requirePermission } from '../../../shared/infrastructure/middleware/rbac.middleware'
import { BadRequestError } from '../../../shared/domain/errors/app.errors'
import { analyzeSpreadsheet } from '../application/analyze-spreadsheet.service'
import type { SpreadsheetProfile } from '../domain/spreadsheet-profile'

export default async function smartImportRoutes(app: FastifyInstance) {
  app.post<{ Body: SpreadsheetProfile }>('/smart-import/analyze', {
    preHandler: [authMiddleware, requirePermission('enrollment', 'manage')],
  }, async (req, reply) => {
    const sheets = req.body?.sheets
    if (!Array.isArray(sheets) || sheets.length === 0 || sheets.length > 10) throw new BadRequestError('Perfil de Excel inválido')
    if (sheets.some((sheet) => !Array.isArray(sheet.rows) || sheet.rows.length > 20 || sheet.rows.some((row) => !Array.isArray(row) || row.length > 100))) {
      throw new BadRequestError('El perfil de Excel supera el tamaño permitido')
    }
    return reply.send(await analyzeSpreadsheet(req.user.institutionId, req.user.sub, { sheets }))
  })
}
