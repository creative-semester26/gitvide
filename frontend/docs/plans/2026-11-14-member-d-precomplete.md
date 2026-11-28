# D 몫 미리 끝내기 Implementation Plan

> **상태: 완료 (2026-11-14).** 실행하면서 아래 체크박스는 갱신하지 않았다. 결과는 로드맵 10·11회차 D 줄과 `../qa/2026-11-member-d-ui-audit.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 레포 분해 확인 화면(방식 B)·모바일 Dashboard 배치·C 화면 점검 사항·미뤄 둔 작은 개선을 D가 직접 끝내고 문서에 반영한다.

**Architecture:** 확인 화면은 새 라우트 `/projects/[id]/tasks/from-repository`. 트리 편집은 순수 함수(`src/lib/repository-draft.ts`)로 떼어 테스트하고,
화면은 그 함수 위의 얇은 상태 관리만 한다. 서버 호출은 `githubApi`에, 목업은 `db.ts`·`handlers.ts`에 둔다.

**Tech Stack:** Next.js App Router(커스텀 버전 — `node_modules/next/dist/docs/` 확인), base-ui shadcn, Tailwind 토큰, MSW, Vitest + Testing Library.

**Spec:** `frontend/docs/specs/2026-11-14-member-d-precomplete-design.md`

## Global Constraints

- 브랜치 `member-d`에서만 편집. 커밋은 기능별, 메시지는 CONTRIBUTING.md 4번 형식(한국어, Co-Authored-By 줄 없음, `git add -A` 금지).
- 색은 토큰만(`to-ai-gradient-end` 등). 제목은 `text-heading-*`만.
- 터치 대상 24px 이상(WCAG 2.2 2.5.8). 오류는 `aria-invalid` + `aria-describedby`, 알림성 오류는 `role="alert"`.
- 화면 이동은 `buttonVariants()`를 입힌 `Link`(Button `render={<Link/>}` 금지).
- API를 더하면 `services/` + `mocks/handlers.ts`·`db.ts` + `mocks/handlers.test.ts`를 함께 맞춘다.
- 로드맵은 D 줄만. `docs/api/`는 고치지 않는다(B의 명세를 그대로 따름).
- C 파일(`task-tree.tsx`, Dashboard 페이지)은 스펙 2·3번에 필요한 줄만.
- 매 Task 끝: `npx vitest run <해당 테스트>`; 마지막 Task 전 `npm run build`·`npm test`·`npm run lint`.

## Review Focus

1. 저장 버튼 연타·응답 지연 중 재클릭 → 요청 한 번만(진행 중 ref).
2. 하위가 있는 Task를 지웠을 때 하위에 붙은 Issue까지 "연결 안 된 Issue"로 가는지.
3. 제목을 공백만 남기고 지운 Task가 있으면 저장이 막히는지(서버에 공백 제목을 보내지 않음).
4. Task를 모두 지운 상태 → 저장 비활성 + 안내.
5. 모바일 Dashboard 순서 변경 후 데스크톱(`sm` 이상)에서 기존 배치·순서가 그대로인지.

---

### Task 1: 레포 분해 API — 타입·서비스·목업

**Files:**
- Modify: `src/lib/domains/github.ts`, `src/lib/services/github.ts`, `src/lib/domains/project.ts`(목업 프로젝트 4), `src/mocks/db.ts`, `src/mocks/handlers.ts`, `src/lib/api-error-messages.ts`, `src/lib/api.test.ts`
- Test: `src/mocks/handlers.test.ts`

**Interfaces:**
- Produces (domains/github.ts):
  - `RepositoryTaskDraftNode = { title: string; issueNumbers: number[]; children: RepositoryTaskDraftNode[] }`
  - `RepositoryDraftIssue = { number: number; title: string; htmlUrl: string; labels: string[]; mapped: boolean }`
  - `RepositoryTaskDraft = { repositoryFullName: string; readme: { path: string; htmlUrl: string } | null; tasks: RepositoryTaskDraftNode[]; issues: RepositoryDraftIssue[]; source: { readmeIncluded: boolean; readmeTruncated: boolean; issueCount: number; omittedIssueCount: number; truncatedIssueBodyCount: number }; adjustments: { invalidIssueNumbers: number[]; duplicateIssueNumbers: number[]; emptyTitleCount: number; truncatedTitleCount: number; depthLimitedCount: number; droppedTaskCount: number } }`
  - `AppliedDraftNode = { id: string; title: string; issueNumbers: number[]; children: AppliedDraftNode[] }`
  - `AppliedRepositoryTaskDraft = { createdTaskCount: number; createdLinkCount: number; tasks: AppliedDraftNode[] }`
- Produces (githubApi):
  - `createRepositoryTaskDraft(projectId: string): Promise<RepositoryTaskDraft>` → `POST /api/projects/:id/repository-task-drafts`
  - `applyRepositoryTaskDraft(projectId: string, input: { repositoryFullName: string; tasks: RepositoryTaskDraftNode[] }): Promise<AppliedRepositoryTaskDraft>` → `POST .../repository-task-drafts/apply`
- Produces (목업): 프로젝트 id `"4"`, 이름 "문서 사이트 개편", OWNER, `repositoryFullName: "creative-semester26/docs-site"`, Task 0개, 열린 Issue 4건(#3·#5·#8·#9).

- [ ] **Step 1: 실패하는 핸들러 테스트** (`describe("repository-task-drafts")`)
  - 프로젝트 4 초안 → 200, `repositoryFullName === "creative-semester26/docs-site"`, `tasks.length > 0`, 모든 `issueNumbers`가 `issues`의 번호 안, `issues`에 `mapped:false`인 항목이 1건 이상.
  - 저장소 없는 프로젝트 2 → 404 `NOT_FOUND`.
  - apply 성공 → 201, `createdTaskCount`가 보낸 트리 노드 수, `createdLinkCount`가 보낸 Issue 번호 수, 이후 `GET /api/projects/4/tasks` 길이 > 0, `GET .../github-links`에 그 번호들.
  - 같은 apply 다시 → 409 `TASK_TREE_NOT_EMPTY`.
  - `repositoryFullName: "other/repo"` → 409 `REPOSITORY_MISMATCH`.
  - 제목 공백 → 400 `VALIDATION_ERROR`; 6단계 → 400 `TASK_TREE_TOO_DEEP`; 같은 Issue 번호 두 번 → 400 `VALIDATION_ERROR`; `tasks: []` → 400.
  - 초안: Task가 이미 있는 프로젝트 1도 초안은 200(서버 명세상 초안은 Task 수를 보지 않음).
- [ ] **Step 2:** `npx vitest run src/mocks/handlers.test.ts -t repository-task-drafts` → FAIL(404 핸들러 없음).
- [ ] **Step 3: 구현**
  - 목업 프로젝트 4와 Issue 4건(`issuesByProject`에 `"4"`, `resetDb`에도). 고정 초안 트리 예: "문서 구조 정리"(#3) › "검색 기능"(#5), "배포 자동화"(#8). #9는 미연결.
  - `db.github.repositoryTaskDraft(projectId)`·`db.github.applyRepositoryTaskDraft(projectId, input)`. apply는 검증을 다 마친 뒤 `db.tasks.create`로 트리를 만들고 Issue를 OPEN 매핑으로 등록. 검증 규칙은 스펙 "목업" 그대로(1~200자 trim, 깊이 `MAX_TASK_TREE_DEPTH`, 80개, 번호 중복, 저장소 대소문자 무시 비교 `isSameRepository`).
  - 핸들러 2개. 멤버 누구나(`requireRole(projectId)`), 저장소 없으면 404 `NOT_FOUND`. apply는 `ok(data, msg, 201)`.
  - `api-error-messages.ts`에 `TASK_TREE_NOT_EMPTY`("이미 Task가 있는 프로젝트예요"), `REPOSITORY_MISMATCH`("연결 저장소가 바뀌었어요. 초안을 다시 만들어 주세요"); `api.test.ts` `BACKEND_ERROR_CODES`에 둘 추가.
  - 서비스 함수 2개(JSDoc에 "협의 전 초안, docs/api/api-github.md").
- [ ] **Step 4:** 같은 명령 → PASS. `npx vitest run src/lib/api.test.ts` → PASS. 프로젝트 목록 개수를 세는 기존 테스트가 깨지면 기대값을 4로.
- [ ] **Step 5: 커밋** `feat: 레포 분해 초안·저장 API를 서비스 계층과 목업에 추가, 저장소만 연결된 목업 프로젝트 마련`

### Task 2: 초안 트리 편집 순수 함수

**Files:**
- Create: `src/lib/repository-draft.ts`, `src/lib/repository-draft.test.ts`

**Interfaces:**
- Consumes: `RepositoryTaskDraftNode`, `RepositoryDraftIssue` (Task 1)
- Produces:
  - `EditableDraftNode = { key: string; title: string; issueNumbers: number[]; children: EditableDraftNode[] }`
  - `toEditable(nodes: RepositoryTaskDraftNode[]): EditableDraftNode[]` — key는 위치 기반 `"0"`, `"0.1"` 등(초안마다 새로 만듦)
  - `toRequest(nodes: EditableDraftNode[]): RepositoryTaskDraftNode[]` — 제목 trim, key 제거
  - `renameNode(nodes, key, title): EditableDraftNode[]`
  - `removeNode(nodes, key): EditableDraftNode[]`
  - `unlinkIssue(nodes, key, issueNumber): EditableDraftNode[]`
  - `countNodes(nodes): number`, `countDescendants(node): number`
  - `linkedIssueNumbers(nodes): Set<number>`
  - `unlinkedIssues(issues: RepositoryDraftIssue[], nodes): RepositoryDraftIssue[]` — 트리에 없는 번호만, `issues` 순서 유지
  - `draftTitleError(title: string): string | null` — trim 후 0자 "제목을 입력해 주세요", 200자 초과 "200자 이하로 써 주세요"
  - `hasInvalidTitle(nodes): boolean`
  - 모든 함수는 입력을 바꾸지 않고 새 배열을 돌려준다.

- [ ] **Step 1: 실패 테스트**
  - `toEditable` → `toRequest` 왕복이 원본과 같다(제목 앞뒤 공백은 trim).
  - `removeNode`로 하위 2개가 있는 노드를 지우면 `countNodes`가 3 줄고, 그 하위의 Issue 번호가 `unlinkedIssues`에 나온다.
  - `unlinkIssue` 후 그 번호가 `unlinkedIssues`에 나오고 다른 노드의 번호는 그대로.
  - `renameNode`는 대상만 바꾸고 원본 배열은 그대로(`toBe`가 아님, 원본 title 불변).
  - `draftTitleError("   ")`, `draftTitleError("a".repeat(201))`, `draftTitleError(" ok ")` → 각각 문구, 문구, null.
  - `hasInvalidTitle`: 손자 노드 제목이 비면 true.
- [ ] **Step 2:** `npx vitest run src/lib/repository-draft.test.ts` → FAIL(모듈 없음).
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** 같은 명령 → PASS.
- [ ] **Step 5: 커밋** `feat: 레포 분해 초안의 제목 고치기·지우기·Issue 빼기를 순수 함수로 추가`

### Task 3: 확인 화면 + 진입 카드 켜기

**Files:**
- Create: `src/app/projects/[id]/tasks/from-repository/page.tsx`, `.../from-repository/draft-editor.tsx`, `.../from-repository/page.test.tsx`
- Modify: `src/lib/feature-flags.ts`(`true`), `src/app/projects/[id]/github/page.test.tsx`

**Interfaces:**
- Consumes: Task 1 서비스, Task 2 함수, `projectApi.get`·`projectApi.tasks`, `RepoNotLinkedState`, `EmptyState`, `describeApiError`, `ApiError.is`
- Produces: 라우트 하나. `DraftEditor({ nodes, issues, onChange, disabled })` (화면 내부용)

화면 상태·문구·오류 표는 스펙 1번 그대로. 페이지 진입 시 초안 API를 부르지 않는다.

- [ ] **Step 1: 실패 테스트** (`page.test.tsx`, 기존 설정 화면 테스트처럼 fulfilled thenable params + MSW 목업, `resetDb`)
  - 프로젝트 4 진입: "초안 만들기" 버튼이 보이고 초안 API 요청이 0번(MSW `request:start` 카운트 또는 서비스 spy).
  - "초안 만들기" → 트리의 제목 입력칸들이 나오고 "연결 안 된 Issue 1건"과 `#9`, 요약 "README와 열린 Issue 4건을 읽었어요".
    `omittedIssueCount`가 0보다 큰 초안(핸들러 override)이면 "최근 50건만 읽었어요".
  - 하위가 있는 Task "지우기" → "하위 1개도 함께 지워져요" 확인 → 확인 후 그 Task가 사라지고 연결 안 된 Issue 수가 늘어남.
  - Issue 칩 "#8 연결 빼기" → 연결 안 된 Issue에 #8.
  - 제목칸을 비우면 `aria-invalid="true"`와 "제목을 입력해 주세요", 저장 버튼 비활성.
  - 저장 → 요청 본문의 `tasks`가 편집 결과와 같고, `useRouter().push`가 `/projects/4/tasks`로 호출(next/navigation mock). 저장 버튼 두 번 연타해도 apply 요청 1번.
  - 저장 409 `TASK_TREE_NOT_EMPTY`(apply를 두 번째로 보내 재현하거나 핸들러 override) → `role="alert"`에 "그 사이 Task가 생겼어요", 저장 비활성.
  - 프로젝트 1(Task 있음) → "이미 Task가 있는 프로젝트예요" + Task Tree 링크(`role=link`), "초안 만들기" 없음.
  - 프로젝트 2(저장소 없음) → `RepoNotLinkedState` 문구.
  - "다시 만들기" → 확인 문구에 "AI 호출 1회" → 확인 시 초안 API 한 번 더.
  - 모든 Task 지운 뒤 "Task가 하나 이상 있어야 저장할 수 있어요".
