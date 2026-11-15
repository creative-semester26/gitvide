# 백엔드 API 최종 점검 · 성능 점검 (9~11회차 팀원 A)

작성: 팀원 A (구가영) · 2026-11-08 · 기준 브랜치 `member-a-week10` (develop `999070e` 위)

로드맵 A 항목 중 "Dashboard 데이터 API 안정화", "성능 이슈 점검 및 개선"(9회차), "전체 API 최종 점검",
"프론트 연동 잔여 이슈 처리", "Plus 기능 지원 여부 결정"(10회차), "API 응답 속도 점검"(11회차)의 결과를 모은다.

## 1. 전체 API 점검

컨트롤러의 경로를 모두 뽑아 `docs/api/` 명세와 하나씩 대조했다. 명세에 없는 경로, 명세에만 있는 경로는 없다.

| 영역 | 경로 | 명세 | 담당 |
|---|---|---|---|
| 인증 | `GET /auth/github`, `GET /auth/github/callback`, `POST /auth/refresh`, `POST /auth/logout` | `docs/handoff/handoff-week3-auth.md` | A |
| 사용자 | `GET /users/me` | 같은 문서 | A |
| 프로젝트·멤버 | `POST·GET /projects`, `GET·PATCH·DELETE /projects/:id`, `GET·POST /projects/:id/members`, `PATCH·DELETE /projects/:id/members/:memberId`, `POST /projects/:id/task-generations` | `api-projects.md` | A |
| Task | `GET·POST /projects/:id/tasks`, `GET·PATCH·DELETE /projects/:id/tasks/:taskId`, `PATCH .../status` | `api-tasks.md` | A |
| 동기화 | `POST /projects/:id/syncs` | `api-github.md` 동기화 | A |
| **진행률 스냅샷 (신규)** | `GET /projects/:id/progress-snapshots` | `api-projects.md` | A |
| **Issue 만들기 (신규)** | `GET /tasks/:taskId/github-issues/draft`, `POST /tasks/:taskId/github-issues` | `api-github.md` | A |
| **Discord 요약 (신규)** | `POST /projects/:id/discord-summaries`, `POST /internal/daily-jobs` | `api-projects.md` | A |
| GitHub | `GET /projects/:id/github/repos·issues·pulls`, `PUT .../github/repository` | `api-github.md` | B |
| 매핑 | `POST·GET /tasks/:taskId/github-links`, `GET /projects/:id/github-links`, `DELETE .../github-links/:linkId` | `api-github.md` | B |
| 진행률 | `GET /projects/:id/progress` | `api-github.md` | B |
| 저장소 초안 | `POST /projects/:id/repository-task-drafts`, `POST .../apply` | `api-github.md` | B |

공통 응답 형식(`{ success, data, message }` / `{ success: false, errorCode, message }`)은 전역 인터셉터·필터가
모든 경로에 적용한다. 새 경로도 컨트롤러가 data만 반환하도록 맞췄고, 새 에러 코드 3개
(`SYNC_IN_PROGRESS`, `DISCORD_WEBHOOK_NOT_CONFIGURED`, `DISCORD_WEBHOOK_FAILED`)는 `error-codes.md`에 추가해
`error-code.spec.ts`가 통과한다. **프론트 `frontend/src/lib/api-error-messages.ts` 대응표에 이 3개를 추가해야 한다(C에게 전달).**

## 2. Dashboard 데이터 API 안정화

| 문제 | 조치 |
|---|---|
| 동기화 버튼을 연타하거나 두 팀원이 동시에 누르면 같은 매핑을 두 요청이 함께 갱신하고 같은 Task 완료를 두 번 시도했다 | 프로젝트별로 동기화를 한 번에 하나만 돌리고, 겹치면 `409 SYNC_IN_PROGRESS`. 실패해도 잠금이 풀린다 |
| 진행률은 "지금" 값만 있어 어제 대비 변화, 마감일 예측을 만들 수 없었다 | 진행률 스냅샷(하루 한 건)을 동기화 직후·일일 작업에서 남긴다. 계산은 진행률 API와 같은 `calculateProjectProgress` |
| 프로젝트 삭제 시 새 테이블이 남으면 FK 오류 | 삭제 트랜잭션에 `ProgressSnapshot` 정리 추가 |

## 3. 성능 점검과 개선

### 코드에서 찾은 반복 쿼리

| 위치 | 전 | 후 |
|---|---|---|
| 동기화의 Task 완료 처리 `TasksService.completeTasksFromGithub` | 대상 Task마다 부모를 따라 올라가며 깊이 조회 → **(대상 수 × 깊이)번** `findUnique` (예: 40건 × 3단계 = 120번) | 프로젝트 Task의 부모 관계를 **1번** 읽어 메모리에서 계산 |
| 동기화의 매핑 상태 저장 `SyncsService` | 매핑마다 `UPDATE` 1번 (80건 = 80번) | 같은 상태끼리 묶어 `updateMany` **최대 3번** (OPEN·CLOSED·MERGED) |
| 매핑 중복 확인 (등록·저장소 초안·자동 매핑) | `(projectId)` 인덱스만 있어 프로젝트 매핑 전체를 훑음 | `(projectId, type, issuePrNumber)` 복합 인덱스 추가 |

