import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

/** 사용자 정보 저장/조회 담당. JwtAuthGuard를 쓰기 위해 TokenModule을 import한다. */
@Module({
  imports: [TokenModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
