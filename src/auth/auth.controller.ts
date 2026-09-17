import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { ErrorCode } from '../common/constants/error-code';
import { AuthService } from './auth.service';

const STATE_COOKIE = 'oauth_state';
const STATE_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;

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
      path: '/auth',
    });

    res.redirect(this.authService.buildAuthorizeUrl(state));
  }

  /**
   * 2단계: GitHub이 인가 코드를 들고 돌아오는 지점.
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
    res.clearCookie(STATE_COOKIE, { path: '/auth' });

    try {
      this.authService.verifyState(req.cookies?.[STATE_COOKIE], state);

      if (!code) {
        // 사용자가 GitHub 동의 화면에서 취소한 경우 code 없이 돌아온다
        res.redirect(`${frontendUrl}/login?error=${ErrorCode.OAUTH_EXCHANGE_FAILED}`);
        return;
      }

      const { accessToken } = await this.authService.loginWithGithubCode(code);

      // TODO(3주차 JWT): Refresh 토큰 도입 시 Access 토큰도 쿼리스트링 대신 쿠키 전달로 옮길 것
      // (쿼리스트링은 브라우저 히스토리·리퍼러에 남는다)
      res.redirect(`${frontendUrl}/auth/callback?token=${accessToken}`);
    } catch (error) {
      res.redirect(`${frontendUrl}/login?error=${this.errorCodeOf(error)}`);
    }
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
