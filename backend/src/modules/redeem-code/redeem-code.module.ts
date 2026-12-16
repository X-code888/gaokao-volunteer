import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ScoreProfileModule } from '../score-profile/score-profile.module';
import { RedeemCodeController } from './redeem-code.controller';
import { RedeemCodeService } from './redeem-code.service';

@Module({
  imports: [ScoreProfileModule],
  controllers: [RedeemCodeController],
  providers: [RedeemCodeService, PrismaService],
  exports: [RedeemCodeService],
})
export class RedeemCodeModule {}
