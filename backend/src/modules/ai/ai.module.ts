import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessModule } from '../access/access.module';
import { RedeemCodeModule } from '../redeem-code/redeem-code.module';
import { RecommendModule } from '../recommend/recommend.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AiProviderFactory } from './providers';
import { CandidatePoolService } from './services/candidate-pool.service';
import { DataEnrichmentService } from './services/data-enrichment.service';
import { AiSchedulerService } from './services/ai-scheduler.service';
import { ExpertVolunteerPlannerService } from './services/expert-volunteer-planner.service';
import { QualityGateService } from './services/quality-gate.service';
import { VolunteerTableService } from './services/volunteer-table.service';

@Module({
  imports: [RecommendModule, AccessModule, RedeemCodeModule],
  controllers: [AiController],
  providers: [AiService, AiProviderFactory, AiSchedulerService, DataEnrichmentService, VolunteerTableService, CandidatePoolService, ExpertVolunteerPlannerService, QualityGateService, PrismaService],
  exports: [AiService, CandidatePoolService],
})
export class AiModule {}
