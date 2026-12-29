import { computeSubscriptionStatus, type SubscriptionPeriod } from '../../../subscription/domain/subscription-state'
import { validateFormativePolicy } from '../../../../shared/domain/formative-reinforcement'
import { validPeriodWeights } from '../../../../shared/domain/grade-math'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../../shared/infrastructure/database/prisma'
import { BadRequestError, NotFoundError } from '../../../../shared/domain/errors/app.errors'
import {
  AiConfig,
  GradingConfig,
  InstitutionBranding,
  InstitutionSettingsDto,
  MicrocurricularTemplateConfig,
  PlanningModel,
  UpdateAiConfigDto,
  UpdateGradingConfigDto,
  UpdateInstitutionSettingsDto,
  UpdateMicrocurricularTemplateDto,
  UpdatePlanningModelDto,
} from '../../application/dtos/institution.dto'
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_GRADING_CONFIG,
  DEFAULT_MICROCURRICULAR_TEMPLATE,
} from '../../../platform/application/services/institution-bootstrap'

function extractBranding(settings: unknown): InstitutionBranding {
  const s = (settings ?? {}) as Record<string, unknown>
  const branding = (s.branding ?? {}) as Record<string, unknown>
  return {
    logoUrl: (branding.logoUrl as string | undefined) ?? null,
    primaryColor: (branding.primaryColor as string | undefined) ?? null,
    sidebarColor: (branding.sidebarColor as string | undefined) ?? null,
  }
}

/** Devuelve la config de calificación con fallback a los defaults MINEDUC. */
export function extractGradingConfig(settings: unknown): GradingConfig {
  const s = (settings ?? {}) as Record<string, unknown>
  const gc = (s.gradingConfig ?? {}) as Partial<GradingConfig>
  return {
    gradingScaleMax: gc.gradingScaleMax ?? DEFAULT_GRADING_CONFIG.gradingScaleMax,
    qualitativeScale:
      gc.qualitativeScale && gc.qualitativeScale.length > 0
        ? gc.qualitativeScale
        : (DEFAULT_GRADING_CONFIG.qualitativeScale as unknown as GradingConfig['qualitativeScale']),
    qualitativeReporting: {
      ...DEFAULT_GRADING_CONFIG.qualitativeReporting,
      ...(gc.qualitativeReporting ?? {}),
      sublevels: gc.qualitativeReporting?.sublevels ?? [...DEFAULT_GRADING_CONFIG.qualitativeReporting.sublevels],
      levelCodes: gc.qualitativeReporting?.levelCodes ?? [...DEFAULT_GRADING_CONFIG.qualitativeReporting.levelCodes],
      scale: gc.qualitativeReporting?.scale?.length
        ? gc.qualitativeReporting.scale
        : (DEFAULT_GRADING_CONFIG.qualitativeReporting.scale as unknown as GradingConfig['qualitativeReporting']['scale']),
    },
    behaviorScale:
      gc.behaviorScale && gc.behaviorScale.length > 0
        ? gc.behaviorScale
        : (DEFAULT_GRADING_CONFIG.behaviorScale as unknown as GradingConfig['behaviorScale']),
    promotion: { ...DEFAULT_GRADING_CONFIG.promotion, ...(gc.promotion ?? {}) },
    defaultExamWeight: gc.defaultExamWeight ?? DEFAULT_GRADING_CONFIG.defaultExamWeight,
    defaultProjectWeight: gc.defaultProjectWeight ?? (gc.defaultExamWeight ?? DEFAULT_GRADING_CONFIG.defaultExamWeight) / 2,
    periodProjectEnabled: gc.periodProjectEnabled ?? false,
    formativeReinforcement: {
      ...DEFAULT_GRADING_CONFIG.formativeReinforcement,
      cap: DEFAULT_GRADING_CONFIG.formativeReinforcement.cap * (gc.gradingScaleMax ?? DEFAULT_GRADING_CONFIG.gradingScaleMax) / DEFAULT_GRADING_CONFIG.gradingScaleMax,
      ...(gc.formativeReinforcement ?? {}),
    },
    pedagogicRecovery: {
      ...DEFAULT_GRADING_CONFIG.pedagogicRecovery,
      ...(gc.pedagogicRecovery ?? {}),
    },
    activityGradeReinforcement: {
      ...DEFAULT_GRADING_CONFIG.activityGradeReinforcement,
      ...(gc.activityGradeReinforcement ?? {}),
    },
    educarEcuadorExportEnabled:
      gc.educarEcuadorExportEnabled ?? DEFAULT_GRADING_CONFIG.educarEcuadorExportEnabled,
  }
}

