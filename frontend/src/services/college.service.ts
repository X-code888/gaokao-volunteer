/**
 * 院校服务
 * 处理院校查询、院校详情、录取数据等功能
 */

import { get } from '@/utils/request';
import type {
  CollegeListParams,
  CollegeListData,
  College,
  CollegeAdmissionScore,
  AdmissionQueryParams,
  CollegeMajorItem,
} from '@/types/college.type';

/**
 * 查询院校列表
 */
export async function fetchCollegeList(
  params: CollegeListParams = {},
): Promise<CollegeListData> {
  const searchParams = new URLSearchParams();

  if (params.province) searchParams.set('province', params.province);
  if (params.level) searchParams.set('level', params.level);
  if (params.type) searchParams.set('type', params.type);
  if (params.keyword) searchParams.set('keyword', params.keyword);
  if (params.is985 !== undefined) searchParams.set('is985', String(params.is985));
  if (params.is211 !== undefined) searchParams.set('is211', String(params.is211));
  if (params.isDoubleFirstClass !== undefined)
    searchParams.set('isDoubleFirstClass', String(params.isDoubleFirstClass));
  if (params.page) searchParams.set('page', String(params.page));
  if (params.pageSize) searchParams.set('pageSize', String(params.pageSize));

  const query = searchParams.toString();
  const url = `/colleges${query ? '?' + query : ''}`;

  return get<CollegeListData>(url);
}

/**
 * 查询院校详情
 */
export async function fetchCollegeDetail(id: number): Promise<College> {
  return get<College>(`/colleges/${id}`);
}

/**
 * 查询院校录取数据
 */
export async function fetchCollegeAdmission(
  collegeId: number,
  params: AdmissionQueryParams = {},
): Promise<CollegeAdmissionScore[]> {
  const searchParams = new URLSearchParams();

  if (params.province) searchParams.set('province', params.province);
  if (params.subjectType) searchParams.set('subjectType', params.subjectType);
  if (params.year) searchParams.set('year', String(params.year));

  const query = searchParams.toString();
  const url = `/colleges/${collegeId}/admission${query ? '?' + query : ''}`;

  return get<CollegeAdmissionScore[]>(url);
}

/**
 * 查询院校开设专业
 */
export async function fetchCollegeMajors(
  collegeId: number,
): Promise<CollegeMajorItem[]> {
  return get<CollegeMajorItem[]>(`/colleges/${collegeId}/majors`);
}

/**
 * 获取省份列表
 */
export async function fetchProvinces(): Promise<string[]> {
  return get<string[]>('/colleges/provinces');
}

/**
 * 获取院校类型列表
 */
export async function fetchCollegeTypes(): Promise<string[]> {
  return get<string[]>('/colleges/types');
}
