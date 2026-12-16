export interface MajorCareerGroup {
  category?: string;
  ratio?: number | string;
  jobs?: string[];
}

export interface MajorCareerDetail {
  industries?: string[];
  regions?: string[];
  cities?: string[];
  careerDirections?: Array<string | MajorCareerGroup>;
  directions?: Array<string | MajorCareerGroup>;
}

export type MajorCareerDirection =
  | string
  | Array<string | MajorCareerGroup>
  | MajorCareerDetail;

/** 专业基本信息 */
export interface Major {
  id: number;
  code: string;
  name: string;
  categoryCode?: string;
  category?: string;
  doorCode?: string;
  door?: string;
  degree?: string;
  duration?: number;
  isSpecial: boolean;
  isNationalKey: boolean;
  description?: string;
  trainingGoal?: string;
  mainCourses?: string[] | null;
  careerDirection?: MajorCareerDirection | null;
  averageSalary?: number;
  salaryMin?: number;
  salaryMax?: number;
  employmentRate?: number;
  satisfaction?: number;
  relatedMajors?: string[] | null;
  selectedSubjects?: string[] | null;
  specialSchools?: string[] | null;
  features?: string[] | null;
}

/** 专业列表查询参数 */
export interface MajorQueryParams {
  door?: string;
  category?: string;
  keyword?: string;
  level?: string;
  page?: number;
  pageSize?: number;
}

/** 专业列表响应 */
export interface MajorListResponse {
  items: Major[];
  total: number;
  page: number;
  pageSize: number;
}

/** 专业录取数据 */
export interface MajorAdmissionScore {
  id: number;
  collegeId: number;
  collegeName: string;
  year: number;
  scoreYear?: number;
  planYear?: number;
  isReferenceScore?: boolean;
  yearLabel?: string;
  province: string;
  batch?: string;
  subjectType?: string;
  minScore?: number;
  minRank?: number;
  avgScore?: number;
  maxScore?: number;
}

/** 录取数据查询参数 */
export interface AdmissionQueryParams {
  province?: string;
  subjectType?: string;
  year?: number;
}

/** 开设该专业的院校 */
export interface MajorCollege {
  collegeMajorId: number;
  isSpecial: boolean;
  isNationalKey: boolean;
  ranking?: number;
  college: {
    id: number;
    code: string;
    name: string;
    shortName?: string;
    province?: string;
    city?: string;
    type?: string;
    nature?: string;
    level?: string;
    is985: boolean;
    is211: boolean;
    isDoubleFirstClass: boolean;
  };
}
