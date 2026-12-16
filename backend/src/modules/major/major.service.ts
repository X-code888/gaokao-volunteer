import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { QueryMajorDto } from './dto/query-major.dto';
import { QueryAdmissionDto } from './dto/query-admission.dto';

const PLAN_REFERENCE_YEAR = 2026;
const LATEST_ACTUAL_ADMISSION_YEAR = 2025;

function toAdmissionScoreYear(year: number): number {
  const safeYear = Math.round(Number(year));
  if (!Number.isFinite(safeYear)) return year;
  return safeYear >= PLAN_REFERENCE_YEAR ? LATEST_ACTUAL_ADMISSION_YEAR : safeYear;
}

@Injectable()
export class MajorService {
  private readonly logger = new Logger(MajorService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * 查询专业列表
   */
  async findAll(query: QueryMajorDto) {
    const {
      door,
      category,
      keyword,
      level,
      page = 1,
      pageSize = 20,
    } = query;

    const where: Prisma.MajorWhereInput = {};

    if (door) {
      where.door = door;
    }

    if (category) {
      where.category = category;
    }

    if (keyword) {
      where.OR = [
        { name: { contains: keyword } },
        { code: { contains: keyword } },
        { category: { contains: keyword } },
        { door: { contains: keyword } },
      ];
    }

    // level 过滤: 本科/专科 — Major 没有 level 字段，通过 code 前缀区分
    // 本科专业代码一般以 0 开头，专科以 5 开头
    if (level === '本科') {
      where.code = { startsWith: '0' };
    } else if (level === '专科') {
      where.code = { startsWith: '5' };
    }

    const skip = (page - 1) * pageSize;

    const [items, total] = await Promise.all([
      this.prisma.major.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [
          { averageSalary: { sort: 'desc', nulls: 'last' } },
          { code: 'asc' },
        ],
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
          averageSalary: true,
          employmentRate: true,
          satisfaction: true,
        },
      }),
      this.prisma.major.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      pageSize,
    };
  }

  /**
   * 查询所有门类列表
   */
  async getDoors() {
    const result = await this.prisma.major.findMany({
      where: { door: { not: null } },
      select: { door: true },
      distinct: ['door'],
      orderBy: { door: 'asc' },
    });
    return result.map((r) => r.door).filter(Boolean);
  }

  /**
   * 查询指定门类下的专业类列表
   */
  async getCategories(door: string) {
    const result = await this.prisma.major.findMany({
      where: { door, category: { not: null } },
      select: { category: true },
      distinct: ['category'],
      orderBy: { category: 'asc' },
    });
    return result.map((r) => r.category).filter(Boolean);
  }

  /**
   * 查询专业详情
   */
  async findOne(id: number) {
    const major = await this.prisma.major.findUnique({
      where: { id },
    });

    if (!major) {
      throw new NotFoundException(`专业ID ${id} 不存在`);
    }

    return {
      ...major,
      mainCourses: this.parseJsonField(major.mainCourses),
      careerDirection: this.parseJsonField(major.careerDirection),
      relatedMajors: this.parseJsonField(major.relatedMajors),
      selectedSubjects: this.parseJsonField(major.selectedSubjects),
      specialSchools: this.parseJsonField(major.specialSchools),
      features: this.parseJsonField(major.features),
    };
  }

  /**
   * 查询专业录取数据
   */
  async getAdmissionScores(majorId: number, query: QueryAdmissionDto) {
    const { province, subjectType, year } = query;

    // 先查出专业名称
    const major = await this.prisma.major.findUnique({
      where: { id: majorId },
      select: { id: true, name: true },
    });

    if (!major) {
      throw new NotFoundException(`专业ID ${majorId} 不存在`);
    }

    const where: Prisma.MajorAdmissionScoreWhereInput = {
      majorName: major.name,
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

    const scores = await this.prisma.majorAdmissionScore.findMany({
      where,
      orderBy: [{ year: 'desc' }, { collegeName: 'asc' }],
      take: 500,
      select: {
        id: true,
        collegeId: true,
        collegeName: true,
        year: true,
        province: true,
        batch: true,
        subjectType: true,
        minScore: true,
        minRank: true,
        avgScore: true,
        maxScore: true,
      },
    });

    const normalizedScores = scores.map((score) => {
      const planYear = Number(score.year);
      const scoreYear = toAdmissionScoreYear(planYear);
      const isReferenceScore = planYear !== scoreYear;
      return {
        ...score,
        year: scoreYear,
        scoreYear,
        planYear: isReferenceScore ? planYear : undefined,
        isReferenceScore,
        yearLabel: isReferenceScore ? `${scoreYear}\u5e74\u53c2\u8003` : `${scoreYear}\u5e74`,
      };
    });

    const deduped = new Map<string, (typeof normalizedScores)[number]>();
    for (const score of normalizedScores) {
      const key = [
        score.collegeId ?? score.collegeName,
        score.collegeName,
        score.year,
        score.province,
        score.batch ?? '',
        score.subjectType ?? '',
      ].join('|');
      const existing = deduped.get(key);
      if (!existing) {
        deduped.set(key, score);
        continue;
      }
      if (existing.isReferenceScore && !score.isReferenceScore) {
        deduped.set(key, score);
        continue;
      }
      if (existing.isReferenceScore === score.isReferenceScore) {
        const existingScore = Number(existing.minScore ?? 0);
        const nextScore = Number(score.minScore ?? 0);
        if (nextScore > 0 && (!existingScore || nextScore < existingScore)) {
          deduped.set(key, score);
        }
      }
    }

    return Array.from(deduped.values());
  }

  /**
   * 查询开设该专业的院校列表
   * 优先从 college_majors 表查，如果为空则从 major_admission_scores 中提取
   */
  async getColleges(majorId: number) {
    const major = await this.prisma.major.findUnique({
      where: { id: majorId },
      select: { id: true, name: true },
    });

    if (!major) {
      throw new NotFoundException(`专业ID ${majorId} 不存在`);
    }

    // 优先从 college_majors 表查
    const collegeMajors = await this.prisma.collegeMajor.findMany({
      where: { majorId },
      include: {
        college: {
          select: {
            id: true,
            code: true,
            name: true,
            shortName: true,
            province: true,
            city: true,
            type: true,
            nature: true,
            level: true,
            is985: true,
            is211: true,
            isDoubleFirstClass: true,
          },
        },
      },
      orderBy: { ranking: 'asc' },
      take: 200,
    });

    if (collegeMajors.length > 0) {
      return collegeMajors.map((cm) => ({
        collegeMajorId: cm.id,
        isSpecial: cm.isSpecial,
        isNationalKey: cm.isNationalKey,
        ranking: cm.ranking,
        college: cm.college,
      }));
    }

    // fallback: 从 major_admission_scores 中提取有该专业录取数据的院校
    const scoreRecords = await this.prisma.majorAdmissionScore.findMany({
      where: {
        majorName: major.name,
        collegeId: { not: null },
      },
      select: { collegeId: true, collegeName: true },
      distinct: ['collegeId'],
      take: 200,
    });

    if (scoreRecords.length === 0) {
      return [];
    }

    // 批量查院校详情
    const collegeIds = scoreRecords
      .map((s) => s.collegeId!)
      .filter(Boolean);

    const colleges = await this.prisma.college.findMany({
      where: { id: { in: collegeIds } },
      select: {
        id: true,
        code: true,
        name: true,
        shortName: true,
        province: true,
        city: true,
        type: true,
        nature: true,
        level: true,
        is985: true,
        is211: true,
        isDoubleFirstClass: true,
      },
    });

    // 按 collegeId 顺序映射
    const collegeMap = new Map(colleges.map((c) => [c.id, c]));

    return scoreRecords
      .map((s) => ({
        collegeMajorId: 0,
        isSpecial: false,
        isNationalKey: false,
        ranking: undefined as number | undefined,
        college: collegeMap.get(s.collegeId!) || {
          id: s.collegeId!,
          code: '',
          name: s.collegeName || '',
          shortName: undefined,
          province: undefined,
          city: undefined,
          type: undefined,
          nature: undefined,
          level: undefined,
          is985: false,
          is211: false,
          isDoubleFirstClass: false,
        },
      }))
      .filter((item) => item.college.id);
  }

  /**
   * 获取学科树形结构: 门类 -> 专业类 -> 专业名称
   */
  async getMajorTree() {
    const majors = await this.prisma.major.findMany({
      where: {
        door: { not: '' },
        category: { not: '' },
        name: { not: '' },
      },
      select: { door: true, category: true, name: true },
      orderBy: [{ door: 'asc' }, { category: 'asc' }, { name: 'asc' }],
    });

    // 构建树形结构
    const doorMap = new Map<string, Map<string, string[]>>();

    for (const major of majors) {
      const door = major.door!;
      const category = major.category!;
      const name = major.name!;

      if (!doorMap.has(door)) {
        doorMap.set(door, new Map());
      }
      const categoryMap = doorMap.get(door)!;
      if (!categoryMap.has(category)) {
        categoryMap.set(category, []);
      }
      // 去重
      const nameList = categoryMap.get(category)!;
      if (!nameList.includes(name)) {
        nameList.push(name);
      }
    }

    // 转换为树形数组
    const tree: Array<{
      door: string;
      categories: Array<{ category: string; majors: string[] }>;
    }> = [];

    doorMap.forEach((categoryMap, door) => {
      const categories: Array<{ category: string; majors: string[] }> = [];
      categoryMap.forEach((majors, category) => {
        categories.push({ category, majors });
      });
      tree.push({ door, categories });
    });

    return tree;
  }

  /**
   * 获取指定专业有录取数据的省份列表
   */
  async getAdmissionProvinces(majorId: number) {
    const major = await this.prisma.major.findUnique({
      where: { id: majorId },
      select: { id: true, name: true },
    });

    if (!major) {
      throw new NotFoundException(`专业ID ${majorId} 不存在`);
    }

    const result = await this.prisma.majorAdmissionScore.findMany({
      where: { majorName: major.name },
      select: { province: true },
      distinct: ['province'],
      orderBy: { province: 'asc' },
    });

    return result.map((r) => r.province).filter(Boolean);
  }

  /**
   * 解析 JSON 字段，容错处理
   */
  private parseJsonField(value: unknown): unknown {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') {
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    }
    return value;
  }
}
