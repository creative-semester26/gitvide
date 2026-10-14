import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// $connect()는 호출하지 않음: Prisma Client는 첫 쿼리 시점에 지연 연결되므로,
// DB가 아직 준비되지 않은 환경(로컬 부트스트랩, 헬스체크 등)에서도 앱이 정상 기동한다.
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
