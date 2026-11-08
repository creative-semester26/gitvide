# 공통 에러 코드

작성: 팀원 A (구가영) · 기준: `src/common/constants/error-code.ts`

모든 실패 응답은 같은 형식이며, 화면 분기는 `errorCode`로 합니다. `message`는 사용자에게 그대로 보여줄 수 있는 문구지만 바뀔 수 있으므로 분기 조건으로 쓰지 않습니다.

```json
{ "success": false, "errorCode": "TOKEN_EXPIRED", "message": "토큰이 만료되었습니다." }
```

- 전역 `HttpExceptionFilter`가 `errorCode`를 항상 채웁니다. 코드를 지정하지 않은 예외는 HTTP 상태로 기본 코드(`VALIDATION_ERROR`·`UNAUTHORIZED`·`FORBIDDEN`·`NOT_FOUND`·`INTERNAL_SERVER_ERROR`)를 정합니다.
- 같은 코드가 상황에 따라 다른 HTTP 상태로 나갈 수 있습니다(예: `GITHUB_API_ERROR`). 프론트는 상태 코드보다 `errorCode`를 기준으로 처리합니다.
- 코드를 추가·삭제하면 이 문서와 프론트 대응표(`front/src/lib/api-error-messages.ts`)를 함께 갱신합니다. 이 문서에 빠진 코드가 있으면 `error-code.spec.ts`가 실패합니다.

## 공통 · 기본값

| HTTP | errorCode | 상황 | 프론트 처리 |
|---:|---|---|---|
| 400 | `VALIDATION_ERROR` | 필수 값 누락, 길이·형식 오류 | 서버 `message`를 그대로 표시 (구체적인 문구가 담겨 있음) |
| 413 | `VALIDATION_ERROR` | 요청 본문이 100KB를 넘음 | 서버 `message`를 그대로 표시 |
| 401 | `UNAUTHORIZED` | 코드 없이 던진 401의 기본값 | 로그인 화면으로 |
| 403 | `FORBIDDEN` | 코드 없이 던진 403의 기본값 | 권한 없음 안내 |
| 404 | `NOT_FOUND` | 코드 없이 던진 404, 없는 경로, 저장소 미연결 상태의 Issue/PR 조회 | 대상 없음 안내 |
| 500 | `INTERNAL_SERVER_ERROR` | 처리하지 못한 서버 오류 | 잠시 후 재시도 안내 |

## 인증 · 세션

| HTTP | errorCode | 상황 | 프론트 처리 |
|---:|---|---|---|
| 401 | `TOKEN_MISSING` | Authorization 헤더 없음 (새로고침으로 메모리 토큰 유실 포함) | `/auth/refresh` 후 1회 재시도, 실패 시 로그인 화면 |
| 401 | `TOKEN_EXPIRED` | Access 토큰 만료, **또는 로그아웃으로 무효화된 세션의 토큰** | `/auth/refresh` 후 1회 재시도, 실패 시 로그인 화면 |
| 401 | `TOKEN_INVALID` | 토큰 위조·손상, 토큰의 사용자가 DB에 없음 | 로그인 화면으로 |
| 401 | `REFRESH_TOKEN_INVALID` | Refresh 쿠키 없음·무효·이미 회전됨·로그아웃됨 | 로그인 화면으로 |
| 401 | `OAUTH_STATE_MISMATCH` | 우리 서버가 시작하지 않은 로그인 콜백 (`/login?error=`로 전달) | "다시 시도해 주세요" |
| 401 | `OAUTH_EXCHANGE_FAILED` | GitHub 인증 실패 또는 사용자가 동의 취소 (`/login?error=`로 전달) | "로그인이 취소되었습니다" |
| 404 | `USER_NOT_FOUND` | 사용자 없음, 초대할 GitHub 아이디로 가입한 사용자 없음, 저장된 GitHub 토큰 없음 | 상황별 안내 (내 정보 조회에서 나오면 로그인 화면) |

## 프로젝트 · 멤버

| HTTP | errorCode | 상황 | 프론트 처리 |
|---:|---|---|---|
| 403 | `PROJECT_ACCESS_DENIED` | 프로젝트 멤버가 아님, 관리자(OWNER·ADMIN) 권한 필요 | 권한 없음 안내 |
| 403 | `PROJECT_OWNER_REQUIRED` | 소유자 전용 작업 (프로젝트 삭제, 역할 변경, ADMIN 초대·제거) | "소유자만 할 수 있습니다" |
| 400 | `PROJECT_OWNER_IMMUTABLE` | OWNER 역할 변경·제거·탈퇴 시도 | 안내 문구 표시 |
| 400 | `INVALID_MEMBER_ROLE` | ADMIN·MEMBER 이외의 역할 지정 | 입력 확인 |
| 404 | `PROJECT_NOT_FOUND` | 프로젝트 없음 | 목록으로 이동 |
| 404 | `PROJECT_MEMBER_NOT_FOUND` | 프로젝트 멤버 없음 | 멤버 목록 새로고침 |
| 409 | `PROJECT_MEMBER_ALREADY_EXISTS` | 이미 참여 중인 사용자 초대 | 안내 문구 표시 |

