import { ConfigService } from '@nestjs/config';
import { AiRateLimiterService } from './ai-rate-limiter.service';

const ENV: Record<string, string> = {
  AI_RATE_LIMIT_MAX: '3',
  AI_RATE_LIMIT_WINDOW_MS: '1000',
};

describe('AiRateLimiterService', () => {
  let service: AiRateLimiterService;
  let now: number;

  beforeEach(() => {
    now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    const config = { get: (key: string) => ENV[key] } as ConfigService;
    service = new AiRateLimiterService(config);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('윈도우 내 허용 횟수까지는 통과시킨다', () => {
    expect(() => service.consume('user-1')).not.toThrow();
    expect(() => service.consume('user-1')).not.toThrow();
    expect(() => service.consume('user-1')).not.toThrow();
  });

  it('허용 횟수를 초과하면 429와 AI_RATE_LIMIT_EXCEEDED로 거부한다', () => {
    service.consume('user-1');
    service.consume('user-1');
    service.consume('user-1');

    expect(() => service.consume('user-1')).toThrow();
    try {
      service.consume('user-1');
      fail('should have thrown');
    } catch (error: any) {
      expect(error.getStatus()).toBe(429);
      expect(error.response).toMatchObject({ errorCode: 'AI_RATE_LIMIT_EXCEEDED' });
    }
  });

  it('사용자별로 독립적으로 카운트한다', () => {
    service.consume('user-1');
    service.consume('user-1');
    service.consume('user-1');

    expect(() => service.consume('user-2')).not.toThrow();
  });

  it('윈도우가 지나면 다시 호출할 수 있다', () => {
    service.consume('user-1');
    service.consume('user-1');
    service.consume('user-1');
    expect(() => service.consume('user-1')).toThrow();

    now += 1001;

    expect(() => service.consume('user-1')).not.toThrow();
  });
});
