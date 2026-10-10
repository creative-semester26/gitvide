import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ErrorCode } from '../common/constants/error-code';
import { TokenService } from './token.service';

describe('TokenService', () => {
  const config = { get: (key: string) => ({ REFRESH_TOKEN_EXPIRES_DAYS: '14' })[key] } as ConfigService;
  let jwt: JwtService;
  let service: TokenService;

  beforeEach(() => {
    jwt = new JwtService({ secret: 'test-secret', signOptions: { expiresIn: '30m' } });
    service = new TokenService(config, jwt);
  });

  describe('verifyAccessToken', () => {
    it('유효한 토큰에서 사용자 정보를 복원한다', () => {
      const token = service.signAccessToken({ sub: 'user-1', githubId: '12345' });

      expect(service.verifyAccessToken(token)).toEqual({
        userId: 'user-1',
        githubId: '12345',
        tokenVersion: 0,
      });
    });

    it('세션 버전(ver)을 함께 복원한다', () => {
      const token = service.signAccessToken({ sub: 'user-1', githubId: '12345', ver: 3 });

      expect(service.verifyAccessToken(token)).toMatchObject({ tokenVersion: 3 });
    });

    it('만료된 토큰은 TOKEN_EXPIRED로 구분한다', () => {
      const expired = jwt.sign({ sub: 'user-1', githubId: '12345' }, { expiresIn: '-1s' });

      expect(() => service.verifyAccessToken(expired)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ errorCode: ErrorCode.TOKEN_EXPIRED }),
        }),
      );
    });

    it('다른 키로 서명된 토큰은 TOKEN_INVALID로 구분한다', () => {
      const forged = new JwtService({ secret: 'other-secret' }).sign({ sub: 'user-1' });

      expect(() => service.verifyAccessToken(forged)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ errorCode: ErrorCode.TOKEN_INVALID }),
        }),
      );
    });

    it('토큰 형식이 아니면 TOKEN_INVALID로 구분한다', () => {
      expect(() => service.verifyAccessToken('not-a-jwt')).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ errorCode: ErrorCode.TOKEN_INVALID }),
        }),
      );
    });
  });

  describe('createRefreshToken', () => {
    it('호출할 때마다 다른 값을 만든다', () => {
      expect(service.createRefreshToken()).not.toBe(service.createRefreshToken());
    });
  });
});
