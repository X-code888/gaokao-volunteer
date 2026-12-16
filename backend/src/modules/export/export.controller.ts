import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Logger,
  Param,
  ParseIntPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ScoreAccessGuard } from '../access/score-access.guard';
import { ExportService } from './export.service';

@Controller('api/export')
export class ExportController {
  private readonly logger = new Logger(ExportController.name);

  constructor(private readonly exportService: ExportService) {}

  @Get('report/:reportId')
  @UseGuards(JwtAuthGuard)
  async downloadReport(
    @Param('reportId', ParseIntPipe) reportId: number,
    @CurrentUser() user: JwtPayload,
    @Res() res: Response,
  ) {
    this.logger.log(`download AI report PDF: reportId=${reportId}, userId=${user.id}`);

    try {
      const pdfBuffer = await this.exportService.generateReportPDFForUser(user.id, reportId);

      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename=expert-report-${reportId}.pdf`,
        'Content-Length': pdfBuffer.length,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      });

      res.end(pdfBuffer);
    } catch (error) {
      this.logger.error(`failed to generate AI report PDF: ${error}`);
      if (error instanceof HttpException) throw error;
      throw new HttpException('??PDF????????', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  @Post('recommend')
  @UseGuards(JwtAuthGuard, ScoreAccessGuard)
  async downloadRecommend(
    @CurrentUser() user: JwtPayload,
    @Body()
    body: {
      province: string;
      subjectType: string;
      rank: number;
      score?: number;
      subjectScores?: Record<string, number>;
      selectedSubjects?: string[];
      userSubjects?: string[];
      rush: any[];
      stable: any[];
      safe: any[];
    },
    @Res() res: Response,
  ) {
    this.logger.log(`download recommend PDF: userId=${user.id}`);

    try {
      const pdfBuffer = await this.exportService.generateRecommendPDF(user.id, body);
      const timestamp = Date.now();
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename=recommend-${timestamp}.pdf`,
        'Content-Length': pdfBuffer.length,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      });

      res.end(pdfBuffer);
    } catch (error) {
      this.logger.error(`failed to generate recommend PDF: ${error}`);
      if (error instanceof HttpException) throw error;
      throw new HttpException('??PDF????????', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  @Get('holland')
  @UseGuards(JwtAuthGuard)
  async downloadHolland(
    @CurrentUser() user: JwtPayload,
    @Res() res: Response,
  ) {
    this.logger.log(`download Holland PDF: userId=${user.id}`);

    try {
      const pdfBuffer = await this.exportService.generateHollandPDF(user.id);

      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename=holland-report.pdf',
        'Content-Length': pdfBuffer.length,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      });

      res.end(pdfBuffer);
    } catch (error) {
      this.logger.error(`failed to generate Holland PDF: ${error}`);
      if (error instanceof HttpException) throw error;
      throw new HttpException('??PDF????????', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
