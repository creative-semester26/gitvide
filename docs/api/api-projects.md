# 프로젝트 관리 API

모든 엔드포인트는 `Authorization: Bearer <accessToken>` 헤더가 필요합니다. 성공·실패 응답은 전역 인터셉터와 필터가 공통 형식으로 감쌉니다.

## 권한

| 작업 | OWNER | ADMIN | MEMBER |
|---|---:|---:|---:|
| 프로젝트 및 멤버 조회 | 가능 | 가능 | 가능 |
| AI Task 생성 | 가능 | 가능 | 가능 |
| 프로젝트 설정 수정 | 가능 | 가능 | 불가 |
| MEMBER로 멤버 추가 | 가능 | 가능 | 불가 |
| ADMIN으로 멤버 추가 | 가능 | 불가 | 불가 |
| 멤버 역할 변경 | 가능 | 불가 | 불가 |
| MEMBER 제거 | 가능 | 가능 | 불가 |
| ADMIN 제거 | 가능 | 불가 | 불가 |
| 본인 탈퇴 (스스로 나가기) | 불가 | 가능 | 가능 |
| 프로젝트 삭제 | 가능 | 불가 | 불가 |

`Project.ownerId`가 최종 소유권 기준입니다. 프로젝트 생성 시 같은 사용자의 `Member(role=OWNER)`도 원자적으로 생성됩니다. OWNER 멤버는 역할을 바꾸거나 제거할 수 없습니다.

관리자 권한의 부여·변경·회수(ADMIN 초대, 역할 변경, ADMIN 제거)는 OWNER만 할 수 있습니다. ADMIN끼리 서로 강등·제거해 소유자 모르게 관리 구조가 바뀌는 것을 막기 위해서입니다. 권한이 부족하면 `403 PROJECT_OWNER_REQUIRED`를 반환합니다.

## 프로젝트

### 생성

`POST /projects`

```json
{
  "name": "창의학기제 프로젝트",
  "description": "GitHub 기반 프로젝트 관리 서비스",
  "visibility": "PRIVATE",
  "repositoryFullName": "creative-semester26/backend"
}
```

- `name`: 필수, 공백 제거 후 1~100자
- `description`: 선택, 최대 5,000자
- `visibility`: `PUBLIC` 또는 `PRIVATE`, 기본값 `PRIVATE`
- `repositoryFullName`: 선택, `owner/repository` 형식. `null` 또는 빈 문자열로 연결 해제
- `dueDate`: 선택, 프로젝트 마감일(예: 발표일) `YYYY-MM-DD`. 달력에 없는 날짜(`2026-02-30`)는 `VALIDATION_ERROR`. `null` 또는 빈 문자열로 해제 (11회차)

### 공통 응답 필드

생성·목록·상세·수정 응답의 프로젝트 객체에는 위 필드와 `id`, `ownerId`, `createdAt`, `updatedAt`, `lastSyncedAt`이 들어 있습니다.

- `lastSyncedAt`: 마지막으로 GitHub 동기화에 성공한 시각(ISO 8601). 한 번도 동기화하지 않았으면 `null`입니다. 요청으로는 바꿀 수 없고 동기화 API(`POST /projects/:projectId/syncs`)가 갱신합니다.
- `dueDate`: 마감일 `YYYY-MM-DD` 또는 `null`.
- `discordWebhookConfigured`: Discord 일일 요약 웹훅이 설정돼 있는지(`true`/`false`). 웹훅 URL 자체는 채널에 글을 쓸 수 있는 비밀 값이라 응답에 넣지 않습니다.

### 내가 참여한 프로젝트 목록

`GET /projects`

소유하거나 `Member`로 참여 중인 프로젝트만 반환합니다. 각 항목에 `myRole`과 `memberCount`가 포함됩니다.

각 항목에는 `progress`(0~100 정수)도 들어 있습니다(11회차). `GET /projects/:projectId/progress`의 `projectProgress`와 같은 규칙(리프 Task 기준, 완료 = `DONE`)으로 계산하고, Task가 없으면 `0`입니다. 프로젝트마다 진행률 API를 따로 부르지 않아도 목록 카드의 진행률 바를 그릴 수 있습니다. 상세·생성·수정 응답에는 넣지 않습니다(상세 화면은 진행률 API를 씁니다).

