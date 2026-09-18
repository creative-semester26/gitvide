import { ExecutionContext } from '@nestjs/common';
import { ErrorCode } from '../../common/constants/error-code';
import { AuthenticatedUser } from '../jwt-payload';
import { TokenService } from '../token.service';
import { JwtAuthGuard } from './jwt-auth.guard';

const contextWith = (authorization?: string) => {
  const request: { headers: Record<string, string>; user?: AuthenticatedUser } = {
    headers: authorization ? { authorization } : {},
  };

  return {
    request,
    context: {
      switchToHttp: () => ({ getRequest: () => request }),
    } as ExecutionContext,
  };
};

describe('JwtAuthGuard', () => {
  const authenticated: AuthenticatedUser = { userId: 'user-1', githubId: '12345' };
  let verifyAccessToken: jest.Mock;
  let guard: JwtAuthGuard;

  beforeEach(() => {
    verifyAccessToken = jest.fn().mockReturnValue(authenticated);
    guard = new JwtAuthGuard({ verifyAccessToken } as unknown as TokenService);
  });

  it('Bearer 토큰을 검증하고 request.user를 채운다', () => {
    const { context, request } = contextWith('Bearer valid-token');

    expect(guard.canActivate(context)).toBe(true);
    expect(verifyAccessToken).toHaveBeenCalledWith('valid-token');
    expect(request.user).toEqual(authenticated);
  });

  it('스킴 대소문자는 가리지 않는다', () => {
    const { context } = contextWith('bearer valid-token');

    expect(guard.canActivate(context)).toBe(true);
  });

  it.each([
    ['헤더 없음', undefined],
    ['스킴 없음', 'valid-token'],
    ['다른 스킴', 'Basic dXNlcjpwYXNz'],
    ['토큰 없음', 'Bearer'],
  ])('%s이면 TOKEN_MISSING으로 거부한다', (_label, header) => {
    const { context } = contextWith(header);

    expect(() => guard.canActivate(context)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ errorCode: ErrorCode.TOKEN_MISSING }),
      }),
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });
});
