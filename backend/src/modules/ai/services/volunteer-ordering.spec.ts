import { getVolunteerOrderScore, sortVolunteerCandidatesByPreference } from './volunteer-ordering';

describe('volunteer ordering', () => {
  const context = {
    userRank: 110000,
    subjectType: '物理',
    familyCondition: '普通',
  };

  it('puts a high-value stable Jiangsu University option before a lower-value rush option', () => {
    const lishuiRush = {
      collegeName: '丽水学院',
      majorName: '土木工程',
      riskLevel: '冲',
      avgRank: 90000,
      admissionProbability: 45,
      strictestAdmissionProbability: 35,
      collegeProvince: '浙江',
      collegeCity: '丽水',
      collegeNature: '公办',
      majorGroupMajors: ['数学与应用数学', '自动化', '土木工程', '物理学'],
    };
    const jiangsuStable = {
      collegeName: '江苏大学',
      majorName: '物联网工程',
      riskLevel: '稳',
      avgRank: 111412,
      admissionProbability: 63,
      strictestAdmissionProbability: 55,
      collegeProvince: '江苏',
      collegeCity: '镇江',
      collegeLevel: '省属重点',
      collegeNature: '公办',
      averageSalary: 19780,
      majorGroupMajors: ['物联网工程'],
    };

    const ordered = sortVolunteerCandidatesByPreference([lishuiRush, jiangsuStable], context);

    expect(ordered[0].collegeName).toBe('江苏大学');
    expect(getVolunteerOrderScore(jiangsuStable, context).orderScore)
      .toBeGreaterThan(getVolunteerOrderScore(lishuiRush, context).orderScore);
  });

  it('does not put a low-value 95 percent option first by probability alone', () => {
    const lowValueSafe = {
      collegeName: '普通保底学院',
      majorName: '土木工程',
      riskLevel: '保',
      avgRank: 180000,
      admissionProbability: 95,
      strictestAdmissionProbability: 90,
      collegeNature: '民办',
      majorGroupMajors: ['土木工程'],
    };
    const betterStable = {
      collegeName: '江苏大学',
      majorName: '物联网工程',
      riskLevel: '稳',
      avgRank: 111412,
      admissionProbability: 72,
      strictestAdmissionProbability: 58,
      collegeLevel: '省属重点',
      collegeNature: '公办',
      averageSalary: 19780,
    };

    const ordered = sortVolunteerCandidatesByPreference([lowValueSafe, betterStable], context);

    expect(ordered[0].collegeName).toBe('江苏大学');
  });
});