- [ ] **Step 2:** `npx vitest run "src/app/projects/[id]/tasks/from-repository"` → FAIL.
- [ ] **Step 3:** 구현. 확인 단계 형태(인라인 vs 작은 Dialog)는 재량이되 키보드로 확인·취소가 되어야 한다. 성공 알림은 sonner `toast.success("Task n개와 Issue 연결 m건을 저장했어요")`.
  플래그 `true`로 바꾸고 GitHub 연동 화면 테스트를 "카드가 보인다/링크 주소" 기준으로 갱신.
- [ ] **Step 4:** 위 명령 + `npx vitest run "src/app/projects/[id]/github/page.test.tsx"` → PASS. 목업 dev 서버에서 프로젝트 4로 흐름을 한 번 눈으로 확인(라이트·다크, 390px).
- [ ] **Step 5: 커밋** `feat: "이 레포로 Task Tree 만들기" 확인 화면(초안 다듬기·저장) 추가하고 진입 카드 켜기`

### Task 4: 모바일 Dashboard 배치 + 최근 활동 링크 24px

**Files:**
- Modify: `src/app/projects/[id]/dashboard/page.tsx`
- Create: `src/app/projects/[id]/dashboard/page.test.tsx`

**Interfaces:** 없음(화면 내부 배치만)

