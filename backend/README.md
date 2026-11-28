# backend

GitHub를 쓰는 소규모 개발팀을 위한 AI Task 분해 + 진행도 자동화 Dashboard — Backend

담당: 팀원 A (인증/프로젝트 관리/DB 설계)

## 스택

- NestJS + TypeScript
- Prisma + PostgreSQL
- JWT 기반 인증 (+ GitHub OAuth)

## 모듈 구조

`src/<모듈>/` 단위로 나뉜다. 경로는 공통 접두사 없이 적었다(배포에서는 프론트 프록시가 `/api`를 붙인다).

**인증 · 프로젝트 (팀원 A)**

| 모듈 | 하는 일 | 주요 API |
|---|---|---|
| `auth` | GitHub OAuth 로그인, JWT 발급·갱신, 로그아웃(세션 무효화) | `GET /auth/github`, `POST /auth/refresh`, `POST /auth/logout` |
| `users` | 로그인 사용자 정보 | `GET /users/me` |
| `projects` | 프로젝트 CRUD, 멤버 초대·역할, AI Task 생성 요청, 마감일·Discord 웹훅 설정 | `/projects`, `/projects/:id/members`, `POST /projects/:id/task-generations` |
| `project-access` | 프로젝트 멤버·역할 확인. 프로젝트 하위 리소스는 모두 이걸 거친다 | (내부) |
| `tasks` | Task Tree CRUD, 상태 전이, 상위 Task 자동 반영 | `/projects/:id/tasks` |
| `syncs` | 수동 GitHub 동기화: 매핑 상태 갱신, Task 자동 완료, 매핑 추천 생성 | `POST /projects/:id/syncs` |
| `link-suggestions` | 매핑 추천 조회·수락·무시 | `/projects/:id/link-suggestions` |
| `snapshots` | 하루 한 건 진행률 기록(마감일 예측·정체 판정용) | `GET /projects/:id/progress-snapshots` |
| `task-issues` | Task로 GitHub Issue 만들고 그 Task에 매핑 | `/tasks/:taskId/github-issues` |
| `discord` | Discord 일일 요약 · 테스트 전송, 외부 크론용 일일 작업 | `POST /projects/:id/discord-summaries`, `POST /internal/daily-jobs` |
| `project-description-drafts` | 새 프로젝트 마법사: README·문서로 프로젝트 이름·설명 AI 초안 | `POST /projects/:id/description-drafts` |

**GitHub · AI · 진행률 (팀원 B)**

| 모듈 | 하는 일 | 주요 API |
|---|---|---|
| `github` | GitHub API 클라이언트, 레포 목록·연결, Issue/PR 조회 | `/projects/:id/github/*`, `GET /github/repos` |
| `github-link` | Task ↔ Issue/PR 매핑 등록·조회·해제 | `/tasks/:taskId/github-links`, `/projects/:id/github-links` |
| `ai` | OpenAI 호출, 프롬프트와 결과 파싱, 호출 횟수 제한 | (내부) |
| `progress` | 리프 Task 기준 진행률, 정체 Task 조회(조회 API는 팀원 C가 추가) | `GET /projects/:id/progress`, `GET /projects/:id/stalled-tasks` |
| `repository-task-drafts` | 기존 레포의 README·Issue·고른 문서로 Task Tree 초안 만들기·저장 | `/projects/:id/repository-task-drafts` |
| `task-issue-ai-drafts` | Task 내용으로 Issue 본문(할 일·완료 조건·관련 파일) AI 초안 | `POST /tasks/:taskId/github-issues/ai-draft` |

`common/`(응답 래핑·예외 필터·에러 코드·암호화), `prisma/`(PrismaService)는 공용이다.
동기화의 Task 완료 규칙(Issue는 닫힘, PR은 병합, 병합 없이 닫힌 PR은 제외)은 API 명세의 "Task 완료 규칙"에 있다.

프로젝트 CRUD, 멤버 관리, 권한별 호출 방법은 [프로젝트 관리 API 문서](../docs/api/api-projects.md)를 참고합니다.

