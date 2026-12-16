import { Controller, Post, Get, Put, Body, Param, Query, Sse, Logger, UseGuards, Req, ParseIntPipe, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { AiService } from './ai.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ExpertReportDto, VolunteerTableSupplementDto } from './dto/expert-report.dto';
import { ExpertChatDto } from './dto/expert-chat.dto';
import { SaveVolunteerTableDto } from './dto/save-volunteer-table.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ScoreAccessGuard } from '../access/score-access.guard';
import { AccessService } from '../access/access.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../../common/decorators/current-user.decorator';
import { Observable, Subscriber } from 'rxjs';
import { normalizeSubjectScores, sumSubjectScores } from './prompts/prompt-builder';
import { normalizeAdmissionCategory } from '../../common/utils/admission-category';
import { normalizeBatchCategory, normalizeUserGender } from '../../common/utils/batch-context';

@UseGuards(JwtAuthGuard)
@Controller('api/ai')
export class AiController {
  private readonly logger = new Logger(AiController.name);

  constructor(
    private readonly aiService: AiService,
    private readonly prisma: PrismaService,
    private readonly accessService: AccessService,
  ) {}

  private createSseSubscriber(req: any) {
    const res = req.res;
    if (!res) return null;
    const controller = new AbortController();
    const abort = () => controller.abort();
    req.on?.('close', abort);
    res.on?.('close', abort);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    return {
      signal: controller.signal,
      subscriber: {
        next: (data: string) => {
          if (!res.writableEnded) res.write(`data: ${data}\n\n`);
        },
        complete: () => {
          req.off?.('close', abort);
          res.off?.('close', abort);
          if (!res.writableEnded) res.end();
        },
      },
    };
  }

  private toFiniteNumber(value: unknown): number | undefined {
    const numericValue = Number(value);
    return Number.isFinite(numericValue) ? numericValue : undefined;
  }

  private compactString(value: unknown, maxLength = 300): string | undefined {
    const text = String(value ?? '').trim();
    if (!text) return undefined;
    return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
  }

  private uniqueStrings(values: unknown, maxItems = 30): string[] {
    if (!Array.isArray(values)) return [];
    const result: string[] = [];
    const seen = new Set<string>();
    for (const value of values) {
      const text = String(value ?? '').trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      result.push(text);
      if (result.length >= maxItems) break;
    }
    return result;
  }

  private normalizeMajorDetails(values: unknown, maxItems = 30) {
    if (!Array.isArray(values)) return undefined;
    const result: Array<Record<string, unknown>> = [];
    const seen = new Set<string>();
    for (const value of values) {
      const item = value && typeof value === 'object' ? value as Record<string, unknown> : null;
      const majorName = this.compactString(item?.majorName, 80);
      if (!item || !majorName || seen.has(majorName)) continue;
      seen.add(majorName);
      result.push({
        majorName,
        majorId: this.toFiniteNumber(item.majorId),
        majorDesc: this.compactString(item.majorDesc, 300),
        majorCategory: this.compactString(item.majorCategory, 80),
        majorDegree: this.compactString(item.majorDegree, 80),
        averageSalary: this.toFiniteNumber(item.averageSalary),
        employmentRate: this.toFiniteNumber(item.employmentRate),
      });
      if (result.length >= maxItems) break;
    }
    return result.length ? result : undefined;
  }

  private async hydrateExpertChatDto(user: JwtPayload, dto: ExpertChatDto) {
    const hollandResult = await this.prisma.hollandResult.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    if (hollandResult) {
      dto.hollandCode = hollandResult.code;
      dto.hollandScores = hollandResult.scores as Record<string, number>;
    }
    if (dto.context) this.normalizeExamScores(dto.context);
    dto.subjectScores = normalizeSubjectScores(dto.subjectScores || dto.context?.subjectScores);
  }

  private storageSubjectType(value: unknown): string {
    const text = String(value ?? '').trim();
    return text || '未提供';
  }

  private normalizeExamScores<T extends { score?: number; subjectScores?: Record<string, number> }>(dto: T): T {
    const subjectScores = normalizeSubjectScores(dto.subjectScores);
    dto.subjectScores = subjectScores;
    const total = sumSubjectScores(subjectScores);
    if (total && (!dto.score || dto.score !== total)) {
      dto.score = total;
    }
    return dto;
  }

  private normalizeVolunteerTableForStorage(dto: SaveVolunteerTableDto) {
    const table = dto.volunteerTable || {};
    const rawEntries = Array.isArray(table.entries) ? table.entries : [];
    if (!rawEntries.length) {
      throw new BadRequestException('志愿表为空，无法保存');
    }

    const entries = rawEntries.map((entry: any, index: number) => ({
      order: this.toFiniteNumber(entry?.order) ?? index + 1,
      type: ['冲', '稳', '保'].includes(entry?.type) ? entry.type : '稳',
      collegeName: String(entry?.collegeName ?? '').trim(),
      majorGroup: this.compactString(entry?.majorGroup, 80),
      groupName: this.compactString(entry?.groupName, 120),
      rawBatchName: this.compactString(entry?.rawBatchName, 100),
      batchCategory: this.compactString(entry?.batchCategory, 20) || normalizeBatchCategory(dto.batchCategory, 'regular'),
      genderRequirement: this.compactString(entry?.genderRequirement, 20),
      majors: this.uniqueStrings(entry?.majors, 6),
      allGroupMajors: this.uniqueStrings(entry?.allGroupMajors, 30),
      majorDetails: this.normalizeMajorDetails(entry?.majorDetails, 30),
      adjustment: typeof entry?.adjustment === 'boolean' ? entry.adjustment : null,
      avgRank: this.toFiniteNumber(entry?.avgRank) ?? 0,
      avgScore: this.toFiniteNumber(entry?.avgScore) ?? 0,
      admissionProbability: this.toFiniteNumber(entry?.admissionProbability),
      strictestAdmissionProbability: this.toFiniteNumber(entry?.strictestAdmissionProbability),
      collegeCity: this.compactString(entry?.collegeCity, 40),
      collegeLevel: this.compactString(entry?.collegeLevel, 40),
      collegeNature: this.compactString(entry?.collegeNature, 40),
      is985: Boolean(entry?.is985),
      is211: Boolean(entry?.is211),
      isDoubleFirstClass: Boolean(entry?.isDoubleFirstClass),
      majorCategory: this.compactString(entry?.majorCategory, 60),
      majorDegree: this.compactString(entry?.majorDegree, 60),
      averageSalary: this.toFiniteNumber(entry?.averageSalary),
      employmentRate: this.toFiniteNumber(entry?.employmentRate),
      postgradRate: this.toFiniteNumber(entry?.postgradRate),
      collegeDesc: this.compactString(entry?.collegeDesc, 300),
      majorDesc: this.compactString(entry?.majorDesc, 300),
      source: this.compactString(entry?.source, 80),
      selectionBasis: entry?.selectionBasis,
      decision: this.compactString(entry?.decision, 500),
      riskWarnings: this.uniqueStrings(entry?.riskWarnings, 12),
      selectedByUser: typeof entry?.selectedByUser === 'boolean' ? entry.selectedByUser : undefined,
      refillSource: this.compactString(entry?.refillSource, 80),
      refillReason: this.compactString(entry?.refillReason, 300),
      relaxationUsed: this.compactString(entry?.relaxationUsed, 500),
      refillWarning: this.compactString(entry?.refillWarning, 500),
    }));

    const policy = table.policy || {};
    const allocation = table.allocation || {};
    const completion = table.completion;

    const normalized = this.aiService.normalizeVolunteerTableCompletion({
      province: String(table.province || dto.province || ''),
      admissionCategory: normalizeAdmissionCategory(table.admissionCategory || dto.admissionCategory, table.subjectType || dto.subjectType || ''),
      applicationLevel: String(table.applicationLevel || dto.applicationLevel || '本科'),
      batchCategory: normalizeBatchCategory(table.batchCategory || dto.batchCategory, 'regular'),
      gender: normalizeUserGender(table.gender || dto.gender) || null,
      subjectType: this.storageSubjectType(table.subjectType || dto.subjectType),
      userRank: this.toFiniteNumber(table.userRank) ?? dto.rank,
      userScore: this.toFiniteNumber(table.userScore ?? dto.score),
      subjectScores: normalizeSubjectScores(table.subjectScores || dto.subjectScores),
      policy: {
        mode: String(policy.mode || ''),
        examMode: String(policy.examMode || ''),
        volunteers: this.toFiniteNumber(policy.volunteers) ?? entries.length,
        majorsPerVolunteer: this.toFiniteNumber(policy.majorsPerVolunteer) ?? 1,
        adjustment: Boolean(policy.adjustment),
      },
      allocation: {
        rush: this.toFiniteNumber(allocation.rush) ?? entries.filter((entry: { type: string }) => entry.type === '冲').length,
        stable: this.toFiniteNumber(allocation.stable) ?? entries.filter((entry: { type: string }) => entry.type === '稳').length,
        safe: this.toFiniteNumber(allocation.safe) ?? entries.filter((entry: { type: string }) => entry.type === '保').length,
        total: this.toFiniteNumber(allocation.total) ?? entries.length,
      },
      entries,
      warnings: this.uniqueStrings(table.warnings, 20),
      summary: this.compactString(table.summary, 1200) || '',
      completion: completion ? {
        required: this.toFiniteNumber(completion.required) ?? entries.length,
        actual: this.toFiniteNumber(completion.actual) ?? entries.length,
        missing: this.toFiniteNumber(completion.missing) ?? 0,
        missingByType: {
          rush: this.toFiniteNumber(completion.missingByType?.rush) ?? 0,
          stable: this.toFiniteNumber(completion.missingByType?.stable) ?? 0,
          safe: this.toFiniteNumber(completion.missingByType?.safe) ?? 0,
        },
        inputOptions: this.toFiniteNumber(completion.inputOptions),
        uniqueCandidates: this.toFiniteNumber(completion.uniqueCandidates),
        rejectedCount: this.toFiniteNumber(completion.rejectedCount),
        blockedReasons: this.uniqueStrings(completion.blockedReasons, 30),
        analyzedOptionKeys: this.uniqueStrings(completion.analyzedOptionKeys, 300),
        rejectedOptionKeys: this.uniqueStrings(completion.rejectedOptionKeys, 300),
      } : undefined,
    }, String(table.province || dto.province || ''));

    return {
      ...normalized,
      manualEdited: Boolean(table.manualEdited),
      saveStatus: table.manualEdited ? 'manual-review' : 'ready',
      fixedIssues: Array.isArray(table.fixedIssues) ? table.fixedIssues.slice(0, 50) : undefined,
      bucketFallbacks: Array.isArray(table.bucketFallbacks) ? table.bucketFallbacks.slice(0, 50) : undefined,
      qualityGate: this.aiService.evaluateVolunteerTableQuality(normalized, Boolean(table.manualEdited)),
    };
  }

  /**
   * POST /api/ai/expert-report
   * 生成AI专家报告
   */
  @Post('expert-report')
  @UseGuards(JwtAuthGuard, ScoreAccessGuard)
  async generateReport(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ExpertReportDto,
    @Req() req: any,
  ) {
    this.normalizeExamScores(dto);
    this.logger.log(`收到报告生成请求: userId=${user.id}, reportMode=${dto.reportMode}, province=${dto.province}, subjectType=${dto.subjectType}, rank=${dto.rank}`);

    // 查询用户的霍兰德测试结果
    const hollandResult = await this.prisma.hollandResult.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    if (hollandResult) {
      dto.hollandCode = hollandResult.code;
      dto.hollandScores = hollandResult.scores as Record<string, number>;
    }

    const result = await this.aiService.generateExpertReport(dto, user.id, req?.scoreAccess?.scoreProfileId, req?.scoreAccess);

    return {
      code: 0,
      message: 'success',
      data: result,
    };
  }

  /**
   * POST /api/ai/expert-report-stream
   * 流式生成AI专家报告（SSE）
   */
  @Post('expert-report-stream')
  @UseGuards(JwtAuthGuard, ScoreAccessGuard)
  async generateReportStream(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ExpertReportDto,
    @Req() req: any,
  ) {
    this.logger.log(`收到流式报告生成请求: userId=${user.id}, reportMode=${dto.reportMode}`);
    this.normalizeExamScores(dto);

    // 查询用户的霍兰德测试结果
    const hollandResult = await this.prisma.hollandResult.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    if (hollandResult) {
      dto.hollandCode = hollandResult.code;
      dto.hollandScores = hollandResult.scores as Record<string, number>;
    }

    const stream = this.createSseSubscriber(req);
    if (!stream) {
      return { code: 500, message: 'Unable to create SSE response' };
    }

    await this.aiService.generateReportStream(dto, stream.subscriber, user.id, req?.scoreAccess?.scoreProfileId, stream.signal, req?.scoreAccess);
  }

  @Post('volunteer-table/supplement-stream')
  @UseGuards(JwtAuthGuard, ScoreAccessGuard)
  async supplementVolunteerTableStream(
    @CurrentUser() user: JwtPayload,
    @Body() dto: VolunteerTableSupplementDto,
    @Req() req: any,
  ) {
    this.logger.log(`收到志愿表补充请求: userId=${user.id}, entries=${dto.currentVolunteerTable?.entries?.length ?? 0}`);
    this.normalizeExamScores(dto);

    const hollandResult = await this.prisma.hollandResult.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    if (hollandResult) {
      dto.hollandCode = hollandResult.code;
      dto.hollandScores = hollandResult.scores as Record<string, number>;
    }

    const stream = this.createSseSubscriber(req);
    if (!stream) return { code: 500, message: 'Unable to create SSE response' };

    await this.aiService.supplementVolunteerTableStream(dto, stream.subscriber, user.id);
  }

  /**
   * POST /api/ai/save-volunteer-table
   * 保存用户编辑后的志愿表
   */
  @Post('save-volunteer-table')
  @UseGuards(JwtAuthGuard, ScoreAccessGuard)
  async saveVolunteerTable(
    @CurrentUser() user: JwtPayload,
    @Body() dto: SaveVolunteerTableDto,
    @Req() req: any,
  ) {
    this.logger.log(`保存志愿表: userId=${user.id}, province=${dto.province}, entries=${dto.volunteerTable?.entries?.length ?? 0}`);
    this.normalizeExamScores(dto);
    const volunteerTable = this.normalizeVolunteerTableForStorage(dto);

    // 保存到 AiReport 表，reportContent 存储 JSON 格式的志愿表
    const report = await this.prisma.aiReport.create({
      data: {
        userId: user.id,
        scoreProfileId: req?.scoreAccess?.scoreProfileId ?? null,
        province: dto.province,
        admissionCategory: normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType || ''),
        subjectType: this.storageSubjectType(dto.subjectType),
        applicationLevel: dto.applicationLevel || '本科',
        batchCategory: normalizeBatchCategory(dto.batchCategory, 'regular'),
        gender: normalizeUserGender(dto.gender) || null,
        rank: dto.rank,
        score: dto.score,
        subjectScores: dto.subjectScores as any,
        reportContent: JSON.stringify({
          type: 'volunteer-table',
          volunteerTable,
          reportMarkdown: dto.reportMarkdown || null,
          reportSections: dto.reportSections || null,
          reportSnapshotSavedAt: dto.reportSnapshotSavedAt || null,
        }),
      },
    });

    return {
      code: 0,
      message: 'success',
      data: { id: report.id, savedAt: report.createdAt.toISOString() },
    };
  }

  /**
   * POST /api/ai/expert-chat
   * AI专家对话（非流式）
   */
  @Post('expert-chat')
  @UseGuards(JwtAuthGuard)
  async expertChat(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ExpertChatDto,
  ) {
    this.logger.log(
      `Chat request: userId=${user.id}, messageLength=${dto.message?.length ?? 0}, ` +
      `reportContentLength=${dto.reportContent?.length ?? 0}, recommendations=${dto.recommendations?.length ?? 0}`,
    );

    await this.accessService.assertAiExpertAccess(user, dto.context || dto);
    await this.hydrateExpertChatDto(user, dto);
    const result = await this.aiService.expertChat(dto, user.id);

    return {
      code: 0,
      message: 'success',
      data: result,
    };
  }

  @Post('expert-chat-stream')
  @UseGuards(JwtAuthGuard)
  async expertChatStream(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ExpertChatDto,
    @Req() req: any,
  ) {
    this.logger.log(
      `Chat stream request: userId=${user.id}, messageLength=${dto.message?.length ?? 0}, ` +
      `reportContentLength=${dto.reportContent?.length ?? 0}, recommendations=${dto.recommendations?.length ?? 0}`,
    );

    await this.accessService.assertAiExpertAccess(user, dto.context || dto);
    await this.hydrateExpertChatDto(user, dto);
    const stream = this.createSseSubscriber(req);
    if (!stream) return { code: 500, message: 'Unable to create SSE response' };

    await this.aiService.expertChatStream(dto, stream.subscriber, user.id, stream.signal);
  }

  /**
   * GET /api/ai/volunteer-tables
   * 获取用户志愿表列表
   */
  @Get('volunteer-tables')
  @UseGuards(JwtAuthGuard)
  async getVolunteerTables(@CurrentUser() user: JwtPayload) {
    this.logger.log(`获取志愿表列表: userId=${user.id}`);

    const reports = await this.prisma.aiReport.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    // 过滤出志愿表类型并提取摘要信息
    const tables = reports
      .map((r) => {
        let parsed: any = null;
        try {
          parsed = JSON.parse(r.reportContent);
        } catch {
          return null;
        }
        if (parsed?.type !== 'volunteer-table') return null;
        const entries = parsed.volunteerTable?.entries || [];
        return {
          id: r.id,
          createdAt: r.createdAt,
          province: r.province,
          admissionCategory: parsed.volunteerTable?.admissionCategory || '普通类',
          subjectType: r.subjectType,
          rank: r.rank,
          score: r.score,
          subjectScores: normalizeSubjectScores((r as any).subjectScores),
          entriesCount: entries.length,
        };
      })
      .filter(Boolean);

    return {
      code: 0,
      message: 'success',
      data: tables,
    };
  }

  /**
   * GET /api/ai/volunteer-table/:id
   * 获取单个志愿表详情
   */
  @Get('volunteer-table/:id')
  @UseGuards(JwtAuthGuard)
  async getVolunteerTable(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    this.logger.log(`获取志愿表详情: userId=${user.id}, id=${id}`);

    const report = await this.prisma.aiReport.findFirst({ where: { id, userId: user.id } });

    if (!report) {
      throw new NotFoundException('志愿表不存在');
    }

    if (report.userId !== user.id) {
      throw new ForbiddenException('无权访问该志愿表');
    }

    let parsed: any = null;
    try {
      parsed = JSON.parse(report.reportContent);
    } catch {
      throw new NotFoundException('志愿表数据解析失败');
    }

    return {
      code: 0,
      message: 'success',
      data: {
        id: report.id,
        createdAt: report.createdAt,
        province: report.province,
        admissionCategory: parsed.volunteerTable?.admissionCategory || '普通类',
        subjectType: report.subjectType,
        rank: report.rank,
        score: report.score,
        subjectScores: normalizeSubjectScores((report as any).subjectScores),
        volunteerTable: parsed.volunteerTable || null,
        reportMarkdown: parsed.reportMarkdown || null,
        reportSections: parsed.reportSections || null,
        reportSnapshotSavedAt: parsed.reportSnapshotSavedAt || null,
      },
    };
  }

  /**
   * PUT /api/ai/volunteer-table/:id
   * 更新志愿表
   */
  @Put('volunteer-table/:id')
  @UseGuards(JwtAuthGuard, ScoreAccessGuard)
  async updateVolunteerTable(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SaveVolunteerTableDto,
  ) {
    this.logger.log(`更新志愿表: userId=${user.id}, id=${id}`);

    const report = await this.prisma.aiReport.findFirst({ where: { id, userId: user.id } });

    if (!report) {
      throw new NotFoundException('志愿表不存在');
    }

    if (report.userId !== user.id) {
      throw new ForbiddenException('无权修改该志愿表');
    }

    this.normalizeExamScores(dto);
    const volunteerTable = this.normalizeVolunteerTableForStorage(dto);

    const updated = await this.prisma.aiReport.update({
      where: { id },
      data: {
        province: dto.province,
        admissionCategory: normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType || ''),
        subjectType: this.storageSubjectType(dto.subjectType),
        applicationLevel: dto.applicationLevel || '本科',
        batchCategory: normalizeBatchCategory(dto.batchCategory, 'regular'),
        gender: normalizeUserGender(dto.gender) || null,
        rank: dto.rank,
        score: dto.score,
        subjectScores: dto.subjectScores as any,
        reportContent: JSON.stringify({
          type: 'volunteer-table',
          volunteerTable,
          reportMarkdown: dto.reportMarkdown || null,
          reportSections: dto.reportSections || null,
          reportSnapshotSavedAt: dto.reportSnapshotSavedAt || null,
        }),
      },
    });

    return {
      code: 0,
      message: 'success',
      data: { id: updated.id, updatedAt: updated.createdAt.toISOString() },
    };
  }

  /**
   * POST /api/ai/volunteer-table/recheck
   * 对当前志愿表重新执行确定性质量门禁，不重新生成、不覆盖用户手动选择
   */
  @Post('volunteer-table/recheck')
  @UseGuards(JwtAuthGuard, ScoreAccessGuard)
  async recheckVolunteerTable(@Body() dto: SaveVolunteerTableDto) {
    this.logger.log(`重新风控志愿表: province=${dto.province}, entries=${dto.volunteerTable?.entries?.length ?? 0}`);
    this.normalizeExamScores(dto);
    const normalized = this.normalizeVolunteerTableForStorage({
      ...dto,
      volunteerTable: {
        ...dto.volunteerTable,
        manualEdited: false,
      },
    });

    return {
      code: 0,
      message: 'success',
      data: {
        volunteerTable: normalized,
        qualityGate: normalized.qualityGate,
      },
    };
  }

  /**
   * GET /api/ai/session-history
   * 获取会话历史
   */
  @Get('session-history')
  async getSessionHistory(@Query('sessionId') sessionId: string) {
    this.logger.log(`获取会话历史: sessionId=${sessionId}`);

    const messages = await this.aiService.getSessionHistory(sessionId);

    return {
      code: 0,
      message: 'success',
      data: messages,
    };
  }
}