- [ ] **Step 1: 실패 테스트**
  - 렌더 후 섹션 제목의 DOM 순서: "Task 상태 분포" → "최근 GitHub 활동" → 팀원 카드(첫 팀원 이름) → "기능별 진행도".
  - 팀원 카드 grid 컨테이너가 `grid-cols-2`를 갖고 `sm:grid-cols-2 lg:grid-cols-4`도 유지.
  - 최근 활동 링크에 `min-h-6`.
  - Chart.js 캔버스는 jsdom에서 못 그리므로 차트 컴포넌트는 `vi.mock`으로 이름만 그린다.
- [ ] **Step 2:** `npx vitest run "src/app/projects/[id]/dashboard"` → FAIL.
- [ ] **Step 3:** 구현. DOM을 모바일 순서로 두고 `sm` 이상에서 grid 배치(`sm:grid` + `sm:col-*`/`sm:row-*` 또는 `sm:order-*`)로 지금 배치를 재현. 데스크톱의 시각 순서(요약 → 팀원 카드 → 차트 2개 → 최근 활동)는 바뀌지 않아야 한다.
  ⚠ 데스크톱에서는 CSS 순서와 DOM 순서가 달라지는데, 이건 스펙이 허용한 쪽(모바일 우선)이다.
- [ ] **Step 4:** PASS + 목업 dev 서버에서 390px·1440px 캡처를 이전(`materials/member-d/week10/4-1`, 데스크톱 현재 화면)과 비교. 데스크톱 화면이 달라졌으면 Step 3으로.
- [ ] **Step 5: 커밋** `feat: 모바일 Dashboard에서 상태 분포·최근 활동을 먼저, 팀원 카드를 2열로 배치(데스크톱은 그대로)`

