# 시스템 아키텍처 (2주차)

## 모듈 분리 기준

담당 도메인(인증/프로젝트관리/DB) 경계를 그대로 NestJS 모듈 경계로 사용했습니다.

```
AppModule
 ├─ PrismaModule (Global)      DB 커넥션 단일 소스
 ├─ AuthModule                 GitHub OAuth, JWT 발급/갱신/만료, 로그아웃
 ├─ UsersModule                사용자 저장/조회
 ├─ ProjectsModule             프로젝트 CRUD, 멤버·권한
 ├─ TasksModule                Task Tree CRUD/상태
 └─ GithubLinkModule           Task/Project ↔ Issue·PR 매핑 저장
```

## 요청 처리 흐름 (공통 응답 형식)

```
Client → Controller → Service → PrismaService
                 ↓ (성공)                 ↓ (예외)
        TransformInterceptor      HttpExceptionFilter
                 ↓                         ↓
     { success: true, data, message }   { success: false, errorCode, message }
```

- `TransformInterceptor`: 모든 컨트롤러 반환값을 `{ success, data, message }`로 통일
- `HttpExceptionFilter`: 모든 예외를 `{ success, errorCode, message }`로 통일, HTTP 상태 코드는 1주차에 정리한 원칙(200-201/400/401·403/404·409/500)을 따름

## 팀원 B와의 경계

- `TasksModule`은 Task 자체의 CRUD/상태만 담당
- Task ↔ GitHub Issue/PR **매핑 로직**과 **진행률 계산 알고리즘**은 팀원 B 담당 영역 (`GithubLinkModule`은 저장소 역할만, 계산/동기화 로직은 팀원 B 모듈에서 이 데이터를 읽어 처리)

## GitHub OAuth 로그인 흐름 (3주차)

```
프론트 "GitHub 로그인" → GET /auth/github
                          ↓ state 생성 + httpOnly 쿠키 저장
                       302 → github.com/login/oauth/authorize
                          ↓ 사용자 동의
                       GET /auth/github/callback?code&state
                          ↓ 쿠키 state와 대조 (CSRF 방어)
                          ↓ code → GitHub access_token 교환
                          ↓ GET api.github.com/user → User upsert (githubId 기준)
                       302 → {FRONTEND_URL}/auth/callback?token={JWT}
                       (실패 시) → {FRONTEND_URL}/login?error={ErrorCode}
```

- 브라우저 리다이렉트 흐름이므로 콜백은 실패해도 JSON이 아니라 로그인 화면으로 돌려보낸다
- `User.accessToken`에 GitHub 토큰을 저장해 팀원 B의 GitHub API 연동에서 재사용

## 3주차 잔여

- Refresh 토큰 발급/갱신, 만료 처리, `JwtAuthGuard` + `@CurrentUser()`
- `UsersModule`에 `GET /users/me` 등 조회 API
- `User.accessToken` 암호화 저장 (ERD TODO)
