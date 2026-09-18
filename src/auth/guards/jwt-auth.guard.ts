import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { ErrorCode } from '../../common/constants/error-code';
import { AuthenticatedUser } from '../jwt-payload';
import { TokenService } from '../token.service';

/**
 * Authorization: Bearer <accessToken>을 검증하고 request.user에 사용자 정보를 채운다.
 * 인증이 필요한 컨트롤러에 @UseGuards(JwtAuthGuard)로 붙여 쓴다.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly tokenService: TokenService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const token = this.extractBearerToken(request.headers.authorization);

    if (!token) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.TOKEN_MISSING,
        message: '로그인이 필요합니다.',
      });
    }

    request.user = this.tokenService.verifyAccessToken(token);
    return true;
  }

  private extractBearerToken(header: string | undefined): string | null {
    const [scheme, token] = header?.split(' ') ?? [];
    return scheme?.toLowerCase() === 'bearer' && token ? token : null;
  }
}
