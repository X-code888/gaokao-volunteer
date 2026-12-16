import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessModule } from '../access/access.module';
import { RecommendController } from './recommend.controller';
import { RecommendService } from './recommend.service';

@Module({ imports: [AccessModule], controllers: [RecommendController], providers: [RecommendService, PrismaService], exports: [RecommendService] })
export class RecommendModule {}
