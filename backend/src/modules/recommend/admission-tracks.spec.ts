import { RecommendService } from './recommend.service';

describe('admission tracks cache', () => {
  const rows = [{ province: '江苏', subjectType: '物理类', rawBatchName: '本科批', batchCategory: 'regular', count: 15n }];
  afterEach(() => { jest.useRealTimers(); });
  it('shares concurrent queries, isolates province and expires after five minutes', async () => {
    jest.useFakeTimers();
    const query = jest.fn().mockResolvedValue(rows);
    const service = new RecommendService({ $queryRawUnsafe: query } as any);
    const values = await Promise.all(Array.from({length: 10}, () => service.getAdmissionTracks('江苏')));
    expect(values[0][0].province).toBe('江苏');
    expect(query).toHaveBeenCalledTimes(1);
    await service.getAdmissionTracks();
    await service.getAdmissionTracks('江苏');
    expect(query).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(300001);
    await service.getAdmissionTracks('江苏');
    expect(query).toHaveBeenCalledTimes(3);
  });
  it('retries errors and empty datasets', async () => {
    const query = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]).mockResolvedValue(rows);
    const service = new RecommendService({ $queryRawUnsafe: query } as any);
    await expect(service.getAdmissionTracks()).rejects.toThrow('offline');
    expect(await service.getAdmissionTracks()).toEqual([]);
    expect(await service.getAdmissionTracks()).toHaveLength(1);
    expect(query).toHaveBeenCalledTimes(3);
  });
});