### 상세 조회

`GET /projects/:projectId`

프로젝트 멤버만 조회할 수 있습니다. 응답에 `myRole`, `memberCount`, `taskCount`가 포함됩니다.

### 수정

`PATCH /projects/:projectId`

OWNER와 ADMIN이 `name`, `description`, `visibility`, `repositoryFullName`, `dueDate`, `discordWebhookUrl`을 수정할 수 있습니다. 요청에는 적어도 하나의 수정 필드가 있어야 합니다.

- `discordWebhookUrl`: Discord 채널 설정 → 연동 → 웹후크에서 복사한 주소. `https://discord.com/api/webhooks/<숫자>/<토큰>` 형식만 받습니다(`discordapp.com`, `canary.`·`ptb.` 포함). 서버가 임의 주소로 요청을 보내지 않도록 다른 주소는 `VALIDATION_ERROR`입니다. DB에는 GitHub 토큰처럼 암호화해 저장합니다. `null` 또는 빈 문자열로 해제합니다.

응답은 상세 조회와 같은 형태로 `myRole`, `memberCount`, `taskCount`를 포함합니다.

### 삭제

`DELETE /projects/:projectId`

OWNER만 호출할 수 있습니다. `GithubLink`, `ProgressSnapshot`, `Task`, `Member`, `Project`를 하나의 트랜잭션에서 순서대로 삭제합니다.

## 진행률 스냅샷 (9회차)

`GET /projects/:projectId/progress-snapshots?days=30`

프로젝트 멤버가 조회합니다. 하루(Asia/Seoul 기준) 한 건씩 남긴 진행률 기록을 날짜 오름차순으로 돌려줍니다. 마감일 기준 완료 예측(11회차 C, 여유 시)이 씁니다.

```json
[
  { "date": "2026-11-07", "progress": 41, "totalLeafCount": 160, "doneLeafCount": 66, "inProgressCount": 40, "notStartedCount": 54 },
  { "date": "2026-11-08", "progress": 50, "totalLeafCount": 160, "doneLeafCount": 80, "inProgressCount": 40, "notStartedCount": 40 }
]
```

- `days`: 오늘 포함 최근 며칠(1~180, 기본 30). 기록이 없는 날은 빠집니다.
- `progress`와 개수는 `GET /projects/:projectId/progress`와 같은 규칙(리프 Task 기준)으로 계산합니다.
- 기록 시점: 동기화 성공 직후, 그리고 하루 한 번 도는 일일 작업. 같은 날 여러 번 기록하면 마지막 값으로 덮어씁니다.

## Discord 일일 요약 (11회차)

하루 한 번 진행률 변화, 마감까지 남은 날, 살펴볼(정체) Task를 팀 Discord 채널로 보냅니다. 담당자를 지목하지 않고, 멘션 알림도 막습니다(`allowed_mentions: { parse: [] }`).

### 지금 보내기

`POST /projects/:projectId/discord-summaries` — OWNER·ADMIN. 설정 화면의 "테스트 전송" 버튼용입니다.

```json
{ "sentAt": "2026-11-08T00:30:00.000Z", "content": "📊 **GitVide** 일일 요약 (2026-11-08)\n\n진행률 **50%** (지난 기록보다 +9%p) · 완료 80/160 · 진행 중 40\n🗓 마감까지 37일 (D-37)\n\n⏸ 살펴볼 Task 3건\n- 로그인 화면 — 진행 중이지만 연결된 Issue/PR이 없어요\n..." }
```

| 상태 | errorCode | 상황 |
|---|---|---|
| 400 | `DISCORD_WEBHOOK_NOT_CONFIGURED` | 웹훅 URL이 설정되지 않음 |
| 403 | `PROJECT_ACCESS_DENIED` | OWNER·ADMIN이 아님 |
| 502 | `DISCORD_WEBHOOK_FAILED` | Discord가 거절(웹훅 삭제·주소 오류) 또는 연결 실패 |

### 자동 전송 (일일 작업)

