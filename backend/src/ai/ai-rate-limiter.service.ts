import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../common/constants/error-code';

/**
 * AI(OpenAI) 호출 비용 폭주를 막기 위한 최소 구현.
 *
 * 4주차 범위에서는 Redis 등 별도 인프라를 새로 구축하지 않고,
 * 단일 프로세스 in-memory sliding window로 사용자별 호출 횟수를 제한한다.
 * (다중 인스턴스로 수평 확장하면 인스턴스별로 따로 카운트되므로, 그 시점에는
 * Redis 등 공유 저장소 기반으로 교체가 필요하다 — 5주차 이후 과제로 남겨둔다.)
 */
@Injectable()
export class AiRateLimiterService {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly requestTimestamps = new Map<string, number[]>();

  constructor(config: ConfigService) {
    this.maxRequests = Number(config.get('AI_RATE_LIMIT_MAX') ?? 5);
    this.windowMs = Number(config.get('AI_RATE_LIMIT_WINDOW_MS') ?? 60_000);
  }

  /**
   * userId 기준으로 호출 1회를 소비한다. 윈도우 내 허용 횟수를 넘으면 예외를 던진다.
   * AI를 실제로 호출하기 직전에 불러야 한다.
   */
  consume(userId: string): void {
    const now = Date.now();
    const windowStart = now - this.windowMs;

    const timestamps = (this.requestTimestamps.get(userId) ?? []).filter(
      (timestamp) => timestamp > windowStart,
    );

    if (timestamps.length >= this.maxRequests) {
      this.requestTimestamps.set(userId, timestamps);
      throw new HttpException(
        {
          errorCode: ErrorCode.AI_RATE_LIMIT_EXCEEDED,
          message: `AI 호출 횟수 제한을 초과했습니다. 잠시 후 다시 시도해 주세요. (최대 ${this.maxRequests}회 / ${
            this.windowMs / 1000
          }초)`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    timestamps.push(now);
    this.requestTimestamps.set(userId, timestamps);
  }
}