function extractMicrocurricularTemplate(settings: unknown): MicrocurricularTemplateConfig {
  const s = (settings ?? {}) as Record<string, unknown>
  const templates = (s.documentTemplates ?? {}) as Record<string, unknown>
  const t = (templates.microcurricular ?? {}) as Partial<MicrocurricularTemplateConfig>
  return {
    topHeaderColor: t.topHeaderColor ?? DEFAULT_MICROCURRICULAR_TEMPLATE.topHeaderColor,
    topHeaderTextColor: t.topHeaderTextColor ?? DEFAULT_MICROCURRICULAR_TEMPLATE.topHeaderTextColor,
    headerColor: t.headerColor ?? DEFAULT_MICROCURRICULAR_TEMPLATE.headerColor,
    headerTextColor: t.headerTextColor ?? DEFAULT_MICROCURRICULAR_TEMPLATE.headerTextColor,
    headerColor2: t.headerColor2 ?? DEFAULT_MICROCURRICULAR_TEMPLATE.headerColor2,
    headerColor2TextColor: t.headerColor2TextColor ?? DEFAULT_MICROCURRICULAR_TEMPLATE.headerColor2TextColor,
    watermarkEnabled: t.watermarkEnabled ?? DEFAULT_MICROCURRICULAR_TEMPLATE.watermarkEnabled,
    watermarkOpacity: t.watermarkOpacity ?? DEFAULT_MICROCURRICULAR_TEMPLATE.watermarkOpacity,
    watermarkScope: t.watermarkScope ?? DEFAULT_MICROCURRICULAR_TEMPLATE.watermarkScope,
    phaseLabels: { ...DEFAULT_MICROCURRICULAR_TEMPLATE.phaseLabels, ...(t.phaseLabels ?? {}) },
    saberesOrder:
      t.saberesOrder && t.saberesOrder.length === 3
        ? t.saberesOrder
        : (DEFAULT_MICROCURRICULAR_TEMPLATE.saberesOrder as unknown as MicrocurricularTemplateConfig['saberesOrder']),
    weekLayout: t.weekLayout ?? DEFAULT_MICROCURRICULAR_TEMPLATE.weekLayout,
    sectionOrder:
      t.sectionOrder && t.sectionOrder.length > 0
        ? t.sectionOrder
        : (DEFAULT_MICROCURRICULAR_TEMPLATE.sectionOrder as unknown as string[]),
    hiddenSections: t.hiddenSections ?? (DEFAULT_MICROCURRICULAR_TEMPLATE.hiddenSections as unknown as string[]),
    headerBannerUrl: t.headerBannerUrl ?? DEFAULT_MICROCURRICULAR_TEMPLATE.headerBannerUrl,
  }
}

/** Devuelve la config del asistente IA con fallback a los defaults (apagado). */
function extractAiConfig(settings: unknown): AiConfig {
  const s = (settings ?? {}) as Record<string, unknown>
  const ac = (s.aiConfig ?? {}) as Partial<AiConfig>
  return {
    enabled: ac.enabled ?? DEFAULT_AI_CONFIG.enabled,
    model: ac.model ?? DEFAULT_AI_CONFIG.model,
    monthlyTokenCap: ac.monthlyTokenCap ?? DEFAULT_AI_CONFIG.monthlyTokenCap,
    dailyTokenCap: ac.dailyTokenCap ?? DEFAULT_AI_CONFIG.dailyTokenCap,
  }
}

