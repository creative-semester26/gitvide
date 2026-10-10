import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import { ErrorCode } from '../common/constants/error-code';
import { JwtPayload, VerifiedAccessToken } from './jwt-payload';

/**
 * 토큰의 생성·검증만 담당한다. DB를 모르기 때문에 UsersModule에 의존하지 않고,
 * 덕분에 JwtAuthGuard를 쓰는 모듈(Users, Projects, Tasks…)이 AuthModule과 순환 참조를 만들지 않는다.
 */
@Injectable()
export class TokenService {
  private readonly refreshTokenTtlDays: number;

  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
  ) {
    this.refreshTokenTtlDays = Number(this.config.get('REFRESH_TOKEN_EXPIRES_DAYS') ?? 14);
  }

  signAccessToken(payload: JwtPayload): string {
    return this.jwt.sign(payload);
  }

  /** 만료와 위조를 구분해 알려준다. 프론트는 만료일 때만 재발급을 시도한다. */
  verifyAccessToken(token: string): VerifiedAccessToken {
    try {
      const payload = this.jwt.verify<JwtPayload>(token);
      return { userId: payload.sub, githubId: payload.githubId, tokenVersion: payload.ver ?? 0 };
    } catch (error) {
      if (error instanceof TokenExpiredError) {
        throw new UnauthorizedException({
          errorCode: ErrorCode.TOKEN_EXPIRED,
          message: '토큰이 만료되었습니다.',
        });
      }
      throw new UnauthorizedException({
        errorCode: ErrorCode.TOKEN_INVALID,
        message: '유효하지 않은 토큰입니다.',
      });
    }
  }

  /** Refresh 토큰은 서명 대신 난수를 쓴다. 검증은 DB에 저장된 해시와 대조해서 한다. */
  createRefreshToken(): string {
    return randomBytes(48).toString('hex');
  }

  nextRefreshTokenExpiry(): Date {
    return new Date(Date.now() + this.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
  }

  hashToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }
}
