import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FinanceModule } from '../finance/finance.module';
import { ScoreProfileModule } from '../score-profile/score-profile.module';
import { PaymentController } from './payment.controller';
import { PaymentService } from './payment.service';

@Module({ imports: [ScoreProfileModule, FinanceModule], controllers: [PaymentController], providers: [PaymentService, PrismaService], exports: [PaymentService] })
export class PaymentModule {}
