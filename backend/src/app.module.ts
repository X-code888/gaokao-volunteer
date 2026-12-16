import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from './common/common.module';
import { PrismaModule } from './prisma/prisma.module';
import { AccessModule } from './modules/access/access.module';
import { AdminModule } from './modules/admin/admin.module';
import { AgentModule } from './modules/agent/agent.module';
import { AiModule } from './modules/ai/ai.module';
import { CollegeModule } from './modules/college/college.module';
import { ExportModule } from './modules/export/export.module';
import { FinanceModule } from './modules/finance/finance.module';
import { MajorModule } from './modules/major/major.module';
import { PaymentModule } from './modules/payment/payment.module';
import { RecommendModule } from './modules/recommend/recommend.module';
import { RedeemCodeModule } from './modules/redeem-code/redeem-code.module';
import { ScoreProfileModule } from './modules/score-profile/score-profile.module';
import { TestModule } from './modules/test/test.module';
import { UserModule } from './modules/user/user.module';

// Data import/provider modules stay unmounted in production until admin-only
// controls and operation verification are added to every write endpoint.
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    CommonModule,
    PrismaModule,
    UserModule,
    ScoreProfileModule,
    AccessModule,
    FinanceModule,
    PaymentModule,
    AgentModule,
    AdminModule,
    RecommendModule,
    RedeemCodeModule,
    AiModule,
    CollegeModule,
    MajorModule,
    TestModule,
    ExportModule,
  ],
})
export class AppModule {}
