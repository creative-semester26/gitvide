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

자세한 엔터티/관계는 [docs/erd.md](docs/erd.md), 모듈 간 흐름은 [docs/architecture.md](docs/architecture.md) 참고.

## 로컬 실행

```bash
npm install
cp .env.example .env   # DATABASE_URL 등 채우기
npx prisma generate
npx prisma migrate dev
npm run start:dev
```

`GET /health` 로 서버 및 공통 응답 형식 동작을 확인할 수 있습니다.

## 공통 API 응답 형식

```json
// 성공
{ "success": true, "data": { }, "message": "요청 성공" }

// 실패
{ "success": false, "errorCode": "PROJECT_NOT_FOUND", "message": "프로젝트를 찾을 수 없습니다" }
```

`src/common/interceptors/transform.interceptor.ts` 와 `src/common/filters/http-exception.filter.ts` 에서 전역으로 처리합니다.