### 응답 속도 측정 (로컬 실서버)

- 환경: Windows 11, Node 24, PostgreSQL 16(Docker), `npm run build` 후 `node dist/main.js`. 측정용 DB를 따로 만들어
  마이그레이션 7개를 모두 적용했다(스키마와 차이 없음 확인).
- 데이터: Task **208건**(기능 8 × 하위 5 × 리프 4, 실제 팀 프로젝트보다 큰 규모), 매핑 80건, 멤버 2명.
- 방법: 경로마다 워밍업 3번 후 30번 순차 호출, 클라이언트에서 왕복 시간 측정.

| API | p50 (ms) | p95 (ms) |
|---|---:|---:|
| 내 프로젝트 목록 `GET /projects` | 16.6 | 23.3 |
| 프로젝트 상세 | 16.7 | 36.2 |
| Task Tree (208건) | 33.6 | 52.8 |
| 진행률 (Dashboard) | 17.3 | 33.7 |
| 매핑 목록 (80건) | 19.5 | 35.5 |
| 멤버 목록 | 18.8 | 39.2 |
| 진행률 스냅샷 (신규) | 17.0 | 27.9 |
| Issue 초안 (신규) | 24.2 | 49.2 |

모든 조회 API가 p95 60ms 이하로, 사용자가 느낄 지연은 없다. 가장 느린 Task Tree도 Task 수에 비례하는 한 번의
조회라 1,000건 수준까지는 문제가 없을 것으로 본다. **실제 지연의 대부분은 GitHub API 호출**(동기화·Issue/PR
조회, 호출당 수백 ms)과 Render 무료 플랜의 콜드 스타트(수십 초)다. 동기화는 매핑 수만큼 GitHub을 부르므로
매핑이 100건을 넘으면 몇 초가 걸릴 수 있다 — 증분 동기화(`future-ideas.md` 4-3, B)가 다음 개선 대상이다.

## 4. 프론트 연동 잔여 이슈 (`docs/api/api-requirements-frontend.md` 5절 중 A 담당)

| # | 항목 | 현재 답 |
|---|---|---|
| 1 | Task 조회: 중첩 vs 평탄 | 중첩 트리(`children`)로 확정, 5회차부터 프론트가 사용 중 |
| 2 | 형제 정렬 | `createdAt` → `id` 오름차순으로 서버가 보장 |
| 3 | status 종류 | `NOT_STARTED`·`IN_PROGRESS`·`DONE` 3개로 고정, 확장 계획 없음 |
| 4 | 담당자 아바타 | `assignee.profileUrl`(GitHub 아바타)로 제공 중 |
| 5 | Task `description` | **제공하지 않기로 한다.** 상세 설명은 "Task에서 Issue 만들기"로 GitHub Issue 본문에 쓰는 흐름이 생겨, Task에 같은 필드를 두면 두 곳이 어긋난다. 화면의 빈 자리는 연결된 Issue 링크로 대신하는 것을 C·D에게 제안한다 |

새 기능 중 프론트가 받아야 할 것: 프로젝트 응답의 `dueDate`·`discordWebhookConfigured`, 동기화 응답의
`autoLinkedCount`, 에러 코드 3개. 모두 기존 필드를 바꾸지 않고 덧붙였으므로 지금 화면은 그대로 동작한다.
(11회차 정정: 매핑 자동 인식은 바로 매핑하지 않고 추천으로 저장하도록 바뀌었고, `autoLinkedCount`는 `suggestedCount`로 대체됐다. `docs/api/api-github.md` 참고.)

## 5. Plus 기능 지원 여부 결정

| 후보 | 결정 | 이유 |
|---|---|---|
| 팀원별 업무량 차트 (채택된 Plus) | **백엔드 추가 작업 없이 지원** | Task 트리 응답의 `assignee`·`status`만으로 프론트가 계산한다(로드맵 2026-09-30 결정과 같음) |
| GitHub Webhook 실시간 동기화 (B 검토 항목) | **이번 학기에는 지원하지 않음** | ① Render 무료 플랜은 잠들어 있어 Webhook을 놓친다 ② 저장소마다 Webhook 등록·서명 검증·재전송 처리가 필요하다 ③ 수동 동기화 버튼 + 하루 한 번 일일 작업 + PR 자동 매핑으로 시연 흐름은 충분하다. 동기화를 작업 큐로 바꾸는 4-7과 함께 학기 이후로 둔다 |
| Kanban 뷰 | 하지 않음 | 2026-09-30에 업무량 차트로 결정 |

## 6. 남은 일 · 협의할 것

- **팀원 B:** 정체 판정 기준(9회차 B)이 정해지면 `src/discord/stalled-tasks.ts`의 임시 기준을 교체. Issue 본문
  AI 생성(10회차 B)이 나오면 `GET /tasks/:taskId/github-issues/draft`가 그 결과를 쓰도록 연결.
- **팀원 C·D:** 에러 코드 3개 대응표 추가, 설정 화면의 마감일·Discord 웹훅 입력과 "테스트 전송"(11회차 D),
  Task에서 Issue 만들기 화면(11회차 C·D), PR에 붙일 Task id 복사 버튼.
- **배포:** `backend/docs/deployment.md`의 환경변수(`CRON_SECRET` 등)와 외부 크론 설정.
