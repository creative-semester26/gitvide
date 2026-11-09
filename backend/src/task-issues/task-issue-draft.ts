/**
 * Task로 만들 GitHub Issue의 기본 초안 (10회차 팀원 A).
 * AI가 할 일·완료 조건·관련 파일 힌트를 채우는 본문 생성 프롬프트는 팀원 B의 10회차 항목이다.
 * 그 전까지(또는 AI 호출이 실패했을 때) 화면의 미리보기·수정 단계에서 이 초안을 쓴다.
 * 본문 끝의 `Task: <taskId>` 줄을 이 Issue를 닫는 PR 본문에 그대로 옮겨 적으면 동기화가 PR도 자동 매핑한다.
 */
export interface TaskIssueDraftInput {
  taskId: string;
  title: string;
  /** 상위 Task 제목(가까운 부모부터). 최상위 Task면 빈 배열 */
  ancestorTitles: string[];
  /** 하위 Task 제목 */
  childTitles: string[];
}

export interface TaskIssueDraft {
  title: string;
  body: string;
}

export const ISSUE_TITLE_MAX_LENGTH = 256;
// GitHub Issue 본문 최대 길이는 65,536자다. 여유를 둔다.
export const ISSUE_BODY_MAX_LENGTH = 60_000;

export function buildTaskIssueDraft(input: TaskIssueDraftInput): TaskIssueDraft {
  const lines: string[] = ['## 할 일', '', `- ${input.title}`];

  if (input.childTitles.length > 0) {
    lines.push('', '## 세부 작업', '', ...input.childTitles.map((title) => `- [ ] ${title}`));
  }
  if (input.ancestorTitles.length > 0) {
    lines.push('', '## 상위 작업', '', [...input.ancestorTitles].reverse().join(' › '));
  }
  lines.push(
    '',
    '## 완료 조건',
    '',
    '- [ ] 기능이 동작하고 관련 테스트를 통과한다',
    '',
    '---',
    `Task: ${input.taskId}`,
  );

  return { title: input.title.slice(0, ISSUE_TITLE_MAX_LENGTH), body: lines.join('\n') };
}