- 서버 안 타이머가 10분마다 확인해 서울 기준 `DAILY_JOB_HOUR`시(기본 9시)가 지나면 하루 한 번 실행합니다: 모든 프로젝트 스냅샷 기록 → 웹훅이 있는 프로젝트에 요약 전송. `DAILY_JOBS_ENABLED=false`면 끕니다.
- 요청이 없으면 잠드는 배포(Render 무료 플랜)에서는 외부 크론이 `POST /internal/daily-jobs`를 부릅니다. 헤더 `x-cron-secret`이 서버의 `CRON_SECRET`과 같아야 하며, `CRON_SECRET`이 없으면 항상 `403 FORBIDDEN`입니다.
- `Project.lastDiscordSummaryAt`으로 하루 한 번만 보내므로 두 방법이 겹쳐도 중복 전송되지 않습니다. 한 프로젝트가 실패해도 나머지는 보냅니다.
- 정체 Task 판정: 진행 중인 리프 Task 중 연결된 Issue/PR이 없거나, Task와 연결 항목 모두 마지막 활동 이후 3일 이상 지난 것. 연결 항목의 활동 시각은 GitHub `updated_at`(마지막 수동 동기화 시점까지 반영)과 연결한 시각 중 늦은 쪽이며, 동기화 시각은 활동으로 보지 않습니다. 기준과 한계는 `backend/docs/stalled-task-criteria.md`(팀원 B), 판정 함수는 `backend/src/discord/stalled-tasks.ts`.

## 멤버

### 목록 조회

`GET /projects/:projectId/members`

멤버 응답에는 공개 프로필 필드만 포함되며 GitHub access token과 refresh token 정보는 노출되지 않습니다.

### 추가

`POST /projects/:projectId/members`

```json
{
  "githubLogin": "octocat",
  "role": "MEMBER"
}
```

이미 GitHub OAuth로 서비스에 가입한 사용자를 대소문자 구분 없이 찾습니다. 지정 가능한 역할은 `ADMIN`과 `MEMBER`이며 기본값은 `MEMBER`입니다. 동일 프로젝트에 이미 참여 중이면 `409 PROJECT_MEMBER_ALREADY_EXISTS`를 반환합니다.

기존 사용자의 `githubLogin`은 다음 OAuth 로그인 때 채워집니다. 값이 아직 없는 사용자는 한 번 다시 로그인해야 초대 검색 대상이 됩니다.

### 역할 변경

`PATCH /projects/:projectId/members/:memberId`

```json
{ "role": "ADMIN" }
```

### 제거

`DELETE /projects/:projectId/members/:memberId`

OWNER 멤버는 역할 변경과 제거가 모두 금지됩니다.

- 본인의 `memberId`로 호출하면 역할과 상관없이 프로젝트에서 나갑니다(OWNER 제외).
- 다른 멤버는 OWNER·ADMIN이 MEMBER를, OWNER가 ADMIN을 제거할 수 있습니다.
- 제거된 멤버가 담당하던 Task는 같은 트랜잭션에서 담당자가 비워집니다(`assignee: null`).

## AI Task 생성

`POST /projects/:projectId/task-generations`

```json
{ "description": "프로젝트 설명" }
```

기존 AI Task 생성·저장 흐름 앞에 프로젝트 멤버 권한 검사가 적용됩니다. 비멤버 요청은 AI 호출 제한 횟수를 소비하거나 OpenAI 비용을 발생시키기 전에 거부됩니다.

## 프로젝트 제목·설명 초안 (12회차, 팀원 A)

`POST /projects/:projectId/description-drafts`

