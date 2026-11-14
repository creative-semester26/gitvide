# 팀원 D → 팀원 C 넘김 (10~11회차)

작성 2026-11-14 · D의 남은 작업(`frontend/docs/specs/2026-11-14-member-d-remaining-work-design.md`) 중
C 화면·C 담당 파일과 닿는 것만 모았다. D는 C 파일(`task-tree.tsx`, Task Tree·Dashboard 페이지, 차트)을 고치지 않았다.

## 1. Task Tree에 "AI로 Issue 만들기" 버튼 달기 (11회차 C)

D가 대화 상자를 공용 부품으로 만들어 두었다. Issue/PR 화면에서 이미 쓰고 있다.

```tsx
import { CreateIssueDialog } from "@/components/create-issue-dialog";
import { countLinksByTask } from "@/components/create-issue-entry";

<CreateIssueDialog
  task={{ id: task.id, title: task.title }} // 열 Task. null이면 아무것도 그리지 않음
  linkedCount={countLinksByTask(links).get(task.id) ?? 0}
  open={open}
  onOpenChange={setOpen}
  onCreated={() => reloadTasks()} // 새 Issue가 그 Task에 OPEN으로 매핑됨
/>
```

- 서버 초안(`GET /tasks/:taskId/github-issues/draft`)을 받아 제목·본문을 채우고, 사용자가 고친 뒤 만든다.
- **중복 확인 규칙**: 서버는 같은 Task로 Issue를 또 만드는 것을 막지 않고, 만든 Issue는 실제 저장소에 남는다.
  `linkedCount > 0`이면 대화 상자가 "이미 연결된 Issue/PR이 n건 있어요. 그래도 만들까요?"를 한 번 더 묻는다.
  연타는 대화 상자 안에서 막는다. Task Tree 버튼은 그냥 열기만 하면 된다.
- 저장소가 연결되지 않은 프로젝트에서는 버튼을 숨기거나 GitHub 연동으로 보내 주세요(서버 404 `NOT_FOUND`).
- 위치 제안: Task 상세 패널의 연결된 Issue/PR 뱃지 옆 "Issue 만들기" 버튼.

## 2. "이 레포로 Task Tree 만들기" 확인 화면 주소 (10회차 C)

D의 진입 카드가 GitHub 연동 화면에 있고 **꺼져 있다**(빈 페이지로 보내지 않으려고).

- 제안 주소: `/projects/[id]/tasks/from-repository` (`repositoryTaskDraftPath(projectId)`, `src/lib/feature-flags.ts`)
- 카드는 저장소가 연결되고 프로젝트 Task가 0개일 때만 보인다(`taskCount === 0`, 서버 `TASK_TREE_NOT_EMPTY` 조건).
- 확인 화면을 만들면 `FEATURE_REPOSITORY_TASK_DRAFT`를 `true`로 바꾸면 된다. 주소를 바꾸려면 `repositoryTaskDraftPath`만 고친다.
- 서버 API는 `docs/api/api-github.md` "저장소 기반 Task Tree 초안"(협의 전 초안, 팀원 B).

## 3. 모바일 Dashboard 배치 제안 (10회차 D, C와 협의)

390px에서 팀원 카드 4장이 세로로 880px를 차지해, 첫 화면에 카드 1.5장만 보이고 Task 상태 분포는 약 1,000px 아래에 있다.

| 지금 (`materials/member-d/week10/4-1_dashboard-mobile-current-390.png`) | 제안 (`4-2_dashboard-mobile-proposal-390.png`) |
|---|---|
| 요약(진행률·동기화) → 팀원 카드 4장 → 기능별 진행도 · 상태 분포 → 최근 활동 | 요약 → **상태 분포** → **최근 활동** → 팀원 카드 **2열** → 기능별 진행도 |

- `sm` 미만에서만 순서를 바꾸는 안이다(데스크톱은 그대로). Tailwind `order-*` 또는 `flex-col`로 가능하다.
- 정체 Task 표시(9회차 C)가 생기면 요약 바로 아래에 두는 것을 제안한다(로드맵 "요약 · 정체 Task를 먼저").
- 제안 캡처는 브라우저에서 순서만 바꿔 찍었고 코드는 바꾸지 않았다.

## 4. D 점검에서 찾은 C 화면 사항 (`frontend/docs/qa/2026-11-member-d-ui-audit.md`)

| 화면 | 사항 | 제안 |
|---|---|---|
| Task Tree | AI 버튼 그라데이션 `to-emerald-400` 하드코딩. 라이트에서 흰 글자 대비 부족 | `to-ai-gradient-end` 토큰(새 프로젝트·AI 분해 대화 상자와 같게) |
| Task Tree | 펼치기/접기 버튼 20×20px, Task 행 높이 20px | 24px 이상(WCAG 2.2 2.5.8) |
| Dashboard | 최근 활동 링크 높이 20px | 24px 이상 |
| 공통 `src/lib/api.ts` | 목업 모드 첫 진입에서 MSW 준비 전 요청 404(`/api/projects`, `/api/users/me`)가 콘솔에 남음. 화면 동작에는 영향 없음 | 원인 확인 |
| 공통 | `Button render={<Link/>}`는 base-ui가 `role="button"`을 붙여 화면 이동이 버튼으로 읽힌다 | 이동은 `buttonVariants()`를 입힌 `Link` (D의 새 진입 카드가 이 방식) |

## 5. 공유 파일에 D가 더한 것

- `src/lib/api-error-messages.ts`, `src/lib/api.test.ts`: `DISCORD_WEBHOOK_NOT_CONFIGURED`, `DISCORD_WEBHOOK_FAILED`만 추가.
  같은 시기 신규 코드 `SYNC_IN_PROGRESS`·`TASK_TREE_NOT_EMPTY`·`REPOSITORY_MISMATCH`는 C 몫으로 남겼다.
- `src/lib/domains/project.ts`: `Project`에 선택 필드 `dueDate`·`discordWebhookConfigured`·`lastSyncedAt`.
  마지막 동기화 시각 상시 표시(11회차 C)는 `lastSyncedAt`을 쓰면 된다. 목업도 값을 준다(처음엔 `null`).
- `src/lib/services/github.ts`: `getIssueDraft`·`createIssueFromTask`(서버 계약), `listLinkSuggestions` 등 3개(D 제안 계약, 서버 미구현).
- `src/mocks/response.ts`: `ok(data, message, status = 200)` — 상태 코드 인자 추가(기존 호출 그대로).
