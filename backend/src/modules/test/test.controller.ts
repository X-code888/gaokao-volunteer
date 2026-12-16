import { Controller, Get, Post, Body, UseGuards, Logger, Delete } from '@nestjs/common';
import { TestService } from './test.service';
import { SubmitHollandDto } from './dto/submit-holland.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../../common/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard)
@Controller('api/test')
export class TestController {
  private readonly logger = new Logger(TestController.name);

  constructor(private readonly testService: TestService) {}

  @Get('holland/questions')
  async getHollandQuestions() {
    this.logger.log('获取霍兰德测试题目');

    const questions = await this.testService.getHollandQuestions();

    return {
      code: 0,
      message: 'success',
      data: questions,
    };
  }

  @Post('holland/submit')
  @UseGuards(JwtAuthGuard)
  async submitHolland(
    @CurrentUser() user: JwtPayload,
    @Body() dto: SubmitHollandDto,
  ) {
    this.logger.log(`提交霍兰德测试: userId=${user.id}`);

    const result = await this.testService.submitHolland(user.id, dto.answers);

    return {
      code: 0,
      message: '提交成功',
      data: result,
    };
  }

  @Get('holland/result')
  @UseGuards(JwtAuthGuard)
  async getHollandResult(@CurrentUser() user: JwtPayload) {
    this.logger.log(`获取测试结果: userId=${user.id}`);

    const results = await this.testService.getHollandResults(user.id);

    return {
      code: 0,
      message: 'success',
      data: results,
    };
  }

  @Delete('holland/result')
  @UseGuards(JwtAuthGuard)
  async clearHollandResult(@CurrentUser() user: JwtPayload) {
    this.logger.log(`清空霍兰德测试结果: userId=${user.id}`);

    const result = await this.testService.clearHollandResults(user.id);

    return {
      code: 0,
      message: '已清空',
      data: result,
    };
  }
}
