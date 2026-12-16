import { VolunteerTableService } from './volunteer-table.service';

describe('VolunteerTableService ordering', () => {
  let service: VolunteerTableService;

  beforeEach(() => {
    service = new VolunteerTableService();
  });

  it('orders final entries by preference value instead of rush-stable grouping', () => {
    const table = service.generateVolunteerTableFromSelections(
      '北京',
      '物理',
      110000,
      undefined,
      undefined,
      [
        {
          type: '冲',
          item: {
            collegeName: '丽水学院',
            majorName: '土木工程',
            riskLevel: '冲',
            avgRank: 90000,
            avgScore: 520,
            admissionProbability: 45,
            strictestAdmissionProbability: 35,
            collegeProvince: '浙江',
            collegeCity: '丽水',
            collegeNature: '公办',
          },
        },
        {
          type: '稳',
          item: {
            collegeName: '江苏大学',
            majorName: '物联网工程',
            riskLevel: '稳',
            avgRank: 111412,
            avgScore: 510,
            admissionProbability: 63,
            strictestAdmissionProbability: 55,
            collegeProvince: '江苏',
            collegeCity: '镇江',
            collegeLevel: '省属重点',
            collegeNature: '公办',
            averageSalary: 19780,
            majorGroupMajors: ['物联网工程'],
          },
        },
      ],
    );

    expect(table?.entries[0]).toMatchObject({
      order: 1,
      collegeName: '江苏大学',
      type: '稳',
    });
    expect(table?.entries[1]).toMatchObject({
      order: 2,
      collegeName: '丽水学院',
      type: '冲',
    });
    expect(table?.entries[0].orderScore).toBeGreaterThan(table?.entries[1].orderScore || 0);
  });
});
