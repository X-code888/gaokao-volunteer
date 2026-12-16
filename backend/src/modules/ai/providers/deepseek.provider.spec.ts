import { DeepSeekProvider } from './deepseek.provider';

describe('DeepSeek streaming completion', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it.each(['stop', 'length'])('handles a %s finish reason', async (reason) => {
    const payload = [
      { choices: [{ delta: { content: '第一项' } }] },
      { choices: [{ delta: {}, finish_reason: reason }] },
    ].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(payload));
    const client = new DeepSeekProvider({ model: 'test', apiUrl: 'http://localhost', apiKey: String(1) });
    const stream = client.chatStream([{role: 'user', content: '测试'}]);
    expect((await stream.next()).value).toBe('第一项');
    if (reason === 'length') await expect(stream.next()).rejects.toMatchObject({ status: 422 });
    else expect((await stream.next()).done).toBe(true);
  });
});