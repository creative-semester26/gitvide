import { Injectable, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { ErrorCode } from '../common/constants/error-code';
import { GithubProfile, UsersService } from '../users/users.service';
import { AuthenticatedUser, JwtPayload, TokenPair } from './jwt-payload';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';

// read:user - 프로필 조회 / repo - 비공개 저장소의 Issue·PR 조회 (팀원 B의 GitHub 연동에 필요)
const GITHUB_SCOPE = 'read:user repo';

/** GitHub /user 응답 중 실제로 사용하는 필드만 정의 */
interface GithubUserResponse {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
}

@Injectable()
export class AuthService {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly callbackUrl: string;
  private readonly refreshTokenTtlDays: number;

  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly users: UsersService,
  ) {
    // 설정 누락은 기동 시점에 바로 드러나도록 생성자에서 검증한다 (로그인 시도할 때 알게 되면 늦음)
    this.clientId = this.requireConfig('GITHUB_CLIENT_ID');
    this.clientSecret = this.requireConfig('GITHUB_CLIENT_SECRET');
    this.callbackUrl = this.requireConfig('GITHUB_CALLBACK_URL');
    this.refreshTokenTtlDays = Number(this.config.get('REFRESH_TOKEN_EXPIRES_DAYS') ?? 14);
  }

  /** CSRF 방어용 state 값. 콜백에서 쿠키에 저장된 값과 대조한다. */
  createState(): string {
    return randomBytes(32).toString('hex');
  }

  buildAuthorizeUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.callbackUrl,
      scope: GITHUB_SCOPE,
      state,
    });
    return `${GITHUB_AUTHORIZE_URL}?${params.toString()}`;
  }

  /**
   * GitHub이 돌려준 state와 우리가 쿠키에 심어둔 state를 대조한다.
   * 쿠키가 없거나 값이 다르면 우리 서버가 시작하지 않은 로그인 요청이므로 거부한다.
   */
  verifyState(cookieState: string | undefined, queryState: string | undefined): void {
    if (!cookieState || !queryState || !this.isEqual(cookieState, queryState)) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.OAUTH_STATE_MISMATCH,
        message: '유효하지 않은 로그인 요청입니다. 다시 시도해 주세요.',
      });
    }
  }

  /** 인가 코드 → 사용자 저장 → 우리 서비스 토큰 발급까지의 로그인 전체 흐름 */
  async loginWithGithubCode(code: string): Promise<TokenPair> {
    const githubToken = await this.exchangeCodeForToken(code);
    const profile = await this.fetchGithubProfile(githubToken);
    const user = await this.users.upsertFromGithub(profile);

    return this.issueTokens(user);
  }

  /**
   * Access 토큰(짧게)과 Refresh 토큰(길게)을 함께 발급한다.
   * Refresh 토큰은 원문을 반환하되 DB에는 해시만 저장하므로, 원문을 아는 쪽은 클라이언트뿐이다.
   */
  async issueTokens(user: User): Promise<TokenPair> {
    const payload: JwtPayload = { sub: user.id, githubId: user.githubId };
    const refreshToken = randomBytes(48).toString('hex');
    const refreshTokenExpiresAt = new Date(
      Date.now() + this.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
    );

    await this.users.setRefreshToken(user.id, this.hashToken(refreshToken), refreshTokenExpiresAt);

    return { accessToken: this.jwt.sign(payload), refreshToken, refreshTokenExpiresAt };
  }

  /**
   * Refresh 토큰으로 새 토큰 쌍을 발급한다(회전).
   * 매번 새 Refresh 토큰으로 교체하므로, 탈취된 토큰은 한 번 쓰이고 나면 무효가 된다.
   */
  async rotateTokens(refreshToken: string | undefined): Promise<TokenPair> {
    if (!refreshToken) {
      throw this.refreshTokenError();
    }

    const user = await this.users.findByRefreshTokenHash(this.hashToken(refreshToken));
    if (!user || !user.refreshTokenExpiresAt) {
      throw this.refreshTokenError();
    }

    if (user.refreshTokenExpiresAt.getTime() <= Date.now()) {
      // 만료된 토큰은 남겨둘 이유가 없으므로 정리하고 재로그인을 요구한다
      await this.users.setRefreshToken(user.id, null, null);
      throw new UnauthorizedException({
        errorCode: ErrorCode.TOKEN_EXPIRED,
        message: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
      });
    }

    return this.issueTokens(user);
  }

  /** Access 토큰 검증. JwtAuthGuard가 사용하며, 만료와 위조를 구분해 알려준다. */
  verifyAccessToken(token: string): AuthenticatedUser {
    try {
      const payload = this.jwt.verify<JwtPayload>(token);
      return { userId: payload.sub, githubId: payload.githubId };
    } catch (error) {
      if (error instanceof TokenExpiredError) {
        // 프론트엔드는 이 코드를 보고 /auth/refresh로 재발급을 시도한다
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

  private hashToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }

  /** 없는 토큰과 위조된 토큰을 같은 응답으로 처리해 토큰 존재 여부를 흘리지 않는다. */
  private refreshTokenError(): UnauthorizedException {
    return new UnauthorizedException({
      errorCode: ErrorCode.REFRESH_TOKEN_INVALID,
      message: '다시 로그인해 주세요.',
    });
  }

  private async exchangeCodeForToken(code: string): Promise<string> {
    const response = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
        redirect_uri: this.callbackUrl,
      }),
    });

    // GitHub은 코드 교환 실패도 HTTP 200 + { error: "bad_verification_code" } 로 응답하므로
    // 상태 코드만으로 판단하면 안 된다.
    const body = (await response.json()) as { access_token?: string; error?: string };
    if (!response.ok || !body.access_token) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.OAUTH_EXCHANGE_FAILED,
        message: 'GitHub 인증에 실패했습니다. 다시 로그인해 주세요.',
      });
    }

    return body.access_token;
  }

  private async fetchGithubProfile(githubToken: string): Promise<GithubProfile> {
    const response = await fetch(GITHUB_USER_URL, {
      headers: {
        Authorization: `Bearer ${githubToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'creative-semester26-dashboard',
      },
    });

    if (!response.ok) {
      throw new InternalServerErrorException({
        errorCode: ErrorCode.GITHUB_API_ERROR,
        message: 'GitHub 사용자 정보를 가져오지 못했습니다.',
      });
    }

    const user = (await response.json()) as GithubUserResponse;

    return {
      githubId: String(user.id),
      name: user.name ?? user.login, // 이름 미설정 계정이 많아 login으로 대체
      profileUrl: user.avatar_url,
      accessToken: githubToken,
    };
  }

  private requireConfig(key: string): string {
    const value = this.config.get<string>(key);
    if (!value) {
      throw new Error(`환경변수 ${key}가 설정되지 않았습니다. .env.example을 참고해 .env를 채워주세요.`);
    }
    return value;
  }

  private isEqual(a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
  }
}
