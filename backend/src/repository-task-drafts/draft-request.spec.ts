import { BadRequestException } from '@nestjs/common';
import { DOCUMENT_MAX_COUNT } from '../ai/repository-task-draft';
import { ErrorCode } from '../common/constants/error-code';
import { parseDocumentPaths } from './draft-request';

const errorOf = (body: unknown) => {
  try {
    parseDocumentPaths(body);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as { errorCode: string; message: string };
  }
  throw new Error('BadRequestException이 나야 한다');
};

describe('parseDocumentPaths (POST .../repository-task-drafts 본문, 11회차 B)', () => {
  it.each([
    ['본문 없음(undefined)', undefined],
    ['null', null],
    ['빈 객체', {}],
    ['documentPaths 없음 + 다른 필드(기존처럼 무시)', { description: '무시된다' }],
    ['documentPaths: undefined', { documentPaths: undefined }],
    ['documentPaths: null', { documentPaths: null }],
    ['documentPaths: []', { documentPaths: [] }],
    ['객체가 아닌 본문(문자열)', 'docs/plan.md'],
    ['배열 본문', ['docs/plan.md']],
  ])('%s이면 빈 배열(문서 기능 이전과 같은 요청)', (_label, body) => {
    expect(parseDocumentPaths(body)).toEqual([]);
  });

  it('1~3개 경로를 순서대로 돌려준다', () => {
    expect(parseDocumentPaths({ documentPaths: ['docs/plan.md'] })).toEqual(['docs/plan.md']);
    expect(parseDocumentPaths({ documentPaths: ['b.md', 'notes/회의 1.TXT', 'a/c.md'] })).toEqual([
      'b.md',
      'notes/회의 1.TXT',
      'a/c.md',
    ]);
  });

  it('같은 경로는 하나로 합치고, 합친 뒤 개수를 센다', () => {
    expect(
      parseDocumentPaths({ documentPaths: ['docs/a.md', 'docs/a.md', 'docs/b.md', 'docs/c.md', 'docs/b.md'] }),
    ).toEqual(['docs/a.md', 'docs/b.md', 'docs/c.md']);
  });

  it(`서로 다른 경로가 ${DOCUMENT_MAX_COUNT}개를 넘으면 400 VALIDATION_ERROR`, () => {
    expect(errorOf({ documentPaths: ['a.md', 'b.md', 'c.md', 'd.md'] })).toEqual({
      errorCode: ErrorCode.VALIDATION_ERROR,
      message: '분석에 추가할 문서는 최대 3개까지 고를 수 있습니다.',
    });
  });

  it.each([
    ['문자열', 'docs/plan.md'],
    ['객체', { path: 'docs/plan.md' }],
    ['숫자', 1],
  ])('documentPaths가 배열이 아니면(%s) 400', (_label, documentPaths) => {
    expect(errorOf({ documentPaths }).errorCode).toBe(ErrorCode.VALIDATION_ERROR);
  });

  it.each([
    ['숫자', [1]],
    ['null', [null]],
    ['객체', [{ path: 'a.md' }]],
    ['문자열과 숫자 섞임', ['a.md', 2]],
  ])('항목이 문자열이 아니면(%s) 400', (_label, documentPaths) => {
    expect(errorOf({ documentPaths }).errorCode).toBe(ErrorCode.VALIDATION_ERROR);
  });

  it.each([
    ['빈 문자열', '', '문서 경로 형식이 올바르지 않습니다'],
    ['절대 경로', '/docs/plan.md', '문서 경로 형식이 올바르지 않습니다'],
    ['상위 폴더', 'docs/../plan.md', '문서 경로 형식이 올바르지 않습니다'],
    ['백슬래시', 'docs\\plan.md', '문서 경로 형식이 올바르지 않습니다'],
    ['빈 단계', 'docs//plan.md', '문서 경로 형식이 올바르지 않습니다'],
    ['제어문자', 'docs/pl\tan.md', '문서 경로 형식이 올바르지 않습니다'],
    ['앞뒤 공백', ' docs/plan.md', '문서 경로 형식이 올바르지 않습니다'],
    ['다른 확장자', 'src/main.ts', '.md 또는 .txt 문서만'],
    ['생성물 폴더', 'dist/notes.md', '이 문서는 분석에 추가할 수 없습니다'],
    ['민감한 이름', 'docs/secret.md', '이 문서는 분석에 추가할 수 없습니다'],
  ])('%s 경로는 400', (_label, path, message) => {
    const error = errorOf({ documentPaths: ['docs/ok.md', path] });

    expect(error.errorCode).toBe(ErrorCode.VALIDATION_ERROR);
    expect(error.message).toContain(message);
  });
});
