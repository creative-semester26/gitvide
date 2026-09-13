import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

/**
 * GitHub OAuth 로그인, JWT 발급/갱신/만료, 로그아웃/세션 무효화 담당.
 * 실제 구현은 3주차 예정 (로드맵 기준) — 2주차는 모듈 경계만 확정.
 */
@Module({
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
