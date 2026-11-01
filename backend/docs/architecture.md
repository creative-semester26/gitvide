# 시스템 아키텍처 (2주차)

## 모듈 분리 기준

담당 도메인(인증/프로젝트관리/DB) 경계를 그대로 NestJS 모듈 경계로 사용했습니다.

```
AppModule
 ├─ PrismaModule (Global)      DB 커넥션 단일 소스
 ├─ AuthModule                 GitHub OAuth, JWT 발급/갱신/만료, 로그아웃
 │   └─ TokenModule            토큰 생성·검증 + JwtAuthGuard (DB 비의존)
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
                          ↓ Refresh 토큰을 httpOnly 쿠키로 심음
                       302 → {FRONTEND_URL}/auth/callback
                       (실패 시) → {FRONTEND_URL}/login?error={ErrorCode}
```

- 브라우저 리다이렉트 흐름이므로 콜백은 실패해도 JSON이 아니라 로그인 화면으로 돌려보낸다
- Access 토큰은 URL에 싣지 않는다(히스토리·리퍼러에 남으므로). 프론트가 `/auth/refresh`로 받아간다
- `User.accessToken`에 GitHub 토큰을 저장해 팀원 B의 GitHub API 연동에서 재사용

## 토큰 정책 (3주차)

| | 수명 | 보관 위치 | 용도 |
|---|---|---|---|
| Access 토큰 (JWT) | 30분 (`JWT_EXPIRES_IN`) | 프론트 메모리 | `Authorization: Bearer`로 API 호출 |
| Refresh 토큰 (불투명 난수) | 14일 (`REFRESH_TOKEN_EXPIRES_DAYS`) | httpOnly 쿠키 (`Path=/auth`, `AUTH_COOKIE_PATH`로 변경) | Access 토큰 재발급 |

```
API 호출 → 401 TOKEN_EXPIRED → POST /auth/refresh (쿠키 자동 전송)
                                 ↓ 새 Access 토큰 + 새 Refresh 쿠키(회전)
                               원래 요청 재시도
```

- Refresh 토큰은 DB에 **SHA-256 해시만** 저장(`User.refreshTokenHash`). DB가 유출돼도 토큰 재사용 불가
- 재발급 때마다 Refresh 토큰을 교체(회전)하므로 탈취된 토큰의 유효 기간이 짧다
- OAuth state·Refresh 쿠키는 `HttpOnly`, `SameSite=Lax`, `Secure`(production)이고 Path는 `AUTH_COOKIE_PATH`(기본 `/auth`)다.
  프론트가 `/api/*`를 백엔드로 프록시하는 배포(서로 다른 onrender.com 주소)에서는 브라우저가 `/api/auth/*`로 요청하므로 `/api/auth`로 둔다
- `refreshTokenHash`를 NULL로 비우면 즉시 세션 무효화 → 6주차 로그아웃의 토대
- 인증이 필요한 컨트롤러는 `@UseGuards(JwtAuthGuard)` + `@CurrentUser()` 사용 (해당 모듈에서 `TokenModule` import)

### TokenModule을 따로 둔 이유

`AuthModule`은 사용자 저장을 위해 `UsersModule`을 import한다. 그런데 `UsersModule`도 `/users/me`에
`JwtAuthGuard`가 필요해서 `AuthModule`을 import하면 **순환 참조**가 된다.

토큰의 생성·검증은 DB를 전혀 모르는 작업이므로 `TokenService` + `JwtAuthGuard`만 `TokenModule`로
분리했다. 인증이 필요한 모듈은 `AuthModule`이 아니라 `TokenModule`만 import하면 되므로,
앞으로 추가될 Projects/Tasks 모듈도 같은 문제를 겪지 않는다.

```
AuthModule ──→ UsersModule ──┐
     └────────→ TokenModule ←┘   (TokenModule은 아무것도 import하지 않음)
```

## 응답에서 민감 정보 제외

`User` 엔티티에는 `accessToken`(GitHub 토큰)과 `refreshTokenHash`가 들어 있어 그대로 반환하면 안 된다.
`toUserProfileDto()`를 거쳐 필요한 필드만 내려보내며, GitHub 연동 상태는 토큰 값 대신
`githubConnected: boolean`으로 표현한다.

## 3주차 잔여

- `User.accessToken` 암호화 저장 (ERD TODO)
