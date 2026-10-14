import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { EncryptionService } from './encryption.service';

const configWith = (key: string | undefined) => ({ get: () => key }) as unknown as ConfigService;
const validKey = randomBytes(32).toString('hex');

describe('EncryptionService', () => {
  let service: EncryptionService;

  beforeEach(() => {
    service = new EncryptionService(configWith(validKey));
  });

  it('암호화한 값을 그대로 복호화한다', () => {
    const token = 'gho_abcdefghijklmnopqrstuvwxyz1234567890';

    expect(service.decrypt(service.encrypt(token))).toBe(token);
  });

  it('암호문에 평문이 남지 않는다', () => {
    const encrypted = service.encrypt('gho_secret_value');

    expect(encrypted).not.toContain('gho_secret_value');
    expect(encrypted.startsWith('v1:')).toBe(true);
  });

  it('같은 값도 매번 다른 암호문이 된다 (IV 랜덤)', () => {
    expect(service.encrypt('same-token')).not.toBe(service.encrypt('same-token'));
  });

  it('값이 조작되면 복호화가 실패한다', () => {
    const [version, iv, tag, payload] = service.encrypt('gho_token').split(':');
    const tampered = [version, iv, tag, Buffer.from('other-value').toString('base64')].join(':');

    expect(() => service.decrypt(tampered)).toThrow();
  });

  it('다른 키로는 복호화할 수 없다', () => {
    const encrypted = service.encrypt('gho_token');
    const other = new EncryptionService(configWith(randomBytes(32).toString('hex')));

    expect(() => other.decrypt(encrypted)).toThrow();
  });

  it('암호화 전에 저장된 평문 값은 형식 오류로 걸러진다', () => {
    expect(() => service.decrypt('gho_plaintext_from_before')).toThrow();
  });

  it('키가 없거나 길이가 틀리면 기동 시점에 실패한다', () => {
    expect(() => new EncryptionService(configWith(undefined))).toThrow(/TOKEN_ENCRYPTION_KEY/);
    expect(() => new EncryptionService(configWith('abcd'))).toThrow(/32바이트/);
  });
});
