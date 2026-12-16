import { Body, Controller, Get, Headers, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, type JwtPayload } from '../../common/decorators/current-user.decorator';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentService } from './payment.service';

@Controller('api/payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}
  @Post('orders') @UseGuards(JwtAuthGuard) async createOrder(@CurrentUser() user: JwtPayload, @Body() dto: CreatePaymentDto) { const data = await this.paymentService.createOrder(user.id, dto); return { code: 0, message: 'created', data }; }
  @Get('orders') @UseGuards(JwtAuthGuard) async listOrders(@CurrentUser() user: JwtPayload) { const data = await this.paymentService.listOrdersForUser(user.id); return { code: 0, message: 'success', data }; }
  @Get('orders/:orderNo') @UseGuards(JwtAuthGuard) async getOrder(@CurrentUser() user: JwtPayload, @Param('orderNo') orderNo: string) { const data = await this.paymentService.getOrderForUser(user.id, orderNo); return { code: 0, message: 'success', data }; }
  @Post('notify/:provider') async notify(@Param('provider') provider: string, @Body() body: unknown, @Headers() headers: Record<string, unknown>) { const result = await this.paymentService.handleNotify(provider, body, headers); return result.ok ? 'success' : 'fail'; }
  @Get('return') async paymentReturn(@Req() req: any) { return { code: 0, message: 'Payment return does not grant access. Wait for signed notify or admin confirmation.', data: { query: req?.query ?? {} } }; }
}
