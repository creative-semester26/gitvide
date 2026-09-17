import { Injectable, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { randomBytes, timingSafeEqual } from 'crypto';
import { ErrorCode } from '../common/constants/error-code';
import { GithubProfile, UsersService } from '../users/users.service';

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

  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly users: UsersService,
  ) {
    // 설정 누락은 기동 시점에 바로 드러나도록 생성자에서 검증한다 (로그인 시도할 때 알게 되면 늦음)
    this.clientId = this.requireConfig('GITHUB_CLIENT_ID');
    this.clientSecret = this.requireConfig('GITHUB_CLIENT_SECRET');
    this.callbackUrl = this.requireConfig('GITHUB_CALLBACK_URL');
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

  /** 인가 코드 → 사용자 저장 → 우리 서비스 JWT 발급까지의 로그인 전체 흐름 */
  async loginWithGithubCode(code: string): Promise<{ user: User; accessToken: string }> {
    const githubToken = await this.exchangeCodeForToken(code);
    const profile = await this.fetchGithubProfile(githubToken);
    const user = await this.users.upsertFromGithub(profile);

    return { user, accessToken: this.issueAccessToken(user) };
  }

  /** 우리 서비스의 인증 토큰. 검증은 3주차 JwtAuthGuard에서 사용한다. */
  issueAccessToken(user: User): string {
    return this.jwt.sign({ sub: user.id, githubId: user.githubId });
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
