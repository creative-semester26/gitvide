# 팀원 D → 팀원 C 넘김 (10~11회차)

작성 2026-11-14 · D의 남은 작업(`frontend/docs/specs/2026-11-14-member-d-remaining-work-design.md`) 중
C 화면·C 담당 파일과 닿는 것만 모았다. D는 C 파일(`task-tree.tsx`, Task Tree·Dashboard 페이지, 차트)을 고치지 않았다.

> **2026-11-28 마무리:** 이 문서로 C에게 넘긴 항목은 모두 끝났다. C가 Task Tree "Issue 만들기" 버튼과 행 버튼
> 키보드 접근(`8a156f3`, `group-focus-within`), 마지막 동기화 시각 · 진행률 근거 · 정체 Task · 동시 동기화
> `SYNC_IN_PROGRESS` 처리(`1f85d43`)를 붙였다. 5절의 "서버 미구현" 추천 API 3개는 팀원 A가 11회차에 만들었다
> (`docs/handoff/2026-11-link-suggestions-proposal.md`). 더 넘길 것은 없다.

> **2026-11-20 갱신:** C가 붙인 Issue 대화 상자 "AI로 초안 쓰기"를 D가 확인했다. 고친 제목 · 본문을 AI 초안이
> 말없이 덮어쓰던 문제를 "AI 초안 전으로 되돌리기"로 막고, AI가 쓰는 동안 입력 · 만들기를 잠갔다(`create-issue-dialog.tsx`, D 파일).
> B의 선택 문서 API에 맞춘 "함께 읽을 문서 고르기" 화면은 D가 레포 분해 확인 화면에 만들었다. B의 초안 계약을 그대로 쓴다.
> C 파일은 이번에 고치지 않았다.

> **2026-11-14 갱신:** C의 확인을 기다리던 D 항목은 D가 직접 끝냈다
> (설계 `frontend/docs/specs/2026-11-14-member-d-precomplete-design.md`). 아래 2·3번과 4번 일부가 그렇다.
> C 파일은 `dashboard/page.tsx`(배치·링크 높이)와 `task-tree.tsx`(클래스 3곳)만 고쳤고, 구조는 그대로다.
> 로드맵의 C 항목(Task Tree "Issue 만들기" 버튼, 마지막 동기화 시각, 진행률 근거, 정체 Task)은 C 몫으로 남아 있다.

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

## 2. "이 레포로 Task Tree 만들기" 확인 화면 — **D가 만들고 진입 카드를 켬 (2026-11-14)**

- 화면: `src/app/projects/[id]/tasks/from-repository/` (초안 만들기 → 제목 고치기·Task 지우기·Issue 빼기 → 저장 후 Task Tree로 이동).
  Task 추가·이동은 넣지 않았다(저장 뒤 Task Tree에서 함).
- 플래그 `FEATURE_REPOSITORY_TASK_DRAFT`는 `true`. 서버 계약(협의 전 초안)이 바뀌면 `false`로 끄면 된다.
- 목업 프로젝트 4 "문서 사이트 개편"(저장소만 연결, Task 0개)으로 흐름 전체를 볼 수 있다.
- 확인 화면은 사이드바 메뉴에 없어 GNB에는 "레포로 Task Tree 만들기", 사이드바에는 Task Tree가 현재 위치로 보인다.
- 아래는 처음 넘길 때 적은 내용(참고용).

### (처음 내용) 확인 화면 주소

D의 진입 카드가 GitHub 연동 화면에 있고 **꺼져 있다**(빈 페이지로 보내지 않으려고).

- 제안 주소: `/projects/[id]/tasks/from-repository` (`repositoryTaskDraftPath(projectId)`, `src/lib/feature-flags.ts`)
- 카드는 저장소가 연결되고 프로젝트 Task가 0개일 때만 보인다(`taskCount === 0`, 서버 `TASK_TREE_NOT_EMPTY` 조건).
- 확인 화면을 만들면 `FEATURE_REPOSITORY_TASK_DRAFT`를 `true`로 바꾸면 된다. 주소를 바꾸려면 `repositoryTaskDraftPath`만 고친다.
- 서버 API는 `docs/api/api-github.md` "저장소 기반 Task Tree 초안"(협의 전 초안, 팀원 B).

