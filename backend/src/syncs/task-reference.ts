/**
 * 매핑 자동 인식 규칙 (10회차 팀원 A, PRD "Issue / PR ↔ Task 매핑 자동 추천" 1단계).
 * PR 본문이나 브랜치 이름에 Task id를 적어 두면 동기화 때 그 Task에 자동으로 매핑한다.
 *
 * - 본문: `Task: <taskId>` (대소문자 무관, 콜론 앞뒤 공백 허용, 여러 개 가능)
 * - 브랜치: `task/<taskId>` 또는 `task/<taskId>-설명` (`task-<taskId>-설명`도 허용)
 *
 * Task id는 cuid(소문자·숫자)라 `-`가 들어가지 않으므로, 브랜치에서는 `-` 앞까지를 id로 본다.
 * 여기서는 후보만 뽑고, 실제 프로젝트 Task인지는 호출하는 쪽이 확인한다.
 */
const BODY_PATTERN = /\btask\s*:\s*([a-z0-9]+)/gi;
const BRANCH_PATTERN = /^task[/-]([a-z0-9]+)/i;

export interface TaskReferenceSource {
  body?: string | null;
  branch?: string | null;
}

/** 본문 → 브랜치 순서로, 중복 없이 후보 Task id를 돌려준다. */
export function extractTaskReferences({ body, branch }: TaskReferenceSource): string[] {
  const ids: string[] = [];
  const push = (raw: string) => {
    const id = raw.toLowerCase();
    if (!ids.includes(id)) ids.push(id);
  };

  for (const match of (body ?? '').matchAll(BODY_PATTERN)) push(match[1]);
  const branchMatch = (branch ?? '').match(BRANCH_PATTERN);
  if (branchMatch) push(branchMatch[1]);
  return ids;
}
