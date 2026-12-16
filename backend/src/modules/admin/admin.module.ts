import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FinanceModule } from '../finance/finance.module';
import { PaymentModule } from '../payment/payment.module';
import { RedeemCodeModule } from '../redeem-code/redeem-code.module';
import { UserModule } from '../user/user.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({ imports: [PaymentModule, UserModule, FinanceModule, RedeemCodeModule], controllers: [AdminController], providers: [AdminService, PrismaService] })
export class AdminModule {}
