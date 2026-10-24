# backend

GitHub를 쓰는 소규모 개발팀을 위한 AI Task 분해 + 진행도 자동화 Dashboard — Backend

담당: 팀원 A (인증/프로젝트 관리/DB 설계)

## 스택

- NestJS + TypeScript
- Prisma + PostgreSQL
- JWT 기반 인증 (+ GitHub OAuth)

## 모듈 구조

- `auth` — GitHub OAuth 로그인, JWT 발급/갱신/만료, 로그아웃/세션 무효화 (팀원 A)
- `users` — 사용자 정보 저장/조회 (팀원 A)
- `projects` — 프로젝트 CRUD, 멤버 초대/권한, 프로젝트별 설정 (팀원 A)
- `tasks` — Task Tree CRUD/상태 관리 (팀원 A ↔ 팀원 B 경계: 진행률 계산·Issue 매핑 로직은 팀원 B)
- `github-link` — Task/Project ↔ GitHub Issue/PR 매핑 데이터 저장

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
| `JWT_SECRET` | Access 토큰 서명 키 |
| `TOKEN_ENCRYPTION_KEY` | GitHub 토큰 암호화 키 (32바이트 hex) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth App 정보 (팀 내 공유) |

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
