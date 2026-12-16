import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { QueryCollegeDto } from './dto/query-college.dto';
import { QueryAdmissionDto } from './dto/query-admission.dto';

@Injectable()
export class CollegeService {
  private readonly logger = new Logger(CollegeService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * 分页查询院校列表
   */
  async findAll(query: QueryCollegeDto) {
    const {
      province,
      level,
      type,
      keyword,
      is985,
      is211,
      isDoubleFirstClass,
      page = 1,
      pageSize = 20,
    } = query;

    const where: Prisma.CollegeWhereInput = {};

    if (province) {
      where.province = province;
    }

    if (level) {
      where.level = level;
    }

    if (type) {
      where.type = type;
    }

    if (keyword) {
      where.OR = [
        { name: { contains: keyword } },
        { shortName: { contains: keyword } },
      ];
    }

    if (is985 !== undefined) {
      where.is985 = is985;
    }

    if (is211 !== undefined) {
      where.is211 = is211;
    }

    if (isDoubleFirstClass !== undefined) {
      where.isDoubleFirstClass = isDoubleFirstClass;
    }

    const skip = (page - 1) * pageSize;

    const [items, total] = await Promise.all([
      this.prisma.college.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [
          { rankScore: 'asc' },
          { is985: 'desc' },
          { is211: 'desc' },
          { isDoubleFirstClass: 'desc' },
          { name: 'asc' },
        ],
      }),
      this.prisma.college.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      pageSize,
    };
  }

  /**
   * 查询院校详情
   */
  async findOne(id: number) {
    const college = await this.prisma.college.findUnique({
      where: { id },
    });

    if (!college) {
      throw new NotFoundException(`院校ID ${id} 不存在`);
    }

    // 解析 features JSON
    let features: string[] = [];
    if (college.features) {
      try {
        features = Array.isArray(college.features)
          ? college.features
          : JSON.parse(college.features as string);
      } catch {
        features = [];
      }
    }

    // 解析 ranking JSON
    let ranking: Record<string, unknown> = {};
    if (college.ranking) {
      try {
        ranking = typeof college.ranking === 'object'
          ? (college.ranking as Record<string, unknown>)
          : JSON.parse(college.ranking as string);
      } catch {
        ranking = {};
      }
    }

    // 解析 employmentFlow JSON
    let employmentFlow: Record<string, unknown> | null = null;
    if (college.employmentFlow) {
      try {
        employmentFlow = typeof college.employmentFlow === 'object'
          ? (college.employmentFlow as Record<string, unknown>)
          : JSON.parse(college.employmentFlow as string);
      } catch {
        employmentFlow = null;
      }
    }

    return {
      ...college,
      features,
      ranking,
      employmentFlow,
    };
  }

  /**
   * 查询院校录取数据
   */
  async findAdmissionScores(collegeId: number, query: QueryAdmissionDto) {
    const { province, subjectType, year } = query;

    // 先确认院校存在
    const college = await this.prisma.college.findUnique({
      where: { id: collegeId },
      select: { id: true, name: true },
    });

    if (!college) {
      throw new NotFoundException(`院校ID ${collegeId} 不存在`);
    }

    const where: Prisma.CollegeAdmissionScoreWhereInput = {
      collegeId,
    };

    if (province) {
      where.province = province;
    }

    if (subjectType) {
      where.subjectType = subjectType;
    }

    if (year) {
      where.year = year;
    }

    const scores = await this.prisma.collegeAdmissionScore.findMany({
      where,
      orderBy: [
        { year: 'desc' },
        { province: 'asc' },
        { subjectType: 'asc' },
      ],
    });

    return scores;
  }

  /**
   * 查询院校开设专业
   */
  async findMajors(collegeId: number) {
    // 先确认院校存在
    const college = await this.prisma.college.findUnique({
      where: { id: collegeId },
      select: { id: true, name: true },
    });

    if (!college) {
      throw new NotFoundException(`院校ID ${collegeId} 不存在`);
    }

    const collegeMajors = await this.prisma.collegeMajor.findMany({
      where: { collegeId },
      include: {
        major: {
          select: {
            id: true,
            code: true,
            name: true,
            category: true,
            door: true,
            degree: true,
            duration: true,
            isSpecial: true,
            isNationalKey: true,
            description: true,
            averageSalary: true,
            employmentRate: true,
          },
        },
      },
      orderBy: { major: { name: 'asc' } },
    });

    return collegeMajors.map((cm) => ({
      id: cm.major.id,
      code: cm.major.code,
      name: cm.major.name,
      category: cm.major.category,
      door: cm.major.door,
      degree: cm.major.degree,
      duration: cm.major.duration,
      isSpecial: cm.isSpecial,
      isNationalKey: cm.isNationalKey,
      ranking: cm.ranking,
      description: cm.major.description,
      averageSalary: cm.major.averageSalary,
      employmentRate: cm.major.employmentRate,
    }));
  }

  /**
   * 获取所有省份列表（用于筛选）
   */
  async getProvinces() {
    const result = await this.prisma.college.findMany({
      select: { province: true },
      where: { province: { not: null } },
      distinct: ['province'],
      orderBy: { province: 'asc' },
    });

    return result
      .map((r) => r.province)
      .filter((p): p is string => p !== null);
  }

  /**
   * 获取所有院校类型列表（用于筛选）
   */
  async getTypes() {
    const result = await this.prisma.college.findMany({
      select: { type: true },
      where: { type: { not: null } },
      distinct: ['type'],
      orderBy: { type: 'asc' },
    });

    return result
      .map((r) => r.type)
      .filter((t): t is string => t !== null);
  }
}
