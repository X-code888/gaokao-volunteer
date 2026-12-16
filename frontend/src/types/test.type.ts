/** 霍兰德测试题目 */
export interface HollandQuestion {
  id: number;
  text: string;
  type: string;
  order: number;
}

/** 霍兰德答案 */
export interface HollandAnswer {
  questionId: number;
  score: number;
}

/** 霍兰德六维分数 */
export interface HollandScores {
  R: number;
  I: number;
  A: number;
  S: number;
  E: number;
  C: number;
}

/** 霍兰德测试结果 */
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

/** 测试结果历史记录 */
export interface HollandResultRecord {
  id: number;
  scores: HollandScores;
  code: string;
  threeCode: string;
  createdAt: string;
}
