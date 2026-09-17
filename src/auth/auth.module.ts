import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

/**
 * GitHub OAuth 로그인, JWT 발급/갱신/만료, 로그아웃/세션 무효화 담당.
 * 3주차: OAuth 로그인 + Access 토큰 발급까지 구현. 갱신/만료·로그아웃은 후속 작업.
 */
@Module({
  imports: [
    UsersModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
        signOptions: { expiresIn: config.get<string>('JWT_EXPIRES_IN') ?? '1h' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard],
  // 인증이 필요한 모듈(Projects, Tasks 등)은 AuthModule을 import해서 JwtAuthGuard를 사용한다
  exports: [AuthService, JwtAuthGuard],
})
export class AuthModule {}
