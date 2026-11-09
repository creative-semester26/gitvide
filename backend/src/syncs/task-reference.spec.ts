import { extractTaskReferences } from './task-reference';

describe('extractTaskReferences - 매핑 자동 인식 규칙', () => {
  const id = 'cm3x1abcdefghijklmnop';

  it.each([
    ['Task: <id>', `Task: ${id}`],
    ['소문자·공백', `task :  ${id}`],
    ['문장 중간', `로그인 구현 (Task:${id}) 완료`],
    ['대문자 id도 소문자로', `TASK: ${id.toUpperCase()}`],
  ])('본문 %s', (_label, body) => {
    expect(extractTaskReferences({ body })).toEqual([id]);
  });

  it.each([
    ['task/<id>', `task/${id}`],
    ['task/<id>-설명', `task/${id}-login-page`],
    ['task-<id>-설명', `task-${id}-login`],
    ['Task/ 대문자', `Task/${id}`],
  ])('브랜치 %s', (_label, branch) => {
    expect(extractTaskReferences({ branch })).toEqual([id]);
  });

  it('본문 → 브랜치 순서, 중복 없이 여러 개를 돌려준다', () => {
    expect(
      extractTaskReferences({ body: `Task: aaa\nTask: bbb\nTask: aaa`, branch: 'task/ccc-x' }),
    ).toEqual(['aaa', 'bbb', 'ccc']);
  });

  it.each([
    ['feature/로그인', { branch: 'feature/login' }],
    ['중간의 task/', { branch: 'feature/task/abc' }],
    ['tasks 단어', { body: 'tasks: none' }],
    ['multitask: 붙은 단어', { body: 'multitask: abc' }],
    ['빈 값', { body: null, branch: null }],
  ])('표기가 없으면 빈 배열 (%s)', (_label, source) => {
    expect(extractTaskReferences(source)).toEqual([]);
  });
});
