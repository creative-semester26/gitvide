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

### 공통 응답 필드

생성·목록·상세·수정 응답의 프로젝트 객체에는 위 필드와 `id`, `ownerId`, `createdAt`, `updatedAt`, `lastSyncedAt`이 들어 있습니다.

- `lastSyncedAt`: 마지막으로 GitHub 동기화에 성공한 시각(ISO 8601). 한 번도 동기화하지 않았으면 `null`입니다. 요청으로는 바꿀 수 없고 동기화 API가 갱신합니다(동기화 API는 팀원 B와 연동 예정).

### 내가 참여한 프로젝트 목록

`GET /projects`

소유하거나 `Member`로 참여 중인 프로젝트만 반환합니다. 각 항목에 `myRole`과 `memberCount`가 포함됩니다.

### 상세 조회

`GET /projects/:projectId`

프로젝트 멤버만 조회할 수 있습니다. 응답에 `myRole`, `memberCount`, `taskCount`가 포함됩니다.

### 수정

`PATCH /projects/:projectId`

OWNER와 ADMIN이 `name`, `description`, `visibility`, `repositoryFullName`을 수정할 수 있습니다. 요청에는 적어도 하나의 수정 필드가 있어야 합니다.

응답은 상세 조회와 같은 형태로 `myRole`, `memberCount`, `taskCount`를 포함합니다.

### 삭제

`DELETE /projects/:projectId`

OWNER만 호출할 수 있습니다. `GithubLink`, `Task`, `Member`, `Project`를 하나의 트랜잭션에서 순서대로 삭제합니다.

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