## 3. 모바일 Dashboard 배치 — **D가 반영함 (2026-11-14)**

- 아래 제안대로 `sm` 미만에서만 순서를 바꿨다. DOM 순서를 모바일 순서로 두고, `sm` 이상은 grid 행·열 위치로 기존 배치를 되살렸다
  (1440px 화면은 바꾸기 전과 같음). 테스트 `dashboard/page.test.tsx`.
- 정체 Task 표시를 붙일 때는 요약 바로 아래(상태 분포 위)를 제안한다. 새 섹션을 넣으면 `sm:row-start-*` 번호를 함께 맞춰 주세요.

### (처음 내용) 배치 제안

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
| Task Tree | AI 버튼 그라데이션 `to-emerald-400` 하드코딩. 라이트에서 흰 글자 대비 부족 | **D가 수정** (`to-ai-gradient-end`) |
| Task Tree | 펼치기/접기 버튼 20×20px, Task 행 높이 20px | **D가 수정** (24px) |
| Dashboard | 최근 활동 링크 높이 20px | **D가 수정** (24px) |
| 공통 `src/lib/api.ts` | 목업 모드 첫 진입에서 MSW 준비 전 요청 404(`/api/projects`, `/api/users/me`)가 콘솔에 남음. 화면 동작에는 영향 없음 | **D가 재조사: 재현 안 됨**(점검표에 조건 기록). 코드 변경 없음 |
| Task Tree (새로 발견) | 행의 하위 추가·수정·삭제 버튼이 `group-hover`로만 보여 키보드로 닿지 않고 14px | **C 몫**: `group-focus-within`으로도 보이게 하고 24px 이상으로 |
| 공통 | `Button render={<Link/>}`는 base-ui가 `role="button"`을 붙여 화면 이동이 버튼으로 읽힌다 | 이동은 `buttonVariants()`를 입힌 `Link` (D의 새 진입 카드가 이 방식) |

## 5. 공유 파일에 D가 더한 것

- `src/lib/api-error-messages.ts`, `src/lib/api.test.ts`: `DISCORD_WEBHOOK_NOT_CONFIGURED`, `DISCORD_WEBHOOK_FAILED`만 추가.
  같은 시기 신규 코드 `SYNC_IN_PROGRESS`·`TASK_TREE_NOT_EMPTY`·`REPOSITORY_MISMATCH`는 C 몫으로 남겼다.
- `src/lib/domains/project.ts`: `Project`에 선택 필드 `dueDate`·`discordWebhookConfigured`·`lastSyncedAt`.
  마지막 동기화 시각 상시 표시(11회차 C)는 `lastSyncedAt`을 쓰면 된다. 목업도 값을 준다(처음엔 `null`).
- `src/lib/services/github.ts`: `getIssueDraft`·`createIssueFromTask`(서버 계약), `listLinkSuggestions` 등 3개(D 제안 계약, 서버 미구현).
- `src/mocks/response.ts`: `ok(data, message, status = 200)` — 상태 코드 인자 추가(기존 호출 그대로).
- (2026-11-14) `api-error-messages.ts`·`api.test.ts`: `TASK_TREE_NOT_EMPTY`·`REPOSITORY_MISMATCH`를 D가 확인 화면용으로 추가.
  `SYNC_IN_PROGRESS`는 여전히 C 몫.
- (2026-11-14) 목업 `db.ts`: 프로젝트 상세·목록에 `taskCount`(조회 시 Task 수)를 붙임. 실서버와 같게 맞춘 것.
- (2026-11-14) `project-sidebar.tsx`: 메뉴에 없는 하위 화면 표(`SUB_PAGES`). 새 하위 화면을 만들면 여기에 한 줄 추가.