/** Modelo de planificación curricular activo — "destrezas" por defecto (compatibilidad con lo ya construido). */
function extractPlanningModel(settings: unknown): PlanningModel {
  const s = (settings ?? {}) as Record<string, unknown>
  return (s.planningModel as PlanningModel | undefined) ?? 'destrezas'
}

const gradingAccessSelect = {
  settings: true,
  subscription: { select: { plan: true, startsAt: true, expiresAt: true, graceDays: true, suspendedAt: true } },
} as const

export class PrismaInstitutionRepository {
  async getSettings(institutionId: string): Promise<InstitutionSettingsDto> {
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { id: true, name: true, code: true, settings: true },
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')
    return {
      id: inst.id,
      name: inst.name,
      code: inst.code,
      branding: extractBranding(inst.settings),
    }
  }

  async updateSettings(
    institutionId: string,
    dto: UpdateInstitutionSettingsDto,
  ): Promise<InstitutionSettingsDto> {
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { settings: true },
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')

    const currentSettings = (inst.settings ?? {}) as Record<string, unknown>
    const currentBranding = extractBranding(inst.settings)

    const nextBranding: InstitutionBranding = dto.branding
      ? { ...currentBranding, ...dto.branding }
      : currentBranding

    const updated = await prisma.institution.update({
      where: { id: institutionId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        settings: { ...currentSettings, branding: nextBranding } as unknown as Prisma.InputJsonValue,
      },
      select: { id: true, name: true, code: true, settings: true },
    })

    return {
      id: updated.id,
      name: updated.name,
      code: updated.code,
      branding: extractBranding(updated.settings),
    }
  }

  private gradingAccess(inst: { settings: Prisma.JsonValue; subscription: SubscriptionPeriod | null }) {
    const config = extractGradingConfig(inst.settings)
    const sub = inst.subscription
    if (sub && (inst.settings as { accountType?: string } | null)?.accountType === 'personal' &&
        computeSubscriptionStatus(sub).readOnly) {
      return { ...config, educarEcuadorExportEnabled: false, educaRequiresRenewal: true }
    }
    return config
  }

  async getGradingConfig(institutionId: string): Promise<GradingConfig> {
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: gradingAccessSelect,
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')
    return this.gradingAccess(inst)
  }