### Task 5: Task Tree 점검 사항

**Files:**
- Modify: `src/components/task-tree.tsx`(123·566·720 근처)
- Test: `src/components/task-tree.test.tsx`

- [ ] **Step 1: 실패 테스트**: AI 버튼 클래스에 `to-ai-gradient-end`가 있고 `emerald`가 없다. 펼치기/접기 버튼 클래스에 `size-6` 또는 `h-6 w-6` 이상, Task 행에 `min-h-6`.
- [ ] **Step 2:** `npx vitest run src/components/task-tree.test.tsx` → FAIL.
- [ ] **Step 3:** 클래스만 바꾼다(구조 변경 없음). 720 근처 `h-5 w-5`가 터치 대상이 아니면(아바타 등) 그대로 둔다.
- [ ] **Step 4:** PASS. 라이트 모드에서 AI 버튼을 눈으로 확인.
- [ ] **Step 5: 커밋** `fix: Task Tree AI 버튼 색을 토큰으로, 펼치기 버튼·행을 24px 이상으로 키워 점검 사항 반영`

### Task 6: 목업 첫 진입 404

**Files:** 원인에 따라. 후보 `src/instrumentation-client.ts`, `src/lib/api.ts:113`, `src/mocks/browser.ts`

- [ ] **Step 1:** superpowers:systematic-debugging으로 원인 확인. 목업 dev 서버 새 탭 첫 진입에서 Playwright 네트워크 기록으로 404 요청의 발신 위치(`apiFetch` 경유인지, 다른 fetch·prefetch·서비스 워커 등록 전 요청인지)를 확인.
- [ ] **Step 2 (고칠 수 있으면):** 원인을 재현하는 테스트(예: `ensureWorkerStarted`를 거치지 않는 호출 경로)를 먼저 쓰고 FAIL 확인 → 수정 → PASS → 첫 진입 콘솔에 404가 없음을 다시 확인.
- [ ] **Step 2' (못 고치면):** `frontend/docs/qa/2026-11-member-d-ui-audit.md`에 원인과 이유를 적는다. 코드는 바꾸지 않는다.
- [ ] **Step 3: 커밋** `fix: ...` 또는 `docs: 목업 첫 진입 404 원인을 점검표에 기록`

