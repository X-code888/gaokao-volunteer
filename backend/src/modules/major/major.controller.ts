import { Controller, Get, Param, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { MajorService } from './major.service';
import { QueryMajorDto } from './dto/query-major.dto';
import { QueryAdmissionDto } from './dto/query-admission.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Controller('api/majors')
export class MajorController {
  constructor(private readonly majorService: MajorService) {}

  /**
   * GET /api/majors - 查询专业列表
   */
  @Get()
  async findAll(@Query() query: QueryMajorDto) {
    const result = await this.majorService.findAll(query);
    return {
      code: 0,
      message: 'success',
      data: result,
    };
  }

  /**
   * GET /api/majors/doors - 获取门类列表
   */
  @Get('doors')
  async getDoors() {
    const doors = await this.majorService.getDoors();
    return {
      code: 0,
      message: 'success',
      data: doors,
    };
  }

  /**
   * GET /api/majors/categories?door=xxx - 获取专业类列表
   */
  @Get('categories')
  async getCategories(@Query('door') door: string) {
    const categories = await this.majorService.getCategories(door);
    return {
      code: 0,
      message: 'success',
      data: categories,
    };
  }

  /**
   * GET /api/majors/tree - 获取学科树形结构
   * 返回: [{ door: '工学', categories: [{ category: '计算机类', majors: ['计算机科学与技术', ...] }] }]
   */
  @Get('tree')
  async getMajorTree() {
    const tree = await this.majorService.getMajorTree();
    return {
      code: 0,
      message: 'success',
      data: tree,
    };
  }

  /**
   * GET /api/majors/:id - 查询专业详情
   */
  @Get(':id')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    const major = await this.majorService.findOne(id);
    return {
      code: 0,
      message: 'success',
      data: major,
    };
  }

  /**
   * GET /api/majors/:id/admission - 查询专业录取数据
   */
  @Get(':id/admission')
  async getAdmissionScores(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: QueryAdmissionDto,
  ) {
    const scores = await this.majorService.getAdmissionScores(id, query);
    return {
      code: 0,
      message: 'success',
      data: scores,
    };
  }

  /**
   * GET /api/majors/:id/colleges - 查询开设该专业的院校
   */
  @Get(':id/colleges')
  async getColleges(@Param('id', ParseIntPipe) id: number) {
    const colleges = await this.majorService.getColleges(id);
    return {
      code: 0,
      message: 'success',
      data: colleges,
    };
  }

  /**
   * GET /api/majors/:id/admission-provinces
   * 获取指定专业有录取数据的省份列表
   */
  @Get(':id/admission-provinces')
  async getAdmissionProvinces(@Param('id', ParseIntPipe) id: number) {
    const provinces = await this.majorService.getAdmissionProvinces(id);
    return {
      code: 0,
      message: 'success',
      data: provinces,
    };
  }
}
