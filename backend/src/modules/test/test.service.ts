import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import * as fs from 'fs';
import * as path from 'path';

export interface HollandQuestionVo {
  id: number;
  text: string;
  type: string;
  order: number;
}

export interface HollandScores {
  R: number;
  I: number;
  A: number;
  S: number;
  E: number;
  C: number;
}

export interface HollandResultVo {
  scores: HollandScores;
  code: string;
  threeCode: string;
  interpretation: {
    primary: string;
    combination: string;
  };
  relatedMajors: string[];
}

// Holland 类型元数据（从题库文件加载）
let hollandMeta: Record<string, {
  name: string;
  english_name: string;
  description: string;
  related_majors: string[];
}> | null = null;

// 组合解读映射
const combinationMap: Record<string, string> = {
  RI: '现实型+研究型：适合工程技术研究、实验室技术员、机械工程师等职业。',
  RA: '现实型+艺术型：适合建筑设计、工业设计、园艺设计等职业。',
  RS: '现实型+社会型：适合体育教练、康复治疗师、农业技术推广等职业。',
  RE: '现实型+企业型：适合工程管理、技术销售、建筑项目经理等职业。',
  RC: '现实型+常规型：适合技术文档管理、质量检测、工程制图等职业。',
  IA: '研究型+艺术型：适合音乐治疗、艺术治疗、科学摄影等职业。',
  IS: '研究型+社会型：适合心理咨询师、医学研究、社会学研究等职业。',
  IE: '研究型+企业型：适合技术管理、专利律师、科研管理等职业。',
  IC: '研究型+常规型：适合数据分析师、精算师、图书馆研究员等职业。',
  AS: '艺术型+社会型：适合艺术教育、音乐治疗、戏剧治疗等职业。',
  AE: '艺术型+企业型：适合广告策划、品牌管理、艺术经纪人等职业。',
  AC: '艺术型+常规型：适合排版设计、档案管理、编辑出版等职业。',
  SE: '社会型+企业型：适合人力资源管理、公关经理、教育管理等职业。',
  SC: '社会型+常规型：适合社会福利管理、医疗行政、教育行政等职业。',
  EC: '企业型+常规型：适合财务管理、银行管理、行政管理等职业。',
};

@Injectable()
export class TestService {
  private readonly logger = new Logger(TestService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * 获取霍兰德测试题目列表
   */
  async getHollandQuestions(): Promise<HollandQuestionVo[]> {
    // 先尝试从数据库获取
    const dbQuestions = await this.prisma.hollandQuestion.findMany({
      orderBy: { order: 'asc' },
      select: { id: true, text: true, type: true, order: true },
    });

    if (dbQuestions.length > 0) {
      return dbQuestions;
    }

    // 数据库为空时，从文件加载并导入
    this.logger.log('题库为空，从文件加载并导入数据库...');
    return this.loadQuestionsFromFile();
  }

  /**
   * 从 JSON 文件加载题库并导入数据库
   */
  private async loadQuestionsFromFile(): Promise<HollandQuestionVo[]> {
    const filePath = path.join(process.cwd(), '..', 'data', 'holland_questions.json');

    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('题库文件不存在');
    }

    const raw = fs.readFileSync(filePath, 'utf-8');
    const data = JSON.parse(raw);
    const questions = data.questions as Array<{
      id: number;
      text: string;
      type: string;
      reverse: boolean;
    }>;

    // 缓存类型元数据
    hollandMeta = data.types;

    // 批量插入数据库
    for (const q of questions) {
      await this.prisma.hollandQuestion.upsert({
        where: { id: q.id },
        update: {
          text: q.text,
          type: q.type,
          reverse: q.reverse,
          order: q.id,
        },
        create: {
          id: q.id,
          text: q.text,
          type: q.type,
          reverse: q.reverse,
          order: q.id,
        },
      });
    }

    this.logger.log(`已导入 ${questions.length} 道霍兰德测试题`);

    return questions.map((q) => ({
      id: q.id,
      text: q.text,
      type: q.type,
      order: q.id,
    }));
  }

  /**
   * 加载 Holland 元数据（类型描述、相关专业等）
   */
  private async loadHollandMeta(): Promise<void> {
    if (hollandMeta) return;

    const filePath = path.join(process.cwd(), '..', 'data', 'holland_questions.json');
    if (!fs.existsSync(filePath)) return;

    const raw = fs.readFileSync(filePath, 'utf-8');
    const data = JSON.parse(raw);
    hollandMeta = data.types;
  }

