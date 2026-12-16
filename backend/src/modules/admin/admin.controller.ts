import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminIpGuard } from '../../common/guards/admin-ip.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, type JwtPayload } from '../../common/decorators/current-user.decorator';
import { AdminLoginDto } from './dto/admin-login.dto';
import { ConfirmRefundDto, CorrectScoreProfileDto, ManualConfirmPaymentDto, RecordSupportResultDto, RefundPaymentDto } from '../payment/dto/admin-payment.dto';
import { AdminService } from './admin.service';
import { GenerateRedeemCodesDto, GrantFreeAccessDto, ManualLedgerEntryDto, ReviewRebateDto, RevokeRedeemCodeDto, UpdateGlobalPricingDto, UpdateRedeemCodeQuotaDto, UpsertAgentDto } from './dto/admin-agent.dto';

@Controller('api/admin')
@UseGuards(AdminIpGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}
  @Post('login') async login(@Body() dto: AdminLoginDto) { const data = await this.adminService.adminLogin(dto.phone, dto.password); return { code: 0, message: 'success', data }; }
  @Post('agent-login') async agentLogin(@Body() dto: AdminLoginDto) { const data = await this.adminService.agentLogin(dto.phone, dto.password); return { code: 0, message: 'success', data }; }

  @Get('dashboard') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async dashboard() { const data = await this.adminService.dashboard(); return { code: 0, message: 'success', data }; }
  @Get('pricing') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async getPricing() { const data = await this.adminService.getPricing(); return { code: 0, message: 'success', data }; }
  @Post('pricing') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async updatePricing(@CurrentUser() user: JwtPayload, @Body() dto: UpdateGlobalPricingDto) { const data = await this.adminService.updatePricing(user.id, dto); return { code: 0, message: 'saved', data }; }
  @Get('agents') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async listAgents() { const data = await this.adminService.listAgents(); return { code: 0, message: 'success', data }; }
  @Get('agents/:code/detail') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async getAgentDetail(@Param('code') code: string) { const data = await this.adminService.getAgentDetail(code); return { code: 0, message: 'success', data }; }
  @Post('agents') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async upsertAgent(@CurrentUser() user: JwtPayload, @Body() dto: UpsertAgentDto) { const data = await this.adminService.upsertAgent(user.id, dto); return { code: 0, message: 'saved', data }; }
  @Get('orders') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async listOrders() { const data = await this.adminService.listOrders(); return { code: 0, message: 'success', data }; }
  @Get('orders/:orderNo') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async getOrder(@Param('orderNo') orderNo: string) { const data = await this.adminService.getOrder(orderNo); return { code: 0, message: 'success', data }; }
  @Post('orders/:orderNo/manual-confirm') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async manualConfirm(@CurrentUser() user: JwtPayload, @Param('orderNo') orderNo: string, @Body() dto: ManualConfirmPaymentDto) { const data = await this.adminService.manualConfirmPayment(user.id, orderNo, dto); return { code: 0, message: 'confirmed', data }; }
  @Post('orders/:orderNo/refund') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async requestRefund(@CurrentUser() user: JwtPayload, @Param('orderNo') orderNo: string, @Body() dto: RefundPaymentDto) { const data = await this.adminService.requestRefund(user.id, orderNo, dto); return { code: 0, message: 'refund_requested', data }; }
  @Post('orders/:orderNo/refunds/:refundNo/confirm-success') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async confirmRefund(@CurrentUser() user: JwtPayload, @Param('orderNo') orderNo: string, @Param('refundNo') refundNo: string, @Body() dto: ConfirmRefundDto) { const data = await this.adminService.confirmRefund(user.id, orderNo, refundNo, dto); return { code: 0, message: 'refund_confirmed', data }; }
  @Post('orders/:orderNo/correct-score-profile') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async correctScore(@CurrentUser() user: JwtPayload, @Param('orderNo') orderNo: string, @Body() dto: CorrectScoreProfileDto) { const data = await this.adminService.correctScoreProfile(user.id, orderNo, dto); return { code: 0, message: 'corrected', data }; }
  @Post('orders/:orderNo/support-result') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async recordSupportResult(@CurrentUser() user: JwtPayload, @Param('orderNo') orderNo: string, @Body() dto: RecordSupportResultDto) { const data = await this.adminService.recordSupportResult(user.id, orderNo, dto); return { code: 0, message: 'recorded', data }; }
  @Post('access/free') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async grantFreeAccess(@CurrentUser() user: JwtPayload, @Body() dto: GrantFreeAccessDto) { const data = await this.adminService.grantFreeAccess(user.id, dto); return { code: 0, message: 'granted', data }; }
  @Get('redeem-codes') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async listRedeemCodes() { const data = await this.adminService.listRedeemCodes(); return { code: 0, message: 'success', data }; }
  @Post('redeem-codes/generate') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async generateRedeemCodes(@CurrentUser() user: JwtPayload, @Body() dto: GenerateRedeemCodesDto) { const data = await this.adminService.generateRedeemCodes(user.id, dto); return { code: 0, message: 'generated', data }; }
  @Post('redeem-codes/:id/volunteer-table-quota') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async updateRedeemCodeQuota(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() dto: UpdateRedeemCodeQuotaDto) { const data = await this.adminService.updateRedeemCodeQuota(user.id, Number(id), dto); return { code: 0, message: 'saved', data }; }
  @Post('redeem-code-batches/:batchId/volunteer-table-quota') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async updateRedeemCodeBatchQuota(@CurrentUser() user: JwtPayload, @Param('batchId') batchId: string, @Body() dto: UpdateRedeemCodeQuotaDto) { const data = await this.adminService.updateRedeemCodeBatchQuota(user.id, batchId, dto); return { code: 0, message: 'saved', data }; }
  @Post('redeem-codes/:id/revoke') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async revokeRedeemCode(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() dto: RevokeRedeemCodeDto) { const data = await this.adminService.revokeRedeemCode(user.id, Number(id), dto); return { code: 0, message: 'revoked', data }; }
  @Get('rebates') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async listRebates() { const data = await this.adminService.listRebates(); return { code: 0, message: 'success', data }; }
  @Post('rebates/:publicId/review') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async reviewRebate(@CurrentUser() user: JwtPayload, @Param('publicId') publicId: string, @Body() dto: ReviewRebateDto) { const data = await this.adminService.reviewRebate(user.id, publicId, dto); return { code: 0, message: 'updated', data }; }
  @Get('finance/ledger') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async ledger(@Query() query: any) { const data = await this.adminService.ledger(query); return { code: 0, message: 'success', data }; }
  @Post('finance/ledger/manual') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async manualLedger(@CurrentUser() user: JwtPayload, @Body() dto: ManualLedgerEntryDto) { const data = await this.adminService.createManualLedgerEntry(user.id, dto); return { code: 0, message: 'saved', data }; }
  @Get('finance/stats') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('admin') async financeStats() { const data = await this.adminService.financeStats(); return { code: 0, message: 'success', data }; }
}
