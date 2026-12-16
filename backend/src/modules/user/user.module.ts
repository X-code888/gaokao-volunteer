import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { SmsVerificationService } from './sms-verification.service';

@Module({ controllers: [UserController], providers: [UserService, SmsVerificationService, PrismaService], exports: [UserService] })
export class UserModule {}