  /**
   * 提交霍兰德测试答案并计算结果
   */
  async submitHolland(
    userId: number,
    answers: { questionId: number; score: number }[],
  ): Promise<HollandResultVo> {
    await this.loadHollandMeta();

    // 从数据库获取题目信息（用于判断类型）
    const questions = await this.prisma.hollandQuestion.findMany();
    const questionMap = new Map(questions.map((q) => [q.id, q]));

    // 计算各类型得分
    const scores: HollandScores = { R: 0, I: 0, A: 0, S: 0, E: 0, C: 0 };

    for (const answer of answers) {
      const question = questionMap.get(answer.questionId);
      if (!question) continue;

      const type = question.type as keyof HollandScores;
      if (type in scores) {
        // 反向题处理
        const actualScore = question.reverse ? (6 - answer.score) : answer.score;
        scores[type] += actualScore;
      }
    }

    // 找出主导类型（得分最高的）
    const sortedTypes = (Object.entries(scores) as [string, number][])
      .sort((a, b) => b[1] - a[1]);

    const code = sortedTypes[0][0];
    const threeCode = sortedTypes
      .slice(0, 3)
      .map(([type]) => type)
      .join('');

    // 获取解读信息
    const interpretation = this.getInterpretation(code, threeCode);

    // 获取相关专业
    const relatedMajors = this.getRelatedMajors(code, threeCode);

    // 保存结果到数据库
    await this.prisma.hollandResult.create({
      data: {
        userId,
        scores: scores as unknown as Record<string, number>,
        code,
        threeCode,
      },
    });

    // 更新用户的 hollandCode 字段
    await this.prisma.user.update({
      where: { id: userId },
      data: { hollandCode: code },
    });

    this.logger.log(
      `霍兰德测试完成: userId=${userId}, code=${code}, threeCode=${threeCode}`,
    );

    return {
      scores,
      code,
      threeCode,
      interpretation,
      relatedMajors,
    };
  }

  /**
   * 获取用户测试结果历史
   */
  async getHollandResults(userId: number) {
    const results = await this.prisma.hollandResult.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    return results.map((r) => ({
      id: r.id,
      scores: r.scores,
      code: r.code,
      threeCode: r.threeCode,
      createdAt: r.createdAt,
    }));
  }

  /**
   * 清空当前用户的 Holland 测试结果
   */
  async clearHollandResults(userId: number): Promise<{ deleted: number }> {
    const deleted = await this.prisma.hollandResult.deleteMany({
      where: { userId },
    });

    await this.prisma.user.update({
      where: { id: userId },
      data: { hollandCode: null },
    });

    this.logger.log(`已清空霍兰德测试结果: userId=${userId}, deleted=${deleted.count}`);
    return { deleted: deleted.count };
  }

  /**
   * 获取类型解读
   */
  private getInterpretation(code: string, threeCode: string): {
    primary: string;
    combination: string;
  } {
    // 主导类型解读
    const primaryDescriptions: Record<string, string> = {
      R: '现实型人格：你是一个务实、动手能力强的人，适合从事技术性、操作性的工作。建议选择工程类、技术类专业。',
      I: '研究型人格：你是一个好奇心强、善于分析的人，适合从事研究、分析类工作。建议选择理科、医学、计算机类专业。',
      A: '艺术型人格：你是一个有创造力、想象力丰富的人，适合从事艺术、设计类工作。建议选择艺术、设计、文学类专业。',
      S: '社会型人格：你是一个善于沟通、乐于助人的人，适合从事教育、服务类工作。建议选择教育、医学、社会工作类专业。',
      E: '企业型人格：你是一个有领导力、善于说服的人，适合从事管理、销售类工作。建议选择管理、经济、法律类专业。',
      C: '常规型人格：你是一个细心、有条理的人，适合从事规范性、数据处理类工作。建议选择会计、金融、行政管理类专业。',
    };

    const primary = primaryDescriptions[code] || '未知类型';

    // 组合解读（取前两个字母的组合）
    const twoCode = threeCode.substring(0, 2);
    const combination =
      combinationMap[twoCode] ||
      `你的兴趣代码为 ${threeCode}，建议结合自身情况选择专业方向。`;

    return { primary, combination };
  }

  /**
   * 获取相关专业列表
   */
  private getRelatedMajors(code: string, threeCode: string): string[] {
    if (!hollandMeta) return [];

    const primaryType = hollandMeta[code];
    if (!primaryType) return [];

    // 返回主导类型的相关专业
    return primaryType.related_majors || [];
  }
}
