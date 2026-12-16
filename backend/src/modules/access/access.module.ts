import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ScoreProfileModule } from '../score-profile/score-profile.module';
import { AccessService } from './access.service';
import { ScoreAccessGuard } from './score-access.guard';

@Module({ imports: [ScoreProfileModule], providers: [AccessService, ScoreAccessGuard, PrismaService], exports: [AccessService, ScoreAccessGuard] })
export class AccessModule {}