### Task 7: 미뤄 둔 작은 개선

**Files:**
- Modify: `src/app/projects/[id]/settings/discord-summary-card.tsx`, `src/app/projects/[id]/github/issues/page.tsx`, `src/components/create-issue-dialog.tsx`, `src/mocks/handlers.ts`
- Test: `settings/page.test.tsx`, `github/issues/page.test.tsx`, `create-issue-dialog.test.tsx`, `handlers.test.ts`

- [ ] **Step 1: 실패 테스트 (한 항목씩, 각각 RED 확인)**
  1. 테스트 전송 성공 toast 문구에 보낸 시각(`HH:mm`, 로컬)이 들어간다 — `"Discord로 요약을 보냈어요 (14:05)"`. `vi.useFakeTimers({toFake:["Date"]})`로 고정.
  2. Issue 만든 뒤 재조회가 실패하면 목록 항목은 남고 `role="alert"`에 "목록을 새로 불러오지 못했어요"와 "다시 시도" 버튼, 큰 EmptyState "Issue/PR 목록을 불러오지 못했어요"는 없다. 첫 로드 실패는 기존 EmptyState 그대로.
  3. 초안 불러오기 실패 시 대화 상자에 `describeApiError` 문구(예: 권한 오류 문구)가 보인다.
  4. PATCH에 올바른 웹훅 + 잘못된 `repositoryFullName` → 400이고, 이어서 테스트 전송이 400 `DISCORD_WEBHOOK_NOT_CONFIGURED`(웹훅이 저장되지 않았음).
  6. MEMBER(프로젝트 3)의 설정 화면 Discord 카드에 "새 주소를 저장하면 바뀌어요"가 없다(웹훅이 설정돼 있어도).
- [ ] **Step 2:** 해당 파일들 `npx vitest run` → 각 FAIL.
- [ ] **Step 3:** 구현. 항목 5(실서버 추천 404 콘솔)는 화면 코드가 찍는 로그가 없고 브라우저 네트워크 로그라 코드로 막을 수 없다 → 점검표에 기록만.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: 커밋** 화면·목업 성격이 섞이므로 두 개로: `fix: 설정·Issue 화면의 작은 개선(...)`, `fix: 목업 프로젝트 수정이 저장소 이름 검증 전에 웹훅을 저장하던 문제`

### Task 8: 문서와 마무리 검증

**Files:**
- Modify: `docs/handoff/2026-11-member-d-to-c.md`, `docs/project/roadmap.md`(D 줄 + 변경 기록), `frontend/docs/qa/2026-11-member-d-ui-audit.md`

- [ ] **Step 1:** 넘김 문서: 2번 "D가 확인 화면을 만들고 카드를 켬(주소 그대로)", 3번 "D가 반영함", 4번 표의 고친 항목에 "반영함". 3번 정체 Task 위치 제안은 그대로 둔다.
- [ ] **Step 2:** 로드맵 D 줄: 10회차 모바일 Dashboard ✅, 11회차 레포 진입 버튼 ✅(확인 화면 포함, 목업), 디자인 개선 주도 ✅. 실 API 재검증 ⬜ 항목에 "레포 분해 확인 화면" 추가. 변경 기록 2026-11-14 한 줄.
- [ ] **Step 3:** `npm run build` → 성공, `npm test` → 전부 PASS, `npm run lint` → 0 오류.
- [ ] **Step 4: 커밋** `docs: D 몫 미리 끝내기 결과를 넘김 문서·로드맵 D 줄·점검표에 반영`
