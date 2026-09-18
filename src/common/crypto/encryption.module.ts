import { Module } from '@nestjs/common';
import { EncryptionService } from './encryption.service';

/** DB 저장용 암복호화. 민감한 컬럼을 다루는 모듈에서 import한다. */
@Module({
  providers: [EncryptionService],
  exports: [EncryptionService],
})
export class EncryptionModule {}
