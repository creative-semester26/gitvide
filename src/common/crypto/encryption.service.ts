import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12; // GCM 권장 길이
const VERSION = 'v1'; // 나중에 키/알고리즘을 바꿀 때 기존 값과 구분하기 위한 표식

/**
 * DB에 저장하는 민감한 값(GitHub access token)을 암호화한다.
 * 저장 형식: v1:{iv}:{authTag}:{ciphertext} (각각 base64)
 *
 * GCM을 쓰는 이유: 복호화 시 authTag 검증이 함께 이뤄지므로, 누군가 DB 값을 조작하면
 * 조용히 잘못된 평문이 나오는 대신 복호화가 실패한다.
 */
@Injectable()
export class EncryptionService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const rawKey = config.get<string>('TOKEN_ENCRYPTION_KEY');
    if (!rawKey) {
      throw new Error(
        '환경변수 TOKEN_ENCRYPTION_KEY가 설정되지 않았습니다. ' +
          '`node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"`로 생성해 .env에 넣어주세요.',
      );
    }

    this.key = Buffer.from(rawKey, 'hex');
    if (this.key.length !== KEY_BYTES) {
      throw new Error(
        `TOKEN_ENCRYPTION_KEY는 ${KEY_BYTES}바이트(hex 64자)여야 합니다. 현재 ${this.key.length}바이트.`,
      );
    }
  }

  encrypt(plainText: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);

    return [
      VERSION,
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      encrypted.toString('base64'),
    ].join(':');
  }

  decrypt(cipherText: string): string {
    const [version, iv, authTag, encrypted] = cipherText.split(':');
    if (version !== VERSION || !iv || !authTag || !encrypted) {
      // 암호화 적용 전에 저장된 평문 값이 남아 있는 경우도 여기로 온다 → 재로그인하면 해결된다
      throw new InternalServerErrorException(
        '저장된 토큰 형식이 올바르지 않습니다. 다시 로그인이 필요합니다.',
      );
    }

    const decipher = createDecipheriv(ALGORITHM, this.key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(authTag, 'base64'));

    return Buffer.concat([
      decipher.update(Buffer.from(encrypted, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }
}
