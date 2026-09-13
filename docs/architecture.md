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

## 3주차 예정

- `AuthModule`에 실제 GitHub OAuth App 연동 + JWT 발급/검증 구현
- `UsersModule`에 사용자 저장/조회 API 구현