연결 저장소의 README와 사용자가 고른 문서(.md/.txt)를 AI가 읽고 프로젝트 이름·설명을 추천합니다. 새 프로젝트 만들기 2단계(Issue #17)에서 씁니다. **저장하지 않는 초안**이라 `200`이며, 화면이 사용자 확인·수정을 받은 뒤 `PATCH /projects/:projectId`로 저장합니다.

- 권한: 프로젝트 멤버. 연결된 저장소와 요청자의 GitHub 토큰이 필요합니다(`GithubService.getRepositoryContext`).
- AI 호출 제한(사용자당, AI Task 생성과 같은 한도)을 하나 씁니다. 권한·저장소·GitHub 조회에서 실패하면 쓰지 않습니다.
- 요청 본문(선택): `{ "documentPaths": ["docs/plan.md"] }` — 최대 3개, 검증은 저장소 기반 Task Tree 초안과 같습니다(`docs/api/api-github.md` "선택 문서 추가"). 고를 수 있는 문서 목록은 `GET /projects/:projectId/repository-task-drafts/documents`로 받습니다.

```json
{
  "repositoryFullName": "creative-semester26/gitvide",
  "name": "GitVide",
  "description": "GitHub를 쓰는 소규모 개발팀을 위한 ...
- AI Task 분해
- 진행률 Dashboard",
  "readme": { "path": "README.md", "htmlUrl": "https://github.com/...", "truncated": false },
  "documents": [{ "path": "docs/plan.md", "htmlUrl": "https://github.com/...", "truncated": false }],
  "skippedDocuments": [{ "path": "docs/old.md", "reason": "NOT_FOUND" }]
}
```

- `name`(최대 100자)·`description`(최대 5,000자)은 `PATCH /projects/:projectId` 검증을 그대로 통과합니다. AI가 이름을 비워 보내면 저장소 이름(`git-vide` → `git vide`)으로 채웁니다.
- AI에는 README 앞 8,000자, 문서는 하나당 4,000자·합계 10,000자까지만 넘깁니다. 잘렸으면 `truncated: true`.
- `skippedDocuments.reason`: GitHub 조회 단계 `NOT_FOUND`·`NOT_FILE`·`TOO_LARGE`·`NOT_TEXT`, AI 입력 단계 `EMPTY`·`DUPLICATE_README`·`TOTAL_LIMIT`.
- 문서 내용은 JSON 데이터로만 넘기고, 그 안의 지시문은 따르지 않도록 지시합니다.

| HTTP | 오류 코드 | 상황 |
|---:|---|---|
| 400 | `VALIDATION_ERROR` | `documentPaths` 형식 오류(GitHub·AI 호출 전), README와 읽을 수 있는 문서가 모두 없음 |
| 403 | `PROJECT_ACCESS_DENIED` | 프로젝트 멤버가 아님 |
| 404 | `NOT_FOUND` | 프로젝트에 연결된 저장소가 없음 |
| 429 | `AI_RATE_LIMIT_EXCEEDED` | AI 호출 제한 초과 |
| 502 | `GITHUB_API_ERROR` | 토큰 만료·권한·rate limit 등 저장소 전체 문제 |

## 주요 오류 코드

| HTTP | 오류 코드 | 의미 |
|---:|---|---|
| 400 | `VALIDATION_ERROR` | 요청 필드 또는 저장소 형식 오류 |
| 400 | `INVALID_MEMBER_ROLE` | ADMIN/MEMBER 이외의 역할 지정 |
| 400 | `PROJECT_OWNER_IMMUTABLE` | OWNER 역할 변경 또는 제거·탈퇴 시도 |
| 401 | `UNAUTHORIZED` | 로그인 필요 |
| 403 | `PROJECT_ACCESS_DENIED` | 멤버 또는 관리자 권한 부족 |
| 403 | `PROJECT_OWNER_REQUIRED` | 소유자 전용 작업 요청 (프로젝트 삭제, 역할 변경, ADMIN 초대·제거) |
| 404 | `PROJECT_NOT_FOUND` | 프로젝트 없음 |
| 404 | `PROJECT_MEMBER_NOT_FOUND` | 프로젝트 멤버 없음 |
| 404 | `USER_NOT_FOUND` | 해당 GitHub 로그인으로 가입한 사용자 없음 |
| 409 | `PROJECT_MEMBER_ALREADY_EXISTS` | 프로젝트 멤버 중복 추가 |
| 400 | `DISCORD_WEBHOOK_NOT_CONFIGURED` | 웹훅 없이 Discord 요약 보내기 |
| 502 | `DISCORD_WEBHOOK_FAILED` | Discord 전송 실패 |
