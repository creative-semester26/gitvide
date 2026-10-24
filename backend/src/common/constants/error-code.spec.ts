import { readFileSync } from 'fs';
import { join } from 'path';
import { ErrorCode } from './error-code';

describe('ErrorCode', () => {
  // 프론트 대응표가 이 문서를 기준으로 맞춰지므로, 코드를 추가하면 문서도 함께 갱신해야 한다
  const doc = readFileSync(join(__dirname, '../../../../docs/api/error-codes.md'), 'utf-8');

  it.each(Object.values(ErrorCode))('%s가 docs/api/error-codes.md에 정리되어 있다', (code) => {
    expect(doc).toContain(`\`${code}\``);
  });
});
