import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { createHash } from 'crypto';
import { ErrorCode } from '../common/constants/error-code';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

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
    name: '구가영',
    profileUrl: null,
    accessToken: 'gho_test',
    createdAt: new Date(),
    refreshTokenHash: null,
    refreshTokenExpiresAt: null,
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
  let users: jest.Mocked<Pick<UsersService, 'setRefreshToken' | 'findByRefreshTokenHash'>>;

  beforeEach(() => {
    jwt = new JwtService({ secret: 'test-secret', signOptions: { expiresIn: '30m' } });
    users = {
      setRefreshToken: jest.fn().mockResolvedValue(undefined),
      findByRefreshTokenHash: jest.fn().mockResolvedValue(null),
    };

    const config = { get: (key: string) => ENV[key] } as ConfigService;
    service = new AuthService(config, jwt, users as unknown as UsersService);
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

    it('설정한 일수만큼 Refresh 만료 시각을 잡는다', async () => {
      const { refreshTokenExpiresAt } = await service.issueTokens(userFixture());

      const days = (refreshTokenExpiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      expect(days).toBeCloseTo(14, 1);
    });
  });

  describe('verifyAccessToken', () => {
    it('유효한 토큰에서 사용자 정보를 복원한다', async () => {
      const { accessToken } = await service.issueTokens(userFixture());

      expect(service.verifyAccessToken(accessToken)).toEqual({
        userId: 'user-1',
        githubId: '12345',
      });
    });

    it('만료된 토큰은 TOKEN_EXPIRED로 구분한다', () => {
      const expired = jwt.sign({ sub: 'user-1', githubId: '12345' }, { expiresIn: '-1s' });

      expect(() => service.verifyAccessToken(expired)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ errorCode: ErrorCode.TOKEN_EXPIRED }),
        }),
      );
    });

    it('위조된 토큰은 TOKEN_INVALID로 구분한다', () => {
      const forged = new JwtService({ secret: 'other-secret' }).sign({ sub: 'user-1' });

      expect(() => service.verifyAccessToken(forged)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ errorCode: ErrorCode.TOKEN_INVALID }),
        }),
      );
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
});
