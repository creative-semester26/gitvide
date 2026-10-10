import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { ErrorCode } from '../../common/constants/error-code';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../jwt-payload';
import { TokenService } from '../token.service';

/**
 * Authorization: Bearer <accessToken>을 검증하고 request.user에 사용자 정보를 채운다.
 * 인증이 필요한 컨트롤러에 @UseGuards(JwtAuthGuard)로 붙여 쓴다.
 *
 * 서명 검증 뒤 User.tokenVersion을 대조해 로그아웃된 세션의 토큰을 만료 전에 거부한다.
 * UsersService 대신 전역 PrismaService를 직접 써서 UsersModule과의 순환 참조를 피한다.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokenService: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const token = this.extractBearerToken(request.headers.authorization);

    if (!token) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.TOKEN_MISSING,
        message: '로그인이 필요합니다.',
      });
    }

    const { tokenVersion, ...user } = this.tokenService.verifyAccessToken(token);
    await this.assertSessionActive(user.userId, tokenVersion);

    request.user = user;
    return true;
  }

  /**
   * 로그아웃으로 버전이 바뀐 토큰은 TOKEN_EXPIRED로 응답한다.
   * 프론트는 이 코드에서 재발급을 시도하고, Refresh 토큰도 지워졌으므로 그 재발급이 실패해 로그인 화면으로 간다.
   */
  private async assertSessionActive(userId: string, tokenVersion: number): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { tokenVersion: true },
    });

    if (!user) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.TOKEN_INVALID,
        message: '유효하지 않은 토큰입니다.',
      });
    }

    if (user.tokenVersion !== tokenVersion) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.TOKEN_EXPIRED,
        message: '로그아웃된 세션입니다. 다시 로그인해 주세요.',
      });
    }
  }

  private extractBearerToken(header: string | undefined): string | null {
    const [scheme, token] = header?.split(' ') ?? [];
    return scheme?.toLowerCase() === 'bearer' && token ? token : null;
  }
}
