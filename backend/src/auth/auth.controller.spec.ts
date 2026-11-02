import { BadRequestException, INestApplication, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import { AddressInfo } from 'net';
import { ErrorCode } from '../common/constants/error-code';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { TransformInterceptor } from '../common/interceptors/transform.interceptor';
import { AuthController, resolveCookiePath } from './auth.controller';
import { AuthService } from './auth.service';

const FRONTEND_URL = 'http://localhost:3000';
const REFRESH_EXPIRES_AT = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

/** GitHub·DB 없이 컨트롤러의 쿠키·리다이렉트 처리만 확인하기 위한 가짜 AuthService */
const fakeAuthService = {
  createState: jest.fn(() => 'state-1'),
  buildAuthorizeUrl: jest.fn((state: string) => `https://github.com/login/oauth/authorize?state=${state}`),
  verifyState: jest.fn((cookieState?: string, queryState?: string) => {
    if (!cookieState || cookieState !== queryState) {
      throw new BadRequestException({ errorCode: ErrorCode.OAUTH_STATE_MISMATCH, message: 'state 불일치' });
    }
  }),
  loginWithGithubCode: jest.fn(async () => ({
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    refreshTokenExpiresAt: REFRESH_EXPIRES_AT,
  })),
  rotateTokens: jest.fn(async (refreshToken?: string) => {
    if (!refreshToken) {
      throw new UnauthorizedException({ errorCode: ErrorCode.REFRESH_TOKEN_INVALID, message: '재로그인 필요' });
    }
    return { accessToken: 'access-2', refreshToken: 'refresh-2', refreshTokenExpiresAt: REFRESH_EXPIRES_AT };
  }),
  logout: jest.fn(async () => undefined),
};

const configOf = (env: Record<string, string | undefined>) =>
  ({ get: (key: string) => ({ FRONTEND_URL, ...env })[key] }) as unknown as ConfigService;

/** main.ts와 같은 cookie-parser·전역 래핑·예외 필터로 컨트롤러를 띄운다 */
async function startApp(env: Record<string, string | undefined>) {
  const moduleRef = await Test.createTestingModule({
    controllers: [AuthController],
    providers: [
      { provide: AuthService, useValue: fakeAuthService },
      { provide: ConfigService, useValue: configOf(env) },
    ],
  }).compile();

  const app: INestApplication = moduleRef.createNestApplication({ logger: false });
  app.use(cookieParser());
  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${baseUrl}${path}`, { redirect: 'manual', ...init });
    return { status: response.status, location: response.headers.get('location'), cookies: response.headers.getSetCookie() };
  };
  return { app, request };
}

/** Set-Cookie 목록에서 이름으로 하나를 찾아 속성을 소문자 키로 나눈다 */
function cookie(setCookies: string[], name: string) {
  const raw = setCookies.find((c) => c.startsWith(`${name}=`));
  if (!raw) throw new Error(`${name} 쿠키가 없습니다: ${setCookies.join(' | ')}`);
  const [pair, ...attrs] = raw.split(';').map((s) => s.trim());
  const attributes = Object.fromEntries(
    attrs.map((a) => {
      const [key, ...rest] = a.split('=');
      return [key.toLowerCase(), rest.join('=') || true];
    }),
  );
  return { value: pair.slice(name.length + 1), ...attributes } as Record<string, string | boolean>;
}

describe('resolveCookiePath', () => {
  it('설정이 없거나 비어 있으면 기존 기본값 /auth를 쓴다', () => {
    expect(resolveCookiePath(undefined)).toBe('/auth');
    expect(resolveCookiePath('')).toBe('/auth');
  });

  it.each(['/auth', '/api/auth', '/v1/api/auth', '/my-app_1.0/auth'])('%s는 허용한다', (path) => {
    expect(resolveCookiePath(path)).toBe(path);
  });

  it.each([
    ['/', '너무 넓은 경로'],
    ['auth', '/로 시작하지 않음'],
    ['api/auth', '/로 시작하지 않음'],
    ['/api', '/auth로 끝나지 않음'],
    ['/api/auth/', '끝 슬래시'],
    ['/api/authx', '마지막 조각이 auth가 아님'],
    ['//auth', '빈 경로 조각'],
    ['/../auth', '상위 경로'],
    ['/./auth', '현재 경로'],
    ['/api/auth; Domain=evil.example', '쿠키 속성 주입'],
    ['/api auth', '공백'],
    ['/api/auth?x=1', '쿼리'],
    ['https://example.com/auth', '전체 URL'],
  ])('%s는 거부한다 (%s)', (path) => {
    expect(() => resolveCookiePath(path)).toThrow('AUTH_COOKIE_PATH');
  });

  it('잘못된 값이면 컨트롤러 생성(서버 기동) 단계에서 실패한다', () => {
    expect(
      () => new AuthController(fakeAuthService as unknown as AuthService, configOf({ AUTH_COOKIE_PATH: '/' })),
    ).toThrow('AUTH_COOKIE_PATH');
  });
});

describe.each([
  {
    title: '기본값(로컬 개발): AUTH_COOKIE_PATH 미설정',
    env: {},
    path: '/auth',
    secure: false,
  },
  {
    title: '프론트 프록시 배포: AUTH_COOKIE_PATH=/api/auth, NODE_ENV=production',
    env: { AUTH_COOKIE_PATH: '/api/auth', NODE_ENV: 'production' },
    path: '/api/auth',
    secure: true,
  },
])('AuthController 쿠키 (HTTP) — $title', ({ env, path, secure }) => {
  let app: INestApplication;
  let request: Awaited<ReturnType<typeof startApp>>['request'];

  beforeAll(async () => {
    ({ app, request } = await startApp(env));
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  /** HttpOnly·SameSite=Lax는 항상, Secure는 production에서만 */
  const expectSecurityAttributes = (c: Record<string, string | boolean>) => {
    expect(c.httponly).toBe(true);
    expect(c.samesite).toBe('Lax');
    expect(Boolean(c.secure)).toBe(secure);
  };

  it(`GET /auth/github: GitHub로 보내고 state 쿠키를 Path=${path}로 심는다`, async () => {
    const res = await request('/auth/github');

    expect(res.status).toBe(302);
    expect(res.location).toBe('https://github.com/login/oauth/authorize?state=state-1');
    const state = cookie(res.cookies, 'oauth_state');
    expect(state.value).toBe('state-1');
    expect(state.path).toBe(path);
    expect(state['max-age']).toBe('600');
    expectSecurityAttributes(state);
  });

  it('콜백 성공: state 쿠키를 같은 Path로 지우고 refresh 쿠키를 같은 Path로 심은 뒤 /auth/callback으로 보낸다', async () => {
    const res = await request('/auth/github/callback?code=code-1&state=state-1', {
      headers: { Cookie: 'oauth_state=state-1' },
    });

    expect(res.status).toBe(302);
    expect(res.location).toBe(`${FRONTEND_URL}/auth/callback`);
    expect(fakeAuthService.verifyState).toHaveBeenCalledWith('state-1', 'state-1');
    expect(fakeAuthService.loginWithGithubCode).toHaveBeenCalledWith('code-1');

    const clearedState = cookie(res.cookies, 'oauth_state');
    expect(clearedState.value).toBe('');
    expect(clearedState.path).toBe(path);
    expect(new Date(String(clearedState.expires)).getTime()).toBeLessThan(Date.now());

    const refresh = cookie(res.cookies, 'refresh_token');
    expect(refresh.value).toBe('refresh-1');
    expect(refresh.path).toBe(path);
    expect(new Date(String(refresh.expires)).toUTCString()).toBe(REFRESH_EXPIRES_AT.toUTCString());
    expectSecurityAttributes(refresh);
  });

  it('콜백에서 state가 다르면 refresh 쿠키 없이 로그인 화면으로 보낸다', async () => {
    const res = await request('/auth/github/callback?code=code-1&state=forged', {
      headers: { Cookie: 'oauth_state=state-1' },
    });

    expect(res.location).toBe(`${FRONTEND_URL}/login?error=${ErrorCode.OAUTH_STATE_MISMATCH}`);
    expect(res.cookies.some((c) => c.startsWith('refresh_token='))).toBe(false);
    expect(cookie(res.cookies, 'oauth_state').path).toBe(path);
    expect(fakeAuthService.loginWithGithubCode).not.toHaveBeenCalled();
  });

  it('콜백에 code가 없으면(동의 취소) 로그인 화면으로 보낸다', async () => {
    const res = await request('/auth/github/callback?state=state-1', { headers: { Cookie: 'oauth_state=state-1' } });

    expect(res.location).toBe(`${FRONTEND_URL}/login?error=${ErrorCode.OAUTH_EXCHANGE_FAILED}`);
    expect(fakeAuthService.loginWithGithubCode).not.toHaveBeenCalled();
  });

  it('POST /auth/refresh: refresh 쿠키로 재발급하고 회전된 쿠키를 같은 Path로 심는다', async () => {
    const res = await request('/auth/refresh', { method: 'POST', headers: { Cookie: 'refresh_token=refresh-1' } });

    expect(res.status).toBe(200);
    expect(fakeAuthService.rotateTokens).toHaveBeenCalledWith('refresh-1');
    const refresh = cookie(res.cookies, 'refresh_token');
    expect(refresh.value).toBe('refresh-2');
    expect(refresh.path).toBe(path);
    expectSecurityAttributes(refresh);
  });

  it('POST /auth/refresh: 쿠키가 없으면 401이고 쿠키를 심지 않는다', async () => {
    const res = await request('/auth/refresh', { method: 'POST' });

    expect(res.status).toBe(401);
    expect(res.cookies).toEqual([]);
  });

  it('POST /auth/logout: refresh 쿠키를 서비스에 넘기고 같은 Path·속성으로 지운다', async () => {
    const res = await request('/auth/logout', { method: 'POST', headers: { Cookie: 'refresh_token=refresh-2' } });

    expect(res.status).toBe(200);
    expect(fakeAuthService.logout).toHaveBeenCalledWith('refresh-2');
    const cleared = cookie(res.cookies, 'refresh_token');
    expect(cleared.value).toBe('');
    expect(cleared.path).toBe(path);
    expect(new Date(String(cleared.expires)).getTime()).toBeLessThan(Date.now());
    expectSecurityAttributes(cleared);
  });
});
