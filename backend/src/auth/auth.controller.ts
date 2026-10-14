import { Controller, Get, HttpCode, HttpStatus, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { ErrorCode } from '../common/constants/error-code';
import { AuthService } from './auth.service';
import { TokenPair } from './jwt-payload';

const STATE_COOKIE = 'oauth_state';
const REFRESH_COOKIE = 'refresh_token';
const STATE_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;

// 두 쿠키 모두 /auth 이하 요청에만 실리면 충분하다 (다른 API는 Authorization 헤더를 쓴다)
const COOKIE_PATH = '/auth';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  /** 1단계: GitHub 인가 페이지로 보낸다. 프론트엔드의 "GitHub으로 로그인" 버튼이 이 주소로 이동시킨다. */
  @Get('github')
  redirectToGithub(@Res() res: Response): void {
    const state = this.authService.createState();

    res.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      // lax: GitHub에서 우리 콜백으로 되돌아오는 top-level 이동에는 쿠키가 실려야 하므로 strict를 쓸 수 없다
      sameSite: 'lax',
      secure: this.isProduction(),
      maxAge: STATE_COOKIE_MAX_AGE_MS,
      path: COOKIE_PATH,
    });

    res.redirect(this.authService.buildAuthorizeUrl(state));
  }

  /**
   * 2단계: GitHub이 인가 코드를 들고 돌아오는 지점.
   * Access 토큰은 URL에 남기지 않고, Refresh 쿠키만 심은 뒤 프론트가 /auth/refresh로 받아가게 한다.
   * 브라우저 리다이렉트 흐름이라 실패해도 JSON 대신 로그인 화면으로 돌려보낸다.
   */
  @Get('github/callback')
  async handleGithubCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const frontendUrl = this.frontendUrl();
    res.clearCookie(STATE_COOKIE, { path: COOKIE_PATH });

    try {
      this.authService.verifyState(req.cookies?.[STATE_COOKIE], state);

      if (!code) {
        // 사용자가 GitHub 동의 화면에서 취소한 경우 code 없이 돌아온다
        res.redirect(`${frontendUrl}/login?error=${ErrorCode.OAUTH_EXCHANGE_FAILED}`);
        return;
      }

      const tokens = await this.authService.loginWithGithubCode(code);
      this.setRefreshCookie(res, tokens);
      res.redirect(`${frontendUrl}/auth/callback`);
    } catch (error) {
      res.redirect(`${frontendUrl}/login?error=${this.errorCodeOf(error)}`);
    }
  }

  /**
   * Refresh 쿠키로 Access 토큰을 재발급한다.
   * 로그인 직후 최초 1회, 그리고 이후 TOKEN_EXPIRED를 받을 때마다 프론트에서 호출한다.
   * 호출할 때마다 Refresh 토큰도 새것으로 회전한다.
   */
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ accessToken: string }> {
    const tokens = await this.authService.rotateTokens(req.cookies?.[REFRESH_COOKIE]);
    this.setRefreshCookie(res, tokens);

    return { accessToken: tokens.accessToken };
  }

  /**
   * 로그아웃. 인증 가드를 두지 않는다: Access 토큰이 이미 만료됐어도 로그아웃은 성공해야 하기 때문이다.
   * 대상 사용자는 Refresh 쿠키로 찾고, 결과와 상관없이 쿠키를 지운다.
   */
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<null> {
    await this.authService.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isProduction(),
      path: COOKIE_PATH,
    });

    return null;
  }

  private setRefreshCookie(res: Response, tokens: TokenPair): void {
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isProduction(),
      expires: tokens.refreshTokenExpiresAt,
      path: COOKIE_PATH,
    });
  }

  private frontendUrl(): string {
    return this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:5173';
  }

  private isProduction(): boolean {
    return this.config.get<string>('NODE_ENV') === 'production';
  }

  private errorCodeOf(error: unknown): string {
    const response = (error as { response?: unknown })?.response;
    if (typeof response === 'object' && response && 'errorCode' in response) {
      return String((response as { errorCode: unknown }).errorCode);
    }
    return ErrorCode.INTERNAL_SERVER_ERROR;
  }
}
