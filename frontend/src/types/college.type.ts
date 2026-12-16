/** 院校基本信息 */
export interface College {
  id: number;
  code: string;
  name: string;
  shortName: string | null;
  provinceId: number | null;
  province: string | null;
  city: string | null;
  address: string | null;
  type: string | null;
  nature: string | null;
  level: string | null;
  is985: boolean;
  is211: boolean;
  isDoubleFirstClass: boolean;
  features: string[];
  website: string | null;
  phone: string | null;
  description: string | null;
  employmentRate: number | null;
  postgradRate: number | null;
  satisfaction: number | null;
  ranking: Record<string, unknown>;
  employmentFlow?: EmploymentFlow | null;
  rankScore: number | null;
  createdAt: string;
  updatedAt: string;
}

/** 院校列表查询参数 */
export interface CollegeListParams {
  province?: string;
  level?: string;
  type?: string;
  keyword?: string;
  is985?: boolean;
  is211?: boolean;
  isDoubleFirstClass?: boolean;
  page?: number;
  pageSize?: number;
}

/** 院校列表响应 */
export interface CollegeListData {
  items: College[];
  total: number;
  page: number;
  pageSize: number;
}

/** 院校录取分数 */
export interface CollegeAdmissionScore {
  id: number;
  collegeId: number;
  collegeName: string;
  year: number;
  provinceId: number | null;
  province: string;
  batch: string | null;
  subjectType: string | null;
  minScore: number | null;
  minRank: number | null;
  avgScore: number | null;
  maxScore: number | null;
  planCount: number | null;
  enrolledCount: number | null;
}

/** 录取数据查询参数 */
export interface AdmissionQueryParams {
  province?: string;
  subjectType?: string;
  year?: number;
}

/** 院校专业 */
export interface CollegeMajorItem {
  id: number;
  code: string;
  name: string;
  category: string | null;
  door: string | null;
  degree: string | null;
  duration: number | null;
  isSpecial: boolean;
  isNationalKey: boolean;
  ranking: number | null;
  description: string | null;
  averageSalary: number | null;
  employmentRate: number | null;
}

/** 就业流向数据 */
export interface EmploymentFlow {
  regionFlow?: Record<string, number>;
  unitType?: Record<string, number>;
  topEmployers?: string[];
  employerDesc?: string;
}

/** 统一API响应格式 */
export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}
