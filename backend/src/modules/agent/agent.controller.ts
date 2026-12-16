import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, type JwtPayload } from '../../common/decorators/current-user.decorator';
import { AgentService } from './agent.service';
import { CreateCustomerPriceDto, UpdateAgentPageDto } from './dto/update-agent-page.dto';

@Controller()
export class AgentController {
  constructor(private readonly agentService: AgentService) {}
  @Get('api/agent-page/:agentCode') async publicPage(@Param('agentCode') agentCode: string, @Req() req: any) { const data = await this.agentService.getPublicPage(agentCode, { userId: req?.user?.id, ip: this.getClientIp(req), userAgent: req?.headers?.['user-agent'], referer: req?.headers?.referer }); return { code: 0, message: 'success', data }; }
  @Get('api/agent/me') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('agent') async dashboard(@CurrentUser() user: JwtPayload) { const data = await this.agentService.getDashboard(user.id); return { code: 0, message: 'success', data }; }
  @Put('api/agent/page') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('agent') async updatePage(@CurrentUser() user: JwtPayload, @Body() dto: UpdateAgentPageDto) { const data = await this.agentService.updateMyPage(user.id, dto); return { code: 0, message: 'updated', data }; }
  @Post('api/agent/customer-prices') @UseGuards(JwtAuthGuard, RolesGuard) @Roles('agent') async createCustomerPrice(@CurrentUser() user: JwtPayload, @Body() dto: CreateCustomerPriceDto) { const data = await this.agentService.createCustomerPrice(user.id, dto); return { code: 0, message: 'created', data }; }
  private getClientIp(req: any): string { const forwarded = req?.headers?.['x-forwarded-for']; if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim(); return req?.ip || req?.socket?.remoteAddress || 'unknown'; }
}
