/**
 * 专业服务
 * 处理专业查询、专业详情、录取数据等功能
 */

import { get } from '@/utils/request';
import type {
  Major,
  MajorQueryParams,
  MajorListResponse,
  MajorAdmissionScore,
  AdmissionQueryParams,
  MajorCollege,
} from '@/types/major.type';

/**
 * 查询专业列表
 * GET /api/majors
 */
export async function getMajors(
  params: MajorQueryParams = {},
): Promise<MajorListResponse> {
  const searchParams = new URLSearchParams();

  if (params.keyword) searchParams.set('keyword', params.keyword);
  if (params.door) searchParams.set('door', params.door);
  if (params.category) searchParams.set('category', params.category);
  if (params.level) searchParams.set('level', params.level);
  if (params.page) searchParams.set('page', String(params.page));
  if (params.pageSize) searchParams.set('pageSize', String(params.pageSize));

  const query = searchParams.toString();
  const url = `/majors${query ? '?' + query : ''}`;

  return get<MajorListResponse>(url);
}

/**
 * 获取门类列表
 * GET /api/majors/doors
 */
export async function getDoors(): Promise<string[]> {
  return get<string[]>('/majors/doors');
}

/**
 * 获取专业类列表
 * GET /api/majors/categories
 */
export async function getCategories(door: string): Promise<string[]> {
  return get<string[]>(`/majors/categories?door=${encodeURIComponent(door)}`);
}

/**
 * 查询专业详情
 * GET /api/majors/:id
 */
export async function getMajorDetail(id: number): Promise<Major> {
  return get<Major>(`/majors/${id}`);
}

/**
 * 查询专业录取数据
 * GET /api/majors/:id/admission
 */
export async function getMajorAdmission(
  id: number,
  params: AdmissionQueryParams = {},
): Promise<MajorAdmissionScore[]> {
  const searchParams = new URLSearchParams();

  if (params.province) searchParams.set('province', params.province);
  if (params.subjectType) searchParams.set('subjectType', params.subjectType);
  if (params.year) searchParams.set('year', String(params.year));

  const query = searchParams.toString();
  const url = `/majors/${id}/admission${query ? '?' + query : ''}`;

  return get<MajorAdmissionScore[]>(url);
}

/**
 * 查询开设该专业的院校
 * GET /api/majors/:id/colleges
 */
export async function getMajorColleges(
  id: number,
): Promise<MajorCollege[]> {
  return get<MajorCollege[]>(`/majors/${id}/colleges`);
}

/**
 * 获取指定专业有录取数据的省份列表
 * GET /api/majors/:id/admission-provinces
 */
export async function getMajorAdmissionProvinces(
  id: number,
): Promise<string[]> {
  return get<string[]>(`/majors/${id}/admission-provinces`);
}
