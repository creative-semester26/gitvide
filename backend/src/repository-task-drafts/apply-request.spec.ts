import { HttpException } from '@nestjs/common';
import { DRAFT_MAX_TASKS, DRAFT_TASK_TITLE_MAX_LENGTH } from '../ai/repository-task-draft';
import { ErrorCode } from '../common/constants/error-code';
import { collectIssueNumbers, parseApplyRequest } from './apply-request';

const node = (title: unknown, issueNumbers: unknown = [], children: unknown = []) => ({
  title,
  issueNumbers,
  children,
});

const body = (tasks: unknown, repositoryFullName: unknown = 'creative-semester26/backend') => ({
  repositoryFullName,
  tasks,
});

/** depth 단계 일직선 트리 */
const chain = (depth: number) => {
  let current = node(`L${depth}`);
  for (let level = depth - 1; level >= 1; level--) current = node(`L${level}`, [], [current]);
  return current;
};

const errorOf = (input: unknown) => {
  try {
    parseApplyRequest(input);
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    return {
      status: exception.getStatus(),
      ...(exception.getResponse() as { errorCode: string; message: string }),
    };
  }
  throw new Error('검증 오류가 나지 않았다');
};

describe('parseApplyRequest (초안 저장 요청 검증)', () => {
  it('올바른 요청은 계층 구조와 Issue 번호를 그대로 돌려주고, 제목 앞뒤 공백만 지운다', () => {
    const result = parseApplyRequest(
      body([
        node('  인증 기능 ', [], [node('OAuth 콜백 구현', [12]), node('JWT 발급', [])]),
        node('문서', [20, 3]),
      ], '  creative-semester26/backend '),
    );

    expect(result).toEqual({
      repositoryFullName: 'creative-semester26/backend',
      tasks: [
        {
          title: '인증 기능',
          issueNumbers: [],
          children: [
            { title: 'OAuth 콜백 구현', issueNumbers: [12], children: [] },
            { title: 'JWT 발급', issueNumbers: [], children: [] },
          ],
        },
        { title: '문서', issueNumbers: [20, 3], children: [] },
      ],
    });
    expect(collectIssueNumbers(result.tasks)).toEqual([12, 20, 3]);
  });

  it('알 수 없는 필드는 무시한다(초안 응답의 다른 값을 붙여 보내도 된다)', () => {
    const result = parseApplyRequest({
      ...body([{ ...node('작업'), id: 'x', mapped: true }]),
      issues: [],
      source: {},
    });

    expect(result.tasks).toEqual([{ title: '작업', issueNumbers: [], children: [] }]);
  });

  it(`최대 깊이 5단계와 최대 ${DRAFT_MAX_TASKS}개는 허용한다`, () => {
    expect(() => parseApplyRequest(body([chain(5)]))).not.toThrow();
    expect(() =>
      parseApplyRequest(body(Array.from({ length: DRAFT_MAX_TASKS }, (_, i) => node(`T${i}`)))),
    ).not.toThrow();
    expect(() => parseApplyRequest(body([node('가'.repeat(DRAFT_TASK_TITLE_MAX_LENGTH))]))).not.toThrow();
  });

  it.each([
    ['본문 없음', undefined],
    ['본문이 배열', []],
    ['본문이 문자열', 'tasks'],
    ['repositoryFullName 없음', { tasks: [node('작업')] }],
    ['repositoryFullName이 공백', body([node('작업')], '   ')],
    ['repositoryFullName이 숫자', body([node('작업')], 1)],
    ['tasks 없음', { repositoryFullName: 'a/b' }],
    ['tasks가 빈 배열', body([])],
    ['tasks가 객체', body({ title: '작업' })],
    ['Task가 null', body([null])],
    ['Task가 배열', body([[node('작업')]])],
    ['제목 없음', body([{ issueNumbers: [], children: [] }])],
    ['제목이 공백', body([node('   ')])],
    ['제목이 숫자', body([node(123)])],
    ['제목이 200자 초과', body([node('가'.repeat(DRAFT_TASK_TITLE_MAX_LENGTH + 1))])],
    ['issueNumbers 없음', body([{ title: '작업', children: [] }])],
    ['issueNumbers가 숫자', body([node('작업', 12)])],
    ['Issue 번호 0', body([node('작업', [0])])],
    ['Issue 번호 음수', body([node('작업', [-1])])],
    ['Issue 번호 소수', body([node('작업', [1.5])])],
    ['Issue 번호 문자열', body([node('작업', ['12'])])],
    ['Issue 번호 null', body([node('작업', [null])])],
    ['Issue 번호가 integer 범위 초과', body([node('작업', [2_147_483_648])])],
    ['children 없음', body([{ title: '작업', issueNumbers: [] }])],
    ['children이 null', body([node('작업', [], null)])],
    ['children이 객체', body([node('작업', [], { title: '하위' })])],
    ['하위 Task가 잘못됨', body([node('작업', [], [node('')])])],
    [`Task ${DRAFT_MAX_TASKS + 1}개`, body(Array.from({ length: DRAFT_MAX_TASKS + 1 }, (_, i) => node(`T${i}`)))],
  ])('%s → 400 VALIDATION_ERROR', (_, input) => {
    expect(errorOf(input)).toMatchObject({ status: 400, errorCode: ErrorCode.VALIDATION_ERROR });
  });

  it('잘못된 위치를 경로로 알려 준다', () => {
    expect(errorOf(body([node('작업', [], [node('하위', [], [node('', [])])])])).message).toBe(
      'tasks[0].children[0].children[0].title: Task 제목을 입력해 주세요.',
    );
    expect(errorOf(body([node('작업', [12, 'x'])])).message).toBe(
      'tasks[0].issueNumbers[1]는 양의 정수여야 합니다.',
    );
  });

  it('하위 개수까지 합쳐 80개를 넘으면 거부한다', () => {
    const children = Array.from({ length: DRAFT_MAX_TASKS }, (_, i) => node(`C${i}`));

    expect(errorOf(body([node('부모', [], children)]))).toMatchObject({
      status: 400,
      errorCode: ErrorCode.VALIDATION_ERROR,
    });
  });

  it('5단계를 넘으면 Task 생성 API와 같은 400 TASK_TREE_TOO_DEEP다', () => {
    expect(errorOf(body([chain(6)]))).toMatchObject({
      status: 400,
      errorCode: ErrorCode.TASK_TREE_TOO_DEEP,
    });
  });

  it.each([
    ['서로 다른 Task', body([node('A', [12]), node('B', [12])]), 'tasks[0]와(과) tasks[1]'],
    ['부모와 자식', body([node('A', [12], [node('A-1', [12])])]), 'tasks[0]와(과) tasks[0].children[0]'],
    ['같은 Task 안', body([node('A', [12, 12])]), 'tasks[0]와(과) tasks[0]'],
  ])('같은 Issue를 %s에 연결하면 조용히 빼지 않고 400 VALIDATION_ERROR로 거부한다', (_, input, where) => {
    const error = errorOf(input);

    expect(error).toMatchObject({ status: 400, errorCode: ErrorCode.VALIDATION_ERROR });
    expect(error.message).toContain('Issue #12');
    expect(error.message).toContain(where);
  });
});