Task CRUD, 상태 전이 규칙은 [Task 관리 API 문서](../docs/api/api-tasks.md)를 참고합니다.

전체 에러 코드와 프론트 처리 방법은 [공통 에러 코드 문서](../docs/api/error-codes.md)를 참고합니다.

자세한 엔터티/관계는 [docs/erd.md](docs/erd.md), 모듈 간 흐름은 [docs/architecture.md](docs/architecture.md) 참고.

## 로컬 실행

```bash
npm install
docker compose up -d       # PostgreSQL 기동 (로컬에 직접 설치할 필요 없음)
cp .env.example .env       # 아래 "환경변수" 참고해서 채우기
npx prisma generate
npx prisma migrate dev
npm run start:dev
```

`GET /health` 로 서버 및 공통 응답 형식 동작을 확인할 수 있습니다.
테스트는 `npm test` (DB 없이 동작합니다).

DB를 내릴 때는 `docker compose down`, 데이터까지 비우려면 `docker compose down -v`.

### 환경변수

`.env.example`을 복사한 뒤 아래 값을 채웁니다. `docker compose`로 띄운 DB를 쓴다면
`DATABASE_URL`은 예시 값 그대로 두면 됩니다.

| 키 | 설명 |
|---|---|
| `DATABASE_URL` | PostgreSQL 주소. `docker compose`를 쓰면 예시 값 그대로 |
| `JWT_SECRET` | Access 토큰 서명 키 |
| `JWT_EXPIRES_IN` / `REFRESH_TOKEN_EXPIRES_DAYS` | Access 토큰 만료(기본 30m) / Refresh 토큰 만료 일수(기본 14) |
| `TOKEN_ENCRYPTION_KEY` | GitHub 토큰·Discord 웹훅 암호화 키 (32바이트 hex). 바꾸면 저장된 값을 복호화할 수 없다 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth App 정보 (팀 내 공유) |
| `GITHUB_CALLBACK_URL` | OAuth App에 등록한 callback URL과 정확히 같아야 한다 |
| `FRONTEND_URL` | 로그인 뒤 돌아갈 프론트 주소, CORS 허용 출처. 로컬은 `http://localhost:3000` |
| `AUTH_COOKIE_PATH` | Refresh 쿠키 경로. 로컬 `/auth`, 프록시 배포 `/api/auth` |
| `PORT` | 서버 포트. 프론트와 함께 띄울 때는 `4000` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | AI 기능(Task 분해, Issue 초안, 프로젝트 소개 초안) |
| `AI_RATE_LIMIT_MAX` / `AI_RATE_LIMIT_WINDOW_MS` | AI 호출 횟수 제한 (선택) |
| `DAILY_JOBS_ENABLED` / `DAILY_JOB_HOUR` / `CRON_SECRET` | 일일 작업(진행률 스냅샷·Discord 요약). 배포 설정은 [docs/deployment.md](docs/deployment.md) |

**프론트와 함께 로컬에서 띄울 때:** `PORT=4000`, `FRONTEND_URL=http://localhost:3000`으로 두고, GitHub 로그인을 쓰려면
`GITHUB_CALLBACK_URL=http://localhost:4000/auth/github/callback`(OAuth App에도 같은 값)으로 맞춘다.
프론트는 `.env.local`에 `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000`.

비밀 키 두 개는 아래 명령으로 생성합니다.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 인증

GitHub OAuth 로그인과 토큰 정책은 [docs/architecture.md](docs/architecture.md),
프론트엔드/팀원 연동 방법은 [docs/handoff/handoff-week3-auth.md](../docs/handoff/handoff-week3-auth.md) 참고.

## 공통 API 응답 형식

```json
// 성공
{ "success": true, "data": { }, "message": "요청 성공" }

// 실패
{ "success": false, "errorCode": "PROJECT_NOT_FOUND", "message": "프로젝트를 찾을 수 없습니다" }
```

`src/common/interceptors/transform.interceptor.ts` 와 `src/common/filters/http-exception.filter.ts` 에서 전역으로 처리합니다.
