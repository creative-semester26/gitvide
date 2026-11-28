# 팀원 D 남은 작업 구현 계획 (10~11회차)

> **상태: 완료 (2026-11-14).** 실행하면서 아래 체크박스는 갱신하지 않았다. 결과는 로드맵 10·11회차 D 줄과 `../qa/2026-11-member-d-ui-audit.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 로드맵에 남은 D 항목 중 1군(설정 마감일·Discord, Issue 만들기, 품질 점검, PWA)을 끝내고, 2군(매핑 자동 추천, 레포 분해 진입 버튼, 모바일 Dashboard 제안)을 목업과 넘김 문서까지 만든다.

**Architecture:** 화면 → `src/lib/services/*` → `src/lib/api.ts` 구조를 그대로 따른다. 새 API는 서비스 함수 + MSW 핸들러·목 DB + `handlers.test.ts` 계약 테스트를 한 묶음으로 더한다. C 파일(Task Tree·Dashboard)은 고치지 않고, 재사용할 부품과 넘김 문서로 연결한다.

**Tech Stack:** Next.js App Router, TypeScript, Tailwind(토큰), shadcn/ui(@base-ui), MSW, Vitest + Testing Library, Playwright(화면 확인).

**Spec:** `frontend/docs/specs/2026-11-14-member-d-remaining-work-design.md`

## Global Constraints

- 브랜치 `member-d`. 각 기능(F1~F8) 끝에 검증 → 커밋 → develop 병합(CONTRIBUTING 3번). 병합·푸시는 사용자 확인 후.
- 고치지 않는 파일: `src/components/task-tree.tsx`, `src/app/projects/[id]/tasks/**`, `src/app/projects/[id]/dashboard/**`, `src/components/charts/**`, `backend/**`, `docs/api/**`.
- 공유 파일(`api-error-messages.ts`, `domains/project.ts`, `services/*`, `mocks/*`)에는 줄을 더하기만 한다.
- 색은 토큰만(`bg-primary`, `text-destructive` 등). Tailwind 기본 색 하드코딩 금지. 제목은 `text-heading-page|section|card`.
- 상태는 색만으로 구분하지 않는다(아이콘 또는 글자 병행).
- 새 의존성 추가 금지.
- 웹훅 주소 형식(서버와 동일): `/^https:\/\/(?:(?:canary|ptb)\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/`
- Issue 제목 1~256자, 본문 최대 60,000자.
- 검증 명령(frontend에서): `npm test`, `npm run lint`, `npm run build`. 화면은 `npx next dev -p 3100`(목업 모드)에서 1440·390px, 라이트·다크.
- 커밋 메시지: Conventional Commits + 한국어 제목, 본문(배경·변경 목록·확인한 것). commit-draft 스킬로 초안을 보여 주고 승인 후 커밋.

## Review Focus

1. 웹훅 주소가 저장 뒤 입력칸·목업 응답 어디에도 다시 나타나지 않아야 한다 → Task 1·2 테스트.
2. "GitHub에 Issue 만들기"를 빠르게 두 번 눌러도 요청은 한 번만 가야 한다 → Task 4 테스트.
3. MEMBER 역할은 설정의 마감일·웹훅·테스트 전송을 바꿀 수 없어야 한다(읽기 전용 안내) → Task 2 테스트.
4. 실제 API 모드처럼 추천 API가 404를 주면 추천 카드가 조용히 숨어야 한다(에러 토스트 없음) → Task 9 테스트.
5. 마감일을 지우면 `dueDate: null`이 가고, 지난 마감일은 "n일 지남"으로 보여야 한다 → Task 1·2 테스트.

---

## F1. 설정 화면: 마감일 · Discord 일일 요약

### Task 1: 프로젝트 데이터 계층(타입·서비스·목업·도우미)

**Files:**
- Modify: `frontend/src/lib/domains/project.ts` (Project 타입, mockProject)
- Modify: `frontend/src/lib/services/project.ts` (update 입력 타입, sendDiscordSummary)
- Modify: `frontend/src/mocks/db.ts` (projects.update patch 범위, 웹훅 보관)
- Modify: `frontend/src/mocks/handlers.ts` (PATCH 필드, POST discord-summaries)
- Modify: `frontend/src/lib/api-error-messages.ts` (Discord 코드 2개)
- Create: `frontend/src/lib/due-date.ts`, `frontend/src/lib/discord-webhook.ts`
- Test: `frontend/src/lib/due-date.test.ts`, `frontend/src/lib/discord-webhook.test.ts`, `frontend/src/mocks/handlers.test.ts`(describe 추가)

**Interfaces:**
- Produces:
  - `Project`에 선택 필드 `dueDate?: string | null`, `discordWebhookConfigured?: boolean`, `lastSyncedAt?: string | null` (기존 테스트 픽스처를 고치지 않으려고 선택 필드로 둔다)
  - `export type ProjectUpdateInput = Partial<{ name: string; description: string; dueDate: string | null; discordWebhookUrl: string | null }>`; `projectApi.update(projectId, patch: ProjectUpdateInput)`
  - `export type DiscordSummaryResult = { sentAt: string; content: string }`; `projectApi.sendDiscordSummary(projectId: string): Promise<DiscordSummaryResult>` → `POST /api/projects/:id/discord-summaries`
  - `due-date.ts`: `daysUntil(dueDate: string, today?: Date): number` (브라우저 현지 날짜 기준, 날짜만 비교), `formatDueLabel(dueDate: string, today?: Date): string` → `"D-37"`, `"D-day"`, `"3일 지남"`
  - `discord-webhook.ts`: `DISCORD_WEBHOOK_PATTERN: RegExp`(Global Constraints 값), `isDiscordWebhookUrl(value: string): boolean`(앞뒤 공백 제거 후 검사)

- [ ] **Step 1: 도우미 테스트 작성**
  - `daysUntil("2026-12-21", new Date(2026, 10, 14))` → 37; 같은 날 → 0; `"2026-11-11"` → -3
  - `formatDueLabel`: 37 → `"D-37"`, 0 → `"D-day"`, -3 → `"3일 지남"`
  - `isDiscordWebhookUrl`: 참 — `https://discord.com/api/webhooks/123/abc_DEF-1`, `https://ptb.discordapp.com/api/webhooks/1/x`; 거짓 — `http://discord.com/api/webhooks/1/x`, `https://evil.com/api/webhooks/1/x`, `https://discord.com/api/webhooks/abc/x`, 빈 문자열

- [ ] **Step 2: 목업 계약 테스트 작성** (`handlers.test.ts`에 `describe("프로젝트 마감일·Discord (11회차)")`)
  - PATCH `{ dueDate: "2026-12-21" }` → 200, `data.dueDate === "2026-12-21"`; `{ dueDate: "" }` → `null`; `{ dueDate: "2026-02-30" }` → 400 `VALIDATION_ERROR`
  - PATCH `{ discordWebhookUrl: "https://discord.com/api/webhooks/1/tok" }` → `data.discordWebhookConfigured === true` 이고 응답 JSON 문자열에 `"tok"`가 없다; 잘못된 주소 → 400 `VALIDATION_ERROR`; `null` → `false`
  - 프로젝트 3(MEMBER)으로 PATCH → 403 `PROJECT_ACCESS_DENIED`
  - POST discord-summaries: 미설정 → 400 `DISCORD_WEBHOOK_NOT_CONFIGURED`; 설정 후 → 200, `sentAt`·`content` 있음; MEMBER → 403

- [ ] **Step 3: 실행해 실패 확인** — `cd frontend && npx vitest run src/lib/due-date.test.ts src/lib/discord-webhook.test.ts src/mocks/handlers.test.ts` → 새 테스트 FAIL

- [ ] **Step 4: 구현**
  - 목 DB는 웹훅 주소를 프로젝트 객체 밖(`webhookByProject: Map<string, string>`)에 보관하고, 프로젝트에는 `discordWebhookConfigured`만 갱신한다. `resetDb`에서 비운다. 목업 프로젝트 기본값: `dueDate: null`(프로젝트 1은 `"2026-12-21"`), `discordWebhookConfigured: false`, `lastSyncedAt: null`.
  - 목업 `content`는 프로젝트 이름·진행률·마감 문구를 담은 한두 줄이면 된다.
  - `api-error-messages.ts`에 추가: `DISCORD_WEBHOOK_NOT_CONFIGURED: "Discord 웹훅 주소를 먼저 저장해 주세요"`, `DISCORD_WEBHOOK_FAILED: "Discord로 보내지 못했어요. 웹훅 주소가 지워졌거나 바뀌었는지 확인해 주세요"`. 파일 머리 주석의 개수 설명에 "11회차 Discord 2개(D)"를 덧붙인다.

- [ ] **Step 5: 통과 확인** — 같은 명령 → PASS. 전체 `npm test` PASS.

### Task 2: 설정 화면 UI

**Files:**
- Modify: `frontend/src/app/projects/[id]/settings/page.tsx`
- Create: `frontend/src/app/projects/[id]/settings/due-date-card.tsx`, `frontend/src/app/projects/[id]/settings/discord-summary-card.tsx`
- Test: `frontend/src/app/projects/[id]/settings/page.test.tsx`

**Interfaces:**
- Consumes: Task 1 전부
- Produces: `DueDateCard({ project, canEdit, onSaved }: { project: Project; canEdit: boolean; onSaved: (patch: Partial<Project>) => void })`, `DiscordSummaryCard({ project, canEdit, onSaved })` 같은 형태

- [ ] **Step 1: 실패 테스트 작성** (`projectApi`를 `vi.spyOn`으로 대체, `projects/page.test.tsx`와 같은 방식)
  - 조회 실패 → "프로젝트 정보를 불러오지 못했어요" + "다시 시도" → 누르면 화면이 그려지고 `get` 2회
  - 마감일 `2026-12-21` 저장 → `update(id, { dueDate: "2026-12-21" })`; "마감일 지우기" → `update(id, { dueDate: null })`; 화면에 `formatDueLabel` 결과(가짜 시간 `vi.setSystemTime(new Date(2026, 10, 14))` → "D-37")
  - 웹훅 잘못된 주소 입력 → 저장 버튼 누르면 "Discord 웹훅 주소 형식이 아니에요" 표시, `update` 호출 없음, 입력칸에 `aria-invalid="true"`와 `aria-describedby`로 문구 연결
  - 올바른 주소 저장 → `update(id, { discordWebhookUrl })` 후 입력칸이 비고 상태가 "연결됨"
  - `discordWebhookConfigured: false`면 "테스트 전송" 비활성; true면 누를 때 `sendDiscordSummary` 1회, 요청 중 비활성
  - "연결 해제" → `update(id, { discordWebhookUrl: null })`
  - `myRole: "MEMBER"` → 마감일·웹훅 입력과 세 버튼 모두 비활성, "소유자와 관리자만" 안내

- [ ] **Step 2: 실행해 실패 확인** — `npx vitest run "src/app/projects/[[]id]/settings/page.test.tsx"` → FAIL

- [ ] **Step 3: 구현** — 카드 순서: 프로젝트 정보 → 일정 → Discord 일일 요약 → 위험 구역. 조회 실패는 `EmptyState`(아이콘 `AlertCircle`, 문구는 `describeApiError(err, "잠시 후 다시 시도해 주세요")`). 상태 표시는 아이콘+글자(`CheckCircle2` "연결됨" / `CircleDashed` "설정 안 됨"). 카드 설명: "매일 오전 9시(서울)에 진행률 변화·마감까지 남은 날·살펴볼 Task를 보내요". 성공 토스트: 테스트 전송은 "Discord로 보냈어요".

- [ ] **Step 4: 통과 확인** — 위 테스트 PASS, `npm test` PASS

- [ ] **Step 5: 화면 확인** — 목업 서버에서 `/projects/1/settings`(OWNER)·`/projects/3/settings`(MEMBER), 1440·390px, 라이트·다크. 콘솔 에러 없음.

- [ ] **Step 6: 커밋 + 병합(F1)** — `npm run lint`, `npm run build` 통과 후 commit-draft로 커밋(설계·계획 문서 2개도 이 커밋에 포함). develop 병합·푸시는 사용자 확인 후.

---

## F2. AI로 Issue 만들기

### Task 3: Issue 초안·생성 서비스와 목업

**Files:**
- Modify: `frontend/src/lib/services/github.ts`, `frontend/src/mocks/db.ts`, `frontend/src/mocks/handlers.ts`
- Test: `frontend/src/mocks/handlers.test.ts`

**Interfaces:**
- Produces:
  - `export type IssueDraft = { title: string; body: string }`
  - `export type CreatedIssue = { issue: { number: number; title: string; state: GithubItemState; htmlUrl: string; assignees: GithubAssignee[] }; link: TaskGithubLink }`
  - `githubApi.getIssueDraft(taskId: string): Promise<IssueDraft>` → `GET /api/tasks/:taskId/github-issues/draft`
  - `githubApi.createIssueFromTask(taskId: string, input: Partial<IssueDraft>): Promise<CreatedIssue>` → `POST /api/tasks/:taskId/github-issues`

- [ ] **Step 1: 계약 테스트 작성** (`describe("Task에서 Issue 만들기 (10회차 A)")`)
  - draft: 제목 = Task 제목, 본문 마지막 줄 = `Task: <taskId>`, 하위 Task가 있으면 `- [ ] <하위 제목>` 포함
  - create: 응답 `issue.number`가 기존 Issue 최대 번호+1, `state: "OPEN"`, `link.taskId === taskId`, `link.githubState === "OPEN"`; 이후 Issue 목록과 `github-links`에 새 항목이 보임
  - 제목 257자 → 400 `VALIDATION_ERROR`; 없는 Task → 404 `TASK_NOT_FOUND`; 저장소 미연결 프로젝트의 Task → 404 `NOT_FOUND`

- [ ] **Step 2: 실패 확인** — `npx vitest run src/mocks/handlers.test.ts -t "Issue 만들기"` → FAIL
- [ ] **Step 3: 구현** — 목 DB에 `createIssue(projectId, { title, body })`를 더하고 `issuesByProject`에 넣는다. 초안 본문 구성은 명세 예시(할 일·세부 작업·상위 작업·완료 조건·`---`·`Task: <id>`)를 따른다.
- [ ] **Step 4: 통과 확인** — PASS

### Task 4: `CreateIssueDialog` 공용 대화 상자

**Files:**
- Create: `frontend/src/components/create-issue-dialog.tsx`
- Test: `frontend/src/components/create-issue-dialog.test.tsx`

**Interfaces:**
- Consumes: Task 3
- Produces: `CreateIssueDialog({ task, linkedCount, open, onOpenChange, onCreated }: { task: { id: string; title: string } | null; linkedCount: number; open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (result: CreatedIssue) => void })`

- [ ] **Step 1: 실패 테스트 작성**
  - 열리면 `getIssueDraft(task.id)` 1회, 제목·본문 입력칸에 초안이 채워짐; 실패하면 안내 + "다시 시도"
  - "미리보기" 탭 → 본문이 줄바꿈 유지된 글자로 보임
  - 본문에서 `Task:` 줄을 지우면 "PR 자동 연결에 쓰이는 줄이에요" 경고(생성은 가능)
  - 제목을 비우면 생성 버튼 비활성; 제목 글자 수 `n/256` 표시
  - `linkedCount > 0`이면 생성 버튼 → "이미 연결된 Issue/PR이 n건 있어요. 그래도 만들까요?" 확인 단계 → 확인해야 요청
  - 생성 버튼을 두 번 빠르게 눌러도 `createIssueFromTask` 1회(Review Focus 2)
  - 성공 → "#77 Issue를 만들었어요" + GitHub 링크(`target="_blank"`, `rel="noreferrer"`), `onCreated` 1회
  - 실패 → `describeApiError(err, "Issue를 만들지 못했어요")` 문구, 입력 내용 유지

- [ ] **Step 2: 실패 확인** — `npx vitest run src/components/create-issue-dialog.test.tsx` → FAIL
- [ ] **Step 3: 구현** — 기존 `ui/dialog`, `Input`, `Label`과 본문용 `<textarea>`(토큰 클래스). 탭은 버튼 두 개 + `aria-pressed`. 요청 중 플래그로 중복 전송 차단.
- [ ] **Step 4: 통과 확인** — PASS

### Task 5: Issue/PR 화면 진입점

**Files:**
- Modify: `frontend/src/app/projects/[id]/github/issues/page.tsx`
- Test: `frontend/src/app/projects/[id]/github/issues/page.test.tsx` (새 파일)

**Interfaces:**
- Consumes: Task 4 `CreateIssueDialog`, 기존 `allTasks: FlatTask[]`, `links: TaskGithubLink[]`

- [ ] **Step 1: 실패 테스트 작성** — 저장소 연결 시 "Task로 Issue 만들기" 버튼 보임(미연결이면 없음); 누르면 Task 선택 목록에 각 Task와 연결된 건 "연결 n건" 표시; Task 고르고 진행 → 대화 상자 열림(`linkedCount` 전달); `onCreated` 후 Issue 목록·매핑 다시 조회
- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현** — 헤더 오른쪽 버튼, 선택은 기존 매핑 `Select`와 같은 컴포넌트.
- [ ] **Step 4: 통과 확인** — PASS, `npm test` PASS
- [ ] **Step 5: 화면 확인** — 목업에서 만들기 흐름 끝까지, 390px, 라이트·다크
- [ ] **Step 6: 커밋 + 병합(F2)**

---

## F3. 품질 마무리

### Task 6: D 화면 점검과 수정

**Files:**
- Create: `frontend/docs/qa/2026-11-member-d-ui-audit.md`
- Modify: 점검에서 나온 D 파일만(로그인, `projects/page.tsx`, `projects/new`, `github/page.tsx`, `github/issues/page.tsx`, settings, `app-header.tsx`, `project-sidebar.tsx`, `account-menu.tsx`, `project-switcher.tsx`, `empty-state.tsx`, `ui/*`)
- Test: 동작이 바뀌는 수정마다 해당 화면 테스트에 케이스 추가

- [ ] **Step 1: 점검** — 설계 F3 체크리스트(접근성·반응형·마이크로인터랙션·빈/에러 상태)를 표로 만들고, 목업 서버에서 화면마다 Playwright로 확인(390·800·1440px, 라이트·다크, Tab만으로 조작, `browser_snapshot`으로 버튼 이름 확인). 결과를 `통과 / 수정 / C에게 넘김`으로 기록.
- [ ] **Step 2: 수정** — 항목마다 고친다. 동작 변화(예: 조회 실패 시 끝없는 로딩)는 실패 테스트 → 수정 → 통과 순서. 스타일만인 수정은 화면 확인으로 대신한다.
- [ ] **Step 3: 확인** — `npm test`, `npm run lint`, `npm run build`, 수정한 화면 재확인
- [ ] **Step 4: 커밋 + 병합(F3)** — 성격별로 나눈다(예: `fix:` 에러 상태, `style:` 상호작용·반응형, `docs:` 점검표).

---

## F4. PWA 설치 지원

### Task 7: 매니페스트와 아이콘

**Files:**
- Create: `frontend/src/app/manifest.ts`, `frontend/public/icons/icon-192.png`, `frontend/public/icons/icon-512.png`
- Test: `frontend/src/app/manifest.test.ts`

- [ ] **Step 0: 문서 확인** — `frontend/node_modules/next/dist/docs/01-app/`에서 manifest 파일 규칙(반환 타입 `MetadataRoute.Manifest`) 확인
- [ ] **Step 1: 실패 테스트** — `manifest()`가 `name: "GitVide"`, `start_url: "/projects"`, `display: "standalone"`, 아이콘 192·512 두 개(`type: "image/png"`)를 돌려준다
- [ ] **Step 2: 실패 확인 → Step 3: 구현** — 아이콘은 `public/logo.png`를 `sips -z`로 192·512 정사각 PNG로 만든다(새 의존성 없음). `theme_color`·`background_color`는 라이트 배경 토큰 값(`globals.css :root`의 `--background`)을 그대로 적는다. 서비스 워커는 만들지 않는다.
- [ ] **Step 4: 통과 확인** — PASS, `npm run build`, 개발 서버에서 `/manifest.webmanifest` 200
- [ ] **Step 5: 커밋 + 병합(F4)**

---

## F5. 매핑 자동 추천 (계약 제안 + 목업)

### Task 8: 제안 계약 문서와 데이터 계층

**Files:**
- Create: `docs/handoff/2026-11-link-suggestions-proposal.md`
- Modify: `frontend/src/lib/domains/github.ts`, `frontend/src/lib/services/github.ts`, `frontend/src/mocks/db.ts`, `frontend/src/mocks/handlers.ts`
- Test: `frontend/src/mocks/handlers.test.ts`

**Interfaces:**
- Produces:
  - `export type LinkSuggestion = { id: string; itemType: "pr"; githubItemNumber: number; title: string; htmlUrl: string; author: string; authorAssociation: "OWNER" | "MEMBER" | "COLLABORATOR" | "CONTRIBUTOR" | "NONE"; headRepoIsFork: boolean; branch: string; githubState: GithubItemState; taskId: string; taskTitle: string; reason: "BODY" | "BRANCH" }`
  - `githubApi.listLinkSuggestions(projectId): Promise<LinkSuggestion[]>` → `GET /api/projects/:id/link-suggestions`
  - `githubApi.acceptLinkSuggestion(projectId, suggestionId): Promise<TaskGithubLink>` → `POST .../link-suggestions/:sid/accept`
  - `githubApi.dismissLinkSuggestion(projectId, suggestionId): Promise<null>` → `POST .../link-suggestions/:sid/dismiss`

- [ ] **Step 1: 문서 작성** — 설계 F5의 배경(2026-11-13 보안 지적: 외부 PR이 열고 닫는 것만으로 Task 완료), 제안 엔드포인트 3개와 응답 예, 권고(추천으로만 저장, 포크·외부 작성자 표시, 자동 연결 PR은 MERGED일 때만 완료 판정), 프론트 화면 동작, 미확정 사항. 대상: 팀원 A.
- [ ] **Step 2: 계약 테스트** — 목업 프로젝트 1에 추천 2건(하나는 `authorAssociation: "NONE"`, `headRepoIsFork: true`); accept → 매핑 생성, 목록에서 빠짐; 이미 매핑된 PR이면 409 `LINK_ALREADY_EXISTS`; dismiss → 목록에서 빠짐; 없는 id → 404 `NOT_FOUND`
- [ ] **Step 3: 실패 확인 → Step 4: 구현 → Step 5: 통과 확인**
  - 서비스 주석에 "제안 계약(서버 미구현). docs/handoff/2026-11-link-suggestions-proposal.md" 명시

### Task 9: 추천 카드 UI

**Files:**
- Create: `frontend/src/components/link-suggestions-card.tsx`
- Modify: `frontend/src/app/projects/[id]/github/issues/page.tsx`
- Test: `frontend/src/components/link-suggestions-card.test.tsx`

**Interfaces:**
- Consumes: Task 8
- Produces: `LinkSuggestionsCard({ projectId, onLinked }: { projectId: string; onLinked: () => void })`

- [ ] **Step 1: 실패 테스트**
  - 추천 2건 → "추천 연결 2건", 각 줄에 PR 번호·제목·근거("PR 본문"/"브랜치 이름")·대상 Task
  - 외부 작성자·포크 → 경고 뱃지 "외부 기여자"(아이콘+글자)와 설명 title
  - [연결] → `acceptLinkSuggestion` 1회, 줄이 사라지고 `onLinked` 호출; [무시] → `dismissLinkSuggestion`, 줄 사라짐
  - 0건 → 카드 렌더 안 함; 조회가 `ApiError` 404면 카드 렌더 안 함, 토스트 없음(Review Focus 4); 그 밖의 실패는 카드 안 작은 안내
- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 통과 확인**
- [ ] **Step 5: 화면 확인 → Step 6: 커밋 + 병합(F5)**

---

## F6. "이 레포로 Task Tree 만들기" 진입 버튼

### Task 10: GitHub 연동 화면 안내 카드

**Files:**
- Modify: `frontend/src/app/projects/[id]/github/page.tsx`
- Create: `frontend/src/lib/feature-flags.ts`
- Test: `frontend/src/app/projects/[id]/github/page.test.tsx` (없으면 새로)

**Interfaces:**
- Produces: `export const FEATURE_REPOSITORY_TASK_DRAFT = false;` `export const REPOSITORY_TASK_DRAFT_PATH = (projectId: string) => \`/projects/${projectId}/tasks/from-repository\`;`

- [ ] **Step 1: 실패 테스트** — 플래그를 `vi.mock`으로 켠 상태에서: 저장소 연결 + `taskCount === 0` → "이 레포로 Task Tree 만들기" 링크(`href`가 위 경로); `taskCount > 0` 또는 미연결 → 없음. 플래그 꺼짐(기본) → 항상 없음.
- [ ] **Step 2: 실패 확인 → Step 3: 구현** — 카드 문구: "README와 열린 Issue를 AI가 읽어 Task Tree 초안을 만들어요. 확인하고 고친 뒤 저장해요."
- [ ] **Step 4: 통과 확인 → Step 5: 커밋 + 병합(F6)**

---

## F7·F8. 모바일 Dashboard 제안, 넘김 문서, 로드맵

### Task 11: 넘김 문서

**Files:**
- Create: `docs/handoff/2026-11-member-d-to-c.md`, `materials/member-d/week10/4-1_dashboard-mobile-current-390.png`, `materials/member-d/week10/4-2_dashboard-mobile-proposal-390.png`

- [ ] **Step 1: 캡처** — 목업 서버 390px Dashboard 현재 모습 1장, 브라우저에서 요소 순서만 바꾼(요약·동기화 → 차트) 제안 1장. 코드는 고치지 않는다. `materials/README.md` 규칙(PNG, 5MB 이하).
- [ ] **Step 2: 문서 작성** — 대상 C: ① `CreateIssueDialog` 사용법(props, `linkedCount` 계산법, 중복 확인 규칙)과 Task Tree 상세 패널에 버튼을 다는 위치 제안 ② 레포 분해 확인 화면 주소 `/projects/[id]/tasks/from-repository`와 플래그 켜는 법, Task 0개 조건 ③ 모바일 Dashboard 순서 제안(캡처 2장) ④ Task 6 점검에서 "C에게 넘김"으로 분류된 항목(Task Tree AI 버튼 `to-emerald-400` 포함) ⑤ 에러 문구 표에 D가 더한 Discord 코드 2개
- [ ] **Step 3: 커밋**(`docs:`, 캡처와 문서를 나눠 커밋)

### Task 12: 로드맵 갱신과 마지막 병합

**Files:**
- Modify: `docs/project/roadmap.md` (D 줄과 변경 이력만)

- [ ] **Step 1: D 줄 표시** — 10회차: 반응형·마이크로인터랙션·접근성 ✅(점검표 링크), 모바일 Dashboard 🟡(제안 전달), 매핑 자동 추천 UI 🟡(목업, 서버 대기). 11회차: 디자인 개선·빈/에러 상태·반응형 마무리 ✅, 진입 버튼 🟡(C 화면 대기, 플래그 꺼짐), AI로 Issue 만들기 ✅(목업), Discord 웹훅 입력 ✅(목업, 마감일 포함), PWA ✅. 새 줄 "🆕 ⬜ 실 API 전환 · 재검증: 설정(마감일·Discord) · Issue 만들기".
- [ ] **Step 2: 변경 이력** — 날짜·근거 커밋·넘김 문서 경로
- [ ] **Step 3: 전체 검증** — `npm test`, `npm run lint`, `npm run build` 모두 통과
- [ ] **Step 4: 커밋 + 병합 + 푸시** (사용자 확인 후)