  async updateGradingConfig(
    institutionId: string,
    dto: UpdateGradingConfigDto,
  ): Promise<GradingConfig> {
    if (dto.gradingScaleMax !== undefined && (!Number.isFinite(dto.gradingScaleMax) || dto.gradingScaleMax <= 0)) {
      throw new BadRequestError('La nota máxima de la escala debe ser mayor a 0')
    }
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: gradingAccessSelect,
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')

    const currentSettings = (inst.settings ?? {}) as Record<string, unknown>
    const current = extractGradingConfig(inst.settings)
    const next: GradingConfig = {
      gradingScaleMax: dto.gradingScaleMax ?? current.gradingScaleMax,
      qualitativeScale: dto.qualitativeScale ?? current.qualitativeScale,
      qualitativeReporting: {
        ...current.qualitativeReporting,
        ...(dto.qualitativeReporting ?? {}),
      },
      behaviorScale: dto.behaviorScale ?? current.behaviorScale,
      promotion: { ...current.promotion, ...(dto.promotion ?? {}) },
      defaultExamWeight: dto.defaultExamWeight ?? current.defaultExamWeight,
      defaultProjectWeight: dto.defaultProjectWeight ?? (dto.defaultExamWeight !== undefined && dto.defaultExamWeight !== current.defaultExamWeight ? dto.defaultExamWeight / 2 : current.defaultProjectWeight),
      periodProjectEnabled: dto.periodProjectEnabled ?? current.periodProjectEnabled,
      formativeReinforcement: { ...current.formativeReinforcement, ...(dto.formativeReinforcement ?? {}) },
      pedagogicRecovery: { ...current.pedagogicRecovery, ...(dto.pedagogicRecovery ?? {}) },
      activityGradeReinforcement: {
        ...current.activityGradeReinforcement,
        ...(dto.activityGradeReinforcement ?? {}),
      },
      educarEcuadorExportEnabled:
        'educaRequiresRenewal' in this.gradingAccess(inst)
          ? current.educarEcuadorExportEnabled
          : dto.educarEcuadorExportEnabled ?? current.educarEcuadorExportEnabled,
    }

    const policyError = validateFormativePolicy(next.formativeReinforcement, next.gradingScaleMax)
    if (policyError) throw new BadRequestError(policyError)

    if (!validPeriodWeights(next.defaultExamWeight, next.defaultProjectWeight)) {
      throw new BadRequestError('Los porcentajes de examen y proyecto deben ser positivos o cero y sumar como máximo 100%.')
    }
    if (next.qualitativeReporting.scale.some((band) => !Number.isFinite(band.min) || !Number.isFinite(band.max) || band.min < 0 || band.max > next.gradingScaleMax || band.min > band.max || !band.code.trim() || !band.label.trim())) {
      throw new BadRequestError('Revisa los rangos, códigos y etiquetas de la escala cualitativa por nivel.')
    }
    const updated = await prisma.$transaction(async (tx) => {
      if (next.defaultExamWeight !== current.defaultExamWeight || next.defaultProjectWeight !== current.defaultProjectWeight) {
        await tx.courseAssignment.updateMany({
          where: { institutionId },
          data: { examWeight: next.defaultExamWeight, projectWeight: next.defaultProjectWeight },
        })
      }
      return tx.institution.update({
        where: { id: institutionId },
        // Conserva claves no tipadas (p. ej. qualitativeValueScale) que no forman parte de GradingConfig
        data: { settings: { ...currentSettings, gradingConfig: { ...((currentSettings.gradingConfig ?? {}) as object), ...next } } as unknown as Prisma.InputJsonValue },
        select: gradingAccessSelect,
      })
    })
    return this.gradingAccess(updated)
  }

  async getMicrocurricularTemplate(institutionId: string): Promise<MicrocurricularTemplateConfig> {
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { settings: true },
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')
    return extractMicrocurricularTemplate(inst.settings)
  }

  async updateMicrocurricularTemplate(
    institutionId: string,
    dto: UpdateMicrocurricularTemplateDto,
  ): Promise<MicrocurricularTemplateConfig> {
    if (dto.saberesOrder && dto.saberesOrder.length !== 3) {
      throw new BadRequestError('saberesOrder debe incluir exactamente los 3 tipos de saberes')
    }
    if (dto.watermarkOpacity !== undefined && (dto.watermarkOpacity < 0 || dto.watermarkOpacity > 1)) {
      throw new BadRequestError('watermarkOpacity debe estar entre 0 y 1')
    }
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { settings: true },
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')

    const currentSettings = (inst.settings ?? {}) as Record<string, unknown>
    const currentTemplates = (currentSettings.documentTemplates ?? {}) as Record<string, unknown>
    const current = extractMicrocurricularTemplate(inst.settings)
    const next: MicrocurricularTemplateConfig = {
      topHeaderColor: dto.topHeaderColor ?? current.topHeaderColor,
      topHeaderTextColor: dto.topHeaderTextColor ?? current.topHeaderTextColor,
      headerColor: dto.headerColor ?? current.headerColor,
      headerTextColor: dto.headerTextColor ?? current.headerTextColor,
      headerColor2: dto.headerColor2 ?? current.headerColor2,
      headerColor2TextColor: dto.headerColor2TextColor ?? current.headerColor2TextColor,
      watermarkEnabled: dto.watermarkEnabled ?? current.watermarkEnabled,
      watermarkOpacity: dto.watermarkOpacity ?? current.watermarkOpacity,
      watermarkScope: dto.watermarkScope ?? current.watermarkScope,
      phaseLabels: { ...current.phaseLabels, ...(dto.phaseLabels ?? {}) },
      saberesOrder: dto.saberesOrder ?? current.saberesOrder,
      weekLayout: dto.weekLayout ?? current.weekLayout,
      sectionOrder: dto.sectionOrder ?? current.sectionOrder,
      hiddenSections: dto.hiddenSections ?? current.hiddenSections,
      // dto.headerBannerUrl puede venir explícitamente `null` para QUITAR el
      // banner — por eso se distingue de "no vino en el body" con `!== undefined`
      // (a diferencia de los demás campos, que nunca necesitan volver a null).
      headerBannerUrl: dto.headerBannerUrl !== undefined ? dto.headerBannerUrl : current.headerBannerUrl,
    }

    const updated = await prisma.institution.update({
      where: { id: institutionId },
      data: {
        settings: {
          ...currentSettings,
          documentTemplates: { ...currentTemplates, microcurricular: next },
        } as unknown as Prisma.InputJsonValue,
      },
      select: { settings: true },
    })
    return extractMicrocurricularTemplate(updated.settings)
  }

