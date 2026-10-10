import { ExecutionContext } from '@nestjs/common';
import { ErrorCode } from '../../common/constants/error-code';
import { PrismaService } from '../../prisma/prisma.service';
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
  let findUnique: jest.Mock;
  let guard: JwtAuthGuard;

  beforeEach(() => {
    verifyAccessToken = jest.fn().mockReturnValue({ ...authenticated, tokenVersion: 0 });
    findUnique = jest.fn().mockResolvedValue({ tokenVersion: 0 });
    guard = new JwtAuthGuard(
      { verifyAccessToken } as unknown as TokenService,
      { user: { findUnique } } as unknown as PrismaService,
    );
  });

  it('Bearer 토큰을 검증하고 request.user를 채운다', async () => {
    const { context, request } = contextWith('Bearer valid-token');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verifyAccessToken).toHaveBeenCalledWith('valid-token');
    expect(request.user).toEqual(authenticated);
  });

  it('스킴 대소문자는 가리지 않는다', async () => {
    const { context } = contextWith('bearer valid-token');

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('로그아웃으로 세션 버전이 바뀐 토큰은 TOKEN_EXPIRED로 거부한다', async () => {
    findUnique.mockResolvedValue({ tokenVersion: 1 });
    const { context, request } = contextWith('Bearer valid-token');

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { errorCode: ErrorCode.TOKEN_EXPIRED },
    });
    expect(request.user).toBeUndefined();
  });

  it('탈퇴 등으로 사용자가 없으면 TOKEN_INVALID로 거부한다', async () => {
    findUnique.mockResolvedValue(null);
    const { context } = contextWith('Bearer valid-token');

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { errorCode: ErrorCode.TOKEN_INVALID },
    });
  });

  it.each([
    ['헤더 없음', undefined],
    ['스킴 없음', 'valid-token'],
    ['다른 스킴', 'Basic dXNlcjpwYXNz'],
    ['토큰 없음', 'Bearer'],
  ])('%s이면 TOKEN_MISSING으로 거부한다', async (_label, header) => {
    const { context } = contextWith(header);

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { errorCode: ErrorCode.TOKEN_MISSING },
    });
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });
});
