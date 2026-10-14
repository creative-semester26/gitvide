import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { TokenModule } from './token.module';

/**
 * GitHub OAuth 로그인, JWT 발급/갱신/만료, 로그아웃/세션 무효화 담당.
 * 3주차: OAuth 로그인 + Access/Refresh 토큰 발급·회전까지 구현. 로그아웃은 6주차.
 */
@Module({
  imports: [UsersModule, TokenModule],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
