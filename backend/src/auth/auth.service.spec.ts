import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { createHash } from 'crypto';
import { ErrorCode } from '../common/constants/error-code';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';

const ENV: Record<string, string> = {
  GITHUB_CLIENT_ID: 'client-id',
  GITHUB_CLIENT_SECRET: 'client-secret',
  GITHUB_CALLBACK_URL: 'http://localhost:3000/auth/github/callback',
  REFRESH_TOKEN_EXPIRES_DAYS: '14',
};

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const userFixture = (overrides: Partial<User> = {}): User =>
  ({
    id: 'user-1',
    githubId: '12345',
    githubLogin: 'gayeong',
    name: '구가영',
    profileUrl: null,
    accessToken: 'gho_test',
    createdAt: new Date(),
    refreshTokenHash: null,
    refreshTokenExpiresAt: null,
    tokenVersion: 0,
    ...overrides,
  }) as User;

/** 던져진 예외에서 공통 응답 형식의 errorCode를 꺼낸다 */
const errorCodeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    throw new Error('예외가 발생하지 않았습니다');
  } catch (error) {
    return (error as { response?: { errorCode?: string } }).response?.errorCode ?? 'NONE';
  }
};

describe('AuthService', () => {
  let service: AuthService;
  let jwt: JwtService;
  let users: jest.Mocked<
    Pick<UsersService, 'setRefreshToken' | 'findByRefreshTokenHash' | 'revokeSessions'>
  >;

  beforeEach(() => {
    const config = { get: (key: string) => ENV[key] } as ConfigService;
    jwt = new JwtService({ secret: 'test-secret', signOptions: { expiresIn: '30m' } });
    users = {
      setRefreshToken: jest.fn().mockResolvedValue(undefined),
      findByRefreshTokenHash: jest.fn().mockResolvedValue(null),
      revokeSessions: jest.fn().mockResolvedValue(undefined),
    };

    service = new AuthService(
      config,
      new TokenService(config, jwt),
      users as unknown as UsersService,
    );
  });

  describe('issueTokens', () => {
    it('Refresh 토큰 원문이 아니라 해시를 저장한다', async () => {
      const tokens = await service.issueTokens(userFixture());

      expect(users.setRefreshToken).toHaveBeenCalledWith(
        'user-1',
        sha256(tokens.refreshToken),
        expect.any(Date),
      );
      // 원문이 인자로 넘어가지 않았는지 확인
      expect(users.setRefreshToken.mock.calls[0]).not.toContain(tokens.refreshToken);
    });

    it('Access 토큰에 사용자 식별자를 담는다', async () => {
      const { accessToken } = await service.issueTokens(userFixture());

      expect(jwt.verify(accessToken)).toMatchObject({ sub: 'user-1', githubId: '12345' });
    });

    it('Access 토큰에 현재 세션 버전을 담는다', async () => {
      const { accessToken } = await service.issueTokens(userFixture({ tokenVersion: 2 }));

      expect(jwt.verify(accessToken)).toMatchObject({ ver: 2 });
    });

    it('설정한 일수만큼 Refresh 만료 시각을 잡는다', async () => {
      const { refreshTokenExpiresAt } = await service.issueTokens(userFixture());

      const days = (refreshTokenExpiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      expect(days).toBeCloseTo(14, 1);
    });
  });

  describe('rotateTokens', () => {
    it('쿠키가 없으면 거부한다', async () => {
      expect(await errorCodeOf(service.rotateTokens(undefined))).toBe(
        ErrorCode.REFRESH_TOKEN_INVALID,
      );
    });

    it('DB에 없는 토큰은 거부한다', async () => {
      users.findByRefreshTokenHash.mockResolvedValue(null);

      expect(await errorCodeOf(service.rotateTokens('unknown'))).toBe(
        ErrorCode.REFRESH_TOKEN_INVALID,
      );
      // 원문이 아니라 해시로 조회하는지 확인
      expect(users.findByRefreshTokenHash).toHaveBeenCalledWith(sha256('unknown'));
    });

    it('만료된 Refresh 토큰은 TOKEN_EXPIRED로 거부하고 DB에서 지운다', async () => {
      users.findByRefreshTokenHash.mockResolvedValue(
        userFixture({
          refreshTokenHash: sha256('old'),
          refreshTokenExpiresAt: new Date(Date.now() - 1000),
        }),
      );

      expect(await errorCodeOf(service.rotateTokens('old'))).toBe(ErrorCode.TOKEN_EXPIRED);
      expect(users.setRefreshToken).toHaveBeenCalledWith('user-1', null, null);
    });

    it('유효하면 Refresh 토큰까지 새것으로 회전한다', async () => {
      users.findByRefreshTokenHash.mockResolvedValue(
        userFixture({
          refreshTokenHash: sha256('old'),
          refreshTokenExpiresAt: new Date(Date.now() + 60_000),
        }),
      );

      const tokens = await service.rotateTokens('old');

      expect(tokens.refreshToken).not.toBe('old');
      expect(users.setRefreshToken).toHaveBeenCalledWith(
        'user-1',
        sha256(tokens.refreshToken),
        expect.any(Date),
      );
    });
  });

  describe('logout', () => {
    it('Refresh 토큰의 주인 세션을 모두 끊는다', async () => {
      users.findByRefreshTokenHash.mockResolvedValue(userFixture());

      await service.logout('current');

      expect(users.findByRefreshTokenHash).toHaveBeenCalledWith(sha256('current'));
      expect(users.revokeSessions).toHaveBeenCalledWith('user-1');
    });

    it('쿠키가 없으면 조회 없이 성공으로 끝낸다', async () => {
      await expect(service.logout(undefined)).resolves.toBeUndefined();

      expect(users.findByRefreshTokenHash).not.toHaveBeenCalled();
      expect(users.revokeSessions).not.toHaveBeenCalled();
    });

    it('이미 무효인 토큰이어도 실패로 보지 않는다', async () => {
      users.findByRefreshTokenHash.mockResolvedValue(null);

      await expect(service.logout('stale')).resolves.toBeUndefined();
      expect(users.revokeSessions).not.toHaveBeenCalled();
    });
  });

  describe('verifyState', () => {
    it('쿠키와 쿼리 state가 다르면 거부한다', () => {
      expect(() => service.verifyState('aaa', 'bbb')).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ errorCode: ErrorCode.OAUTH_STATE_MISMATCH }),
        }),
      );
    });

    it('쿠키가 없으면 거부한다', () => {
      expect(() => service.verifyState(undefined, 'bbb')).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ errorCode: ErrorCode.OAUTH_STATE_MISMATCH }),
        }),
      );
    });

    it('일치하면 통과한다', () => {
      const state = service.createState();

      expect(() => service.verifyState(state, state)).not.toThrow();
    });
  });

  describe('buildAuthorizeUrl', () => {
    it('GitHub 인가 URL에 client_id·redirect_uri·scope·state를 담는다', () => {
      const url = new URL(service.buildAuthorizeUrl('state-value'));

      expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
      expect(url.searchParams.get('client_id')).toBe('client-id');
      expect(url.searchParams.get('redirect_uri')).toBe(ENV.GITHUB_CALLBACK_URL);
      expect(url.searchParams.get('scope')).toBe('read:user repo');
      expect(url.searchParams.get('state')).toBe('state-value');
    });
  });
});
