import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';

@Module({ controllers: [AgentController], providers: [AgentService, PrismaService], exports: [AgentService] })
export class AgentModule {}