## Task

| HTTP | errorCode | 상황 | 프론트 처리 |
|---:|---|---|---|
| 404 | `TASK_NOT_FOUND` | Task 없음 (다른 프로젝트의 Task 포함) | 트리 새로고침 |
| 400 | `TASK_TREE_TOO_DEEP` | 트리 깊이 5단계 초과 (직접 생성·이동, AI 생성 모두) | 안내 문구 표시 |
| 400 | `TASK_PARENT_INVALID` | 상위 Task가 없거나 다른 프로젝트 소속, 자기 하위로 이동(순환) | 안내 문구 표시 |
| 400 | `TASK_ASSIGNEE_NOT_MEMBER` | 프로젝트 멤버가 아닌 담당자 지정 | 멤버 목록 새로고침 |
| 400 | `TASK_INVALID_STATUS_TRANSITION` | 허용하지 않는 상태 전이 (예: DONE → NOT_STARTED) | 안내 문구 표시 |
| 409 | `TASK_CHILDREN_NOT_DONE` | 완료되지 않은 하위 Task가 있는 상태에서 DONE 요청 | "하위 Task를 먼저 완료해 주세요" |

## 동기화 · 알림 (팀원 A, 10~11회차)

| HTTP | errorCode | 상황 | 프론트 처리 |
|---:|---|---|---|
| 409 | `SYNC_IN_PROGRESS` | 같은 프로젝트의 동기화가 이미 진행 중 (버튼 연타, 다른 팀원이 동시에 누름) | 동기화 버튼을 진행 중 상태로 두고 잠시 후 프로젝트를 다시 조회 |
| 400 | `DISCORD_WEBHOOK_NOT_CONFIGURED` | Discord 요약 보내기를 눌렀는데 웹훅 URL이 없음 | 설정 화면의 웹훅 입력란으로 안내 |
| 502 | `DISCORD_WEBHOOK_FAILED` | Discord가 거절함(웹훅 삭제·주소 오류) 또는 연결 실패 | 서버 `message`를 표시하고 웹훅 URL 확인 안내 |

## AI Task 생성

| HTTP | errorCode | 상황 | 프론트 처리 |
|---:|---|---|---|
| 429 | `AI_RATE_LIMIT_EXCEEDED` | 사용자별 호출 한도 초과 (기본 60초당 5회) | 재시도 버튼 잠금, 잠시 후 재시도 안내 |

## GitHub 연동 (팀원 B)

| HTTP | errorCode | 상황 | 프론트 처리 |
|---:|---|---|---|
| 403·404·429·500·502 | `GITHUB_API_ERROR` | GitHub 호출 한도 초과, 연결 실패, 사용자 정보 조회 실패 등 | 잠시 후 재시도 |
| 403 | `GITHUB_TOKEN_INVALID` | GitHub 토큰 만료 또는 권한 철회 | GitHub 다시 로그인 |
| 403 | `GITHUB_OAUTH_APP_RESTRICTED` | Organization이 이 OAuth App 접근을 제한 | Organization 관리자에게 앱 승인 요청 |
| 403 | `GITHUB_SSO_REQUIRED` | Organization SAML SSO 인증 필요 | GitHub에서 SSO 인증 후 재시도 |
| 403·404 | `GITHUB_REPOSITORY_NOT_ACCESSIBLE` | 저장소가 없거나 접근·읽기 권한 없음 | 저장소 이름·권한 확인 |
| 404 | `GITHUB_ITEM_NOT_FOUND` | 매핑할 Issue/PR이 연결된 저장소에 없음 (번호 없음, 삭제됨, 유형 불일치, 다른 저장소로 이동) | 번호·유형 확인 후 목록 새로고침 |
| 409 | `LINK_ALREADY_EXISTS` | 같은 Issue/PR이 이 프로젝트의 Task에 이미 매핑됨 | 기존 매핑을 해제한 뒤 다시 매핑 |
| 409 | `TASK_TREE_NOT_EMPTY` | 저장소 기반 초안 저장 시 프로젝트에 이미 Task가 있음 (같은 저장 요청을 다시 보낸 경우 포함, 협의 전 초안) | Task Tree로 이동. 다시 눌러도 같은 결과이므로 재시도 버튼 잠금 |
| 409 | `REPOSITORY_MISMATCH` | 초안을 만든 뒤 프로젝트의 연결 저장소가 바뀜 (협의 전 초안) | 새 저장소로 초안을 다시 생성 |
| 404 | `LINK_NOT_FOUND` | 해제할 매핑이 없음 (이미 해제됨, 다른 프로젝트의 매핑 포함) | 매핑 목록 새로고침 |

상황별 세부 조건은 [api-github.md](api-github.md), [api-projects.md](api-projects.md), [api-tasks.md](api-tasks.md)의 오류 표를 참고합니다.
