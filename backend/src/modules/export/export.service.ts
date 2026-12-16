import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import * as Handlebars from 'handlebars';
import * as fs from 'fs';
import * as path from 'path';

// 模板数据接口
interface ReportTemplateData {
  title: string;
  reportId: number | string;
  createdAt: string;
  userInfo?: {
    province: string;
    subjectType: string;
    rank: number;
    score?: number;
  };
  hollandResult?: {
    code: string;
    threeCode?: string;
    scores: Record<string, number>;
    heights: Record<string, number>;
  };
  sections: Array<{
    title: string;
    content: string;
  }>;
  recommendations?: {
    rush: any[];
    stable: any[];
    safe: any[];
  };
}

@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);
  private template: Handlebars.TemplateDelegate | null = null;

  constructor(private readonly prisma: PrismaService) {
    // 注册Handlebars帮助函数
    this.registerHelpers();
  }

  /**
   * 注册Handlebars帮助函数
   */
  private registerHelpers() {
    // 条件判断帮助函数
    Handlebars.registerHelper('if_eq', function (a, b, opts) {
      return a === b ? opts.fn(this) : opts.inverse(this);
    });

    // 格式化数字
    Handlebars.registerHelper('format_number', function (num) {
      return num ? num.toLocaleString() : '-';
    });
  }

  /**
   * 加载并编译模板
   */
  private async getTemplate(): Promise<Handlebars.TemplateDelegate> {
    if (!this.template) {
      const templatePath = path.join(__dirname, 'templates', 'report.hbs');
      const templateContent = fs.readFileSync(templatePath, 'utf-8');
      this.template = Handlebars.compile(templateContent);
    }
    return this.template;
  }

  /**
   * 生成AI专家报告PDF
   */
  async generateReportPDFForUser(userId: number, reportId: number): Promise<Buffer> {
    this.logger.log(`生成专家报告PDF: reportId=${reportId}, userId=${userId}`);

    const report = await this.prisma.aiReport.findFirst({
      where: { id: reportId, userId },
    });

    if (!report) {
      throw new NotFoundException('未找到报告');
    }

    await this.assertReportAccess(userId, report.scoreProfileId);

    const sections = this.parseReportSections(report.reportContent);

    let hollandResult = undefined;
    const holland = await this.prisma.hollandResult.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    if (holland) {
      const scores = holland.scores as Record<string, number>;
      const maxScore = Math.max(...Object.values(scores), 1);
      const heights: Record<string, number> = {};

      for (const [key, value] of Object.entries(scores)) {
        heights[key] = Math.round((value / maxScore) * 150);
      }

      hollandResult = {
        code: holland.code,
        threeCode: holland.threeCode || undefined,
        scores,
        heights,
      };
    }

    const templateData: ReportTemplateData = {
      title: '高考志愿AI专家报告',
      reportId: report.id,
      createdAt: this.formatDate(report.createdAt),
      userInfo: {
        province: report.province,
        subjectType: report.subjectType,
        rank: report.rank,
        score: report.score || undefined,
      },
      hollandResult,
      sections,
    };

    const template = await this.getTemplate();
    const html = template(templateData);

    return this.generatePDF(html);
  }

  private async assertReportAccess(userId: number, scoreProfileId: number | null): Promise<void> {
    if (!scoreProfileId) {
      throw new ForbiddenException('报告缺少成绩档案绑定，不能导出');
    }

    const passes = await this.prisma.$queryRawUnsafe<Array<{ id: number }>>(
      `SELECT id FROM score_access_passes
       WHERE userId = ?
         AND status = 'active'
         AND (expiresAt IS NULL OR expiresAt > NOW())
         AND (scoreProfileId IS NULL OR scoreProfileId = ?)
       ORDER BY scoreProfileId IS NULL ASC, createdAt DESC
       LIMIT 1`,
      userId,
      scoreProfileId,
    );

    if (!passes[0]) {
      throw new ForbiddenException('该成绩档案尚未授权，不能导出');
    }
  }

  /**
   * 生成推荐结果PDF
   */
  async generateRecommendPDF(
    userId: number,
    recommendData: {
      province: string;
      subjectType: string;
      rank: number;
      score?: number;
      rush: any[];
      stable: any[];
      safe: any[];
    },
  ): Promise<Buffer> {
    this.logger.log(`生成推荐结果PDF: userId=${userId}`);

    // 1. 查询用户的霍兰德测试结果
    let hollandResult = undefined;
    const holland = await this.prisma.hollandResult.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    if (holland) {
      const scores = holland.scores as Record<string, number>;
      const maxScore = Math.max(...Object.values(scores), 1);
      const heights: Record<string, number> = {};

      for (const [key, value] of Object.entries(scores)) {
        heights[key] = Math.round((value / maxScore) * 150);
      }

      hollandResult = {
        code: holland.code,
        threeCode: holland.threeCode || undefined,
        scores,
        heights,
      };
    }

    // 2. 构建模板数据
    const templateData: ReportTemplateData = {
      title: '高考志愿推荐报告',
      reportId: `REC-${Date.now()}`,
      createdAt: this.formatDate(new Date()),
      userInfo: {
        province: recommendData.province,
        subjectType: recommendData.subjectType,
        rank: recommendData.rank,
        score: recommendData.score,
      },
      hollandResult,
      sections: [
        {
          title: '一、推荐策略说明',
          content: this.buildRecommendStrategyText(recommendData.rank),
        },
      ],
      recommendations: {
        rush: recommendData.rush,
        stable: recommendData.stable,
        safe: recommendData.safe,
      },
    };

    // 3. 渲染HTML
    const template = await this.getTemplate();
    const html = template(templateData);

    // 4. 生成PDF
    return this.generatePDF(html);
  }

  /**
   * 生成霍兰德测试报告PDF
   */
  async generateHollandPDF(userId: number): Promise<Buffer> {
    this.logger.log(`生成霍兰德测试报告PDF: userId=${userId}`);

    // 1. 获取霍兰德测试结果
    const holland = await this.prisma.hollandResult.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    if (!holland) {
      throw new NotFoundException('未找到霍兰德测试结果');
    }

    const scores = holland.scores as Record<string, number>;
    const maxScore = Math.max(...Object.values(scores), 1);
    const heights: Record<string, number> = {};

    for (const [key, value] of Object.entries(scores)) {
      heights[key] = Math.round((value / maxScore) * 150);
    }

    // 2. 生成霍兰德类型解读
    const sections = this.generateHollandSections(holland.code, scores);

    // 3. 构建模板数据
    const templateData: ReportTemplateData = {
      title: '霍兰德职业兴趣测试报告',
      reportId: `HOLLAND-${holland.id}`,
      createdAt: this.formatDate(holland.createdAt),
      hollandResult: {
        code: holland.code,
        threeCode: holland.threeCode || undefined,
        scores,
        heights,
      },
      sections,
    };

    // 4. 渲染HTML
    const template = await this.getTemplate();
    const html = template(templateData);

    // 5. 生成PDF
    return this.generatePDF(html);
  }

  /**
   * 生成PDF（使用puppeteer）
   */
  private async generatePDF(html: string): Promise<Buffer> {
    let puppeteer: any;
    try {
      puppeteer = await import('puppeteer' as string);
    } catch {
      this.logger.warn('puppeteer未安装，尝试使用pdfkit');
      return this.generatePDFWithPdfKit(html);
    }

    let browser = null;
    try {
      browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      });

      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'networkidle0' });

      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: {
          top: '20mm',
          right: '15mm',
          bottom: '20mm',
          left: '15mm',
        },
      });

      return Buffer.from(pdf);
    } finally {
      if (browser) {
        await browser.close();
      }
    }
  }

  /**
   * 使用pdfkit生成PDF（备选方案）
   */
  private async generatePDFWithPdfKit(html: string): Promise<Buffer> {
    let PDFDocument: any;
    try {
      PDFDocument = (await import('pdfkit')).default;
    } catch {
      throw new Error('PDF生成库未安装，请安装puppeteer或pdfkit');
    }

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 50, bottom: 50, left: 50, right: 50 },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // 简单的HTML转文本处理
      const text = html
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();

      // 添加中文字体支持
      doc.font('Helvetica');

      // 简单的文本输出
      const lines = text.split('\n').filter((line: string) => line.trim());
      for (const line of lines) {
        doc.fontSize(12).text(line, {
          align: 'left',
          lineGap: 5,
        });
      }

      doc.end();
    });
  }

  /**
   * 解析报告章节
   */
  private parseReportSections(content: string): Array<{ title: string; content: string }> {
    const sections: Array<{ title: string; content: string }> = [];
    const sectionRegex = /##\s+(.+?)\n([\s\S]*?)(?=##\s|$)/g;
    let match;

    while ((match = sectionRegex.exec(content)) !== null) {
      sections.push({
        title: match[1].trim(),
        content: match[2].trim(),
      });
    }

    if (sections.length === 0) {
      sections.push({
        title: '专家报告',
        content: content,
      });
    }

    return sections;
  }

  /**
   * 生成推荐策略说明文本
   */
  private buildRecommendStrategyText(rank: number): string {
    const rushLow = Math.floor(rank * 0.7);
    const rushHigh = Math.floor(rank * 0.9);
    const stableLow = Math.floor(rank * 0.9);
    const stableHigh = Math.floor(rank * 1.2);
    const safeLow = Math.floor(rank * 1.2);
    const safeHigh = Math.floor(rank * 2.0);

    return `您的位次为 ${rank}，以下是根据位次倍率法生成的推荐策略：

【冲一冲】位次范围：${rushLow} - ${rushHigh}
选择录取位次略高于您位次的院校专业，有一定风险但有机会冲击更好的学校。

【稳一稳】位次范围：${stableLow} - ${stableHigh}
选择录取位次与您位次相当的院校专业，录取概率较大，是志愿的核心部分。

【保一保】位次范围：${safeLow} - ${safeHigh}
选择录取位次低于您位次的院校专业，确保有学可上，作为兜底选择。

建议按照"冲2稳3保2"的比例填报志愿，既有冲刺机会，又有保底选择。`;
  }

  /**
   * 生成霍兰德测试章节
   */
  private generateHollandSections(
    code: string,
    scores: Record<string, number>,
  ): Array<{ title: string; content: string }> {
    const typeNames: Record<string, string> = {
      R: '现实型（Realistic）',
      I: '研究型（Investigative）',
      A: '艺术型（Artistic）',
      S: '社会型（Social）',
      E: '企业型（Enterprising）',
      C: '常规型（Conventional）',
    };

    const typeDescriptions: Record<string, string> = {
      R: '喜欢动手操作、使用工具和机器，擅长实际问题解决。适合工程、技术、农业、军事等领域。',
      I: '喜欢思考、研究和分析，对科学探索有浓厚兴趣。适合科研、医学、数学、物理等领域。',
      A: '喜欢创意表达、艺术创作，具有丰富的想象力。适合设计、文学、音乐、影视等领域。',
      S: '喜欢帮助他人、教导和服务，善于人际交往。适合教育、医疗、社会工作、心理咨询等领域。',
      E: '喜欢领导、管理和说服他人，具有企业家精神。适合商业、管理、销售、政治等领域。',
      C: '喜欢规范有序的工作环境，注重细节和准确性。适合财务、会计、行政、档案管理等领域。',
    };

    // 按分数排序
    const sortedTypes = Object.entries(scores)
      .sort(([, a], [, b]) => b - a)
      .map(([type]) => type);

    const primaryType = sortedTypes[0];
    const secondaryType = sortedTypes[1];
    const tertiaryType = sortedTypes[2];

    return [
      {
        title: '一、测试结果概述',
        content: `您的霍兰德职业兴趣代码为 ${code}型（${typeNames[code] || code}）。

三字母代码为 ${primaryType}${secondaryType}${tertiaryType}，代表您的三种主导兴趣类型。

各维度得分：
${Object.entries(scores)
  .map(([type, score]) => `- ${type}（${typeNames[type]?.split('（')[0] || type}）：${score}分`)
  .join('\n')}`,
      },
      {
        title: '二、主导类型解读',
        content: `${typeNames[primaryType]}

${typeDescriptions[primaryType]}

作为您的主导兴趣类型，这意味着您在职业选择和学习方向上，应该优先考虑与${typeNames[primaryType]?.split('（')[0] || primaryType}相关的领域。`,
      },
      {
        title: '三、专业选择建议',
        content: `根据您的霍兰德类型 ${code}，以下是推荐的专业方向：

${this.getHollandMajorRecommendations(primaryType, secondaryType)}

请注意，这些建议仅供参考，最终的专业选择还应结合：
1. 您的高考分数和位次
2. 专业的就业前景和发展趋势
3. 个人的实际情况和家庭条件
4. 所在省份的招生政策`,
      },
      {
        title: '四、职业发展建议',
        content: `基于您的性格特点，以下是一些职业发展建议：

1. 发挥优势：您的${typeNames[primaryType]?.split('（')[0] || primaryType}特质是您的核心竞争力，在职业发展中应充分利用。

2. 补充短板：可以适当培养${typeNames[sortedTypes[5]]?.split('（')[0] || sortedTypes[5]}方面的能力，以增强综合素质。

3. 实践探索：建议在大学期间多参加实习、社团活动，亲身体验不同职业环境。

4. 持续学习：无论选择什么专业，都要保持学习的热情，不断提升自己的专业能力。`,
      },
    ];
  }

  /**
   * 根据霍兰德类型获取专业推荐
   */
  private getHollandMajorRecommendations(primary: string, secondary: string): string {
    const majorMap: Record<string, string[]> = {
      R: ['机械工程', '电气工程', '计算机科学', '土木工程', '自动化', '电子信息工程'],
      I: ['数学', '物理学', '化学', '生物学', '临床医学', '心理学', '统计学'],
      A: ['汉语言文学', '新闻传播', '视觉传达设计', '动画', '音乐学', '戏剧影视文学'],
      S: ['教育学', '法学', '社会工作', '公共管理', '思想政治教育', '护理学'],
      E: ['工商管理', '金融学', '市场营销', '国际贸易', '人力资源管理', '会计学'],
      C: ['财务管理', '审计学', '图书馆学', '信息管理', '税务学', '档案学'],
    };

    const primaryMajors = majorMap[primary] || [];
    const secondaryMajors = majorMap[secondary] || [];

    let result = '';

    if (primaryMajors.length > 0) {
      result += `【首选方向】与${primary}型相关的专业：\n`;
      result += primaryMajors.map((m) => `- ${m}`).join('\n');
      result += '\n\n';
    }

    if (secondaryMajors.length > 0) {
      result += `【次选方向】与${secondary}型相关的专业：\n`;
      result += secondaryMajors.slice(0, 4).map((m) => `- ${m}`).join('\n');
    }

    return result;
  }

  /**
   * 格式化日期
   */
  private formatDate(date: Date): string {
    const d = new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}