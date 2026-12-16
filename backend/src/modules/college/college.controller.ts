import { Controller, Get, Param, Query, ParseIntPipe, Logger, UseGuards } from '@nestjs/common';
import { CollegeService } from './college.service';
import { QueryCollegeDto } from './dto/query-college.dto';
import { QueryAdmissionDto } from './dto/query-admission.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Controller('api/colleges')
export class CollegeController {
  private readonly logger = new Logger(CollegeController.name);

  constructor(
    private readonly collegeService: CollegeService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * GET /api/colleges
   * 查询院校列表（支持筛选、搜索、分页）
   */
  @Get()
  async findAll(@Query() query: QueryCollegeDto) {
    this.logger.log(`查询院校列表: ${JSON.stringify(query)}`);

    const result = await this.collegeService.findAll(query);

    return {
      code: 0,
      message: 'success',
      data: result,
    };
  }

  /**
   * GET /api/colleges/provinces
   * 获取省份列表（用于筛选下拉）
   */
  @Get('provinces')
  async getProvinces() {
    const provinces = await this.collegeService.getProvinces();

    return {
      code: 0,
      message: 'success',
      data: provinces,
    };
  }

  /**
   * GET /api/colleges/types
   * 获取院校类型列表（用于筛选下拉）
   */
  @Get('types')
  async getTypes() {
    const types = await this.collegeService.getTypes();

    return {
      code: 0,
      message: 'success',
      data: types,
    };
  }

  /**
   * GET /api/colleges/:id
   * 查询院校详情
   */
  @Get(':id')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    this.logger.log(`查询院校详情: id=${id}`);

    const college = await this.collegeService.findOne(id);

    return {
      code: 0,
      message: 'success',
      data: college,
    };
  }

  /**
   * GET /api/colleges/:id/admission
   * 查询院校录取数据
   */
  @Get(':id/admission')
  async findAdmissionScores(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: QueryAdmissionDto,
  ) {
    this.logger.log(`查询院校录取数据: id=${id}, query=${JSON.stringify(query)}`);

    const scores = await this.collegeService.findAdmissionScores(id, query);

    return {
      code: 0,
      message: 'success',
      data: scores,
    };
  }

  /**
   * GET /api/colleges/satisfaction?collegeName=xxx&majorName=xxx
   * 查询院校×专业满意度（原始数据）
   */
  @Get('satisfaction')
  async getSatisfaction(
    @Query('collegeName') collegeName: string,
    @Query('majorName') majorName: string,
  ) {
    if (!collegeName || !majorName) {
      return { code: 400, message: 'collegeName和majorName不能为空', data: null };
    }

    const result = await this.prisma.$queryRaw`
      SELECT * FROM college_major_satisfaction
      WHERE collegeName = ${collegeName} AND majorName = ${majorName}
      LIMIT 1
    `;

    return {
      code: 0,
      data: (result as any[])[0] || null,
    };
  }

  /**
   * GET /api/colleges/satisfaction/top?collegeName=xxx&limit=10
   * 查询院校满意度最高的专业
   */
  @Get('satisfaction/top')
  async getTopSatisfaction(
    @Query('collegeName') collegeName: string,
    @Query('limit') limit: string,
  ) {
    if (!collegeName) {
      return { code: 400, message: 'collegeName不能为空', data: null };
    }

    const take = Math.min(parseInt(limit) || 10, 50);
    const result = await this.prisma.$queryRaw`
      SELECT * FROM college_major_satisfaction
      WHERE collegeName = ${collegeName} AND overallScore IS NOT NULL
      ORDER BY overallScore DESC
      LIMIT ${take}
    `;

    return {
      code: 0,
      data: result,
    };
  }

  /**
   * GET /api/colleges/:id/majors
   * 查询院校开设专业
   */
  @Get(':id/majors')
  async findMajors(@Param('id', ParseIntPipe) id: number) {
    this.logger.log(`查询院校专业: id=${id}`);

    const majors = await this.collegeService.findMajors(id);

    return {
      code: 0,
      message: 'success',
      data: majors,
    };
  }
}