  async getAiConfig(institutionId: string): Promise<AiConfig> {
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { settings: true },
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')
    return extractAiConfig(inst.settings)
  }

  async updateAiConfig(institutionId: string, dto: UpdateAiConfigDto): Promise<AiConfig> {
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { settings: true },
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')

    const currentSettings = (inst.settings ?? {}) as Record<string, unknown>
    const current = extractAiConfig(inst.settings)
    const next: AiConfig = {
      enabled: dto.enabled ?? current.enabled,
      model: dto.model ?? current.model,
      monthlyTokenCap: dto.monthlyTokenCap ?? current.monthlyTokenCap,
      dailyTokenCap: dto.dailyTokenCap ?? current.dailyTokenCap,
    }

    const updated = await prisma.institution.update({
      where: { id: institutionId },
      data: { settings: { ...currentSettings, aiConfig: next } as unknown as Prisma.InputJsonValue },
      select: { settings: true },
    })
    return extractAiConfig(updated.settings)
  }

  async getPlanningModel(institutionId: string): Promise<PlanningModel> {
    const inst = await prisma.institution.findUnique({ where: { id: institutionId }, select: { settings: true } })
    if (!inst) throw new NotFoundError('Institución no encontrada')
    return extractPlanningModel(inst.settings)
  }

  async updatePlanningModel(institutionId: string, dto: UpdatePlanningModelDto): Promise<PlanningModel> {
    const inst = await prisma.institution.findUnique({ where: { id: institutionId }, select: { settings: true } })
    if (!inst) throw new NotFoundError('Institución no encontrada')

    const currentSettings = (inst.settings ?? {}) as Record<string, unknown>
    const updated = await prisma.institution.update({
      where: { id: institutionId },
      data: { settings: { ...currentSettings, planningModel: dto.planningModel } as unknown as Prisma.InputJsonValue },
      select: { settings: true },
    })
    return extractPlanningModel(updated.settings)
  }

  /** Guarda solo el logoUrl dentro de branding (tras subir el archivo). */
  async setLogoUrl(institutionId: string, logoUrl: string): Promise<string> {
    const inst = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { settings: true },
    })
    if (!inst) throw new NotFoundError('Institución no encontrada')
    const currentSettings = (inst.settings ?? {}) as Record<string, unknown>
    const currentBranding = extractBranding(inst.settings)
    await prisma.institution.update({
      where: { id: institutionId },
      data: {
        settings: {
          ...currentSettings,
          branding: { ...currentBranding, logoUrl },
        } as unknown as Prisma.InputJsonValue,
      },
    })
    return logoUrl
  }
}
