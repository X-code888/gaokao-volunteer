import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ScoreProfileController } from './score-profile.controller';
import { ScoreProfileService } from './score-profile.service';

@Module({ controllers: [ScoreProfileController], providers: [ScoreProfileService, PrismaService], exports: [ScoreProfileService] })
export class ScoreProfileModule {}
