import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { TokenService } from './token.service';

/**
 * 토큰 발급/검증과 JwtAuthGuard만 담는 모듈.
 * 인증이 필요한 모듈은 AuthModule 대신 이 모듈을 import한다 (순환 참조 방지).
 */
@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
        // @nestjs/jwt 11부터 expiresIn이 '30m' 같은 형식 문자열 타입이다. 환경변수는 string이라 단언한다
        signOptions: {
          expiresIn: (config.get<string>('JWT_EXPIRES_IN') ?? '30m') as JwtSignOptions['expiresIn'],
        },
      }),
    }),
  ],
  providers: [TokenService, JwtAuthGuard],
  exports: [TokenService, JwtAuthGuard],
})
export class TokenModule {}
