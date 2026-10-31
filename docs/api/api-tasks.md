# Task 관리 API

모든 엔드포인트는 `Authorization: Bearer <accessToken>` 헤더가 필요합니다. 성공·실패 응답은 전역 인터셉터와 필터가 공통 형식으로 감쌉니다.

Task는 항상 프로젝트 하위 경로로 접근합니다. 다른 프로젝트의 Task id로 요청하면 `404 TASK_NOT_FOUND`를 반환합니다.

## 권한

| 작업 | OWNER | ADMIN | MEMBER |
|---|---:|---:|---:|
| Task 조회 | 가능 | 가능 | 가능 |
| Task 생성·수정·상태 변경 | 가능 | 가능 | 가능 |
| Task 삭제 (하위 Task 포함) | 가능 | 가능 | 불가 |

## Task 응답 형식

```json
{
  "id": "task-id",
  "projectId": "project-id",
  "parentId": null,
  "title": "GitHub OAuth 로그인 구현",
  "status": "IN_PROGRESS",
  "progressRate": 0,
  "assignee": {
    "id": "user-id",
    "githubLogin": "octocat",
    "name": "Octocat",
    "profileUrl": "https://avatars.githubusercontent.com/u/1"
  },
  "createdAt": "2026-10-01T00:00:00.000Z",
  "updatedAt": "2026-10-01T00:00:00.000Z"
}
```

- `assignee`: 담당자가 없으면 `null`
- `progressRate`: Issue/PR 기반 진행률 캐시. 팀원 B의 계산 로직이 갱신하며 이 API로는 수정하지 않습니다.

## Task

### 트리 조회

`GET /projects/:projectId/tasks`

프로젝트의 전체 Task를 트리로 반환합니다. 각 노드에 `children` 배열이 있으며, 같은 부모 아래에서는 생성 순서대로 정렬됩니다.

### 단건 조회

`GET /projects/:projectId/tasks/:taskId`

### 생성

`POST /projects/:projectId/tasks`

```json
{
  "title": "JWT 토큰 갱신 처리",
  "parentId": "parent-task-id",
  "assigneeId": "user-id"
}
```

- `title`: 필수, 공백 제거 후 1~200자
- `parentId`: 선택. 생략하거나 `null`이면 최상위 Task. 같은 프로젝트의 Task여야 하며 트리 깊이는 최대 5단계
- `assigneeId`: 선택. 프로젝트 소유자 또는 멤버의 사용자 id
- 상태는 항상 `NOT_STARTED`로 시작합니다.
- 응답은 만든 Task 한 건이며 `changedAncestors`(아래 "상위 Task 자동 반영")가 함께 들어 있습니다. 완료된 상위 밑에 추가해 상위가 다시 열리면 그 목록이 담기고, 바뀐 상위가 없으면 `[]`입니다.

### 수정

`PATCH /projects/:projectId/tasks/:taskId`

`title`, `parentId`, `assigneeId` 중 하나 이상을 보냅니다. `parentId: null`은 최상위로 이동, `assigneeId: null`은 담당자 해제입니다.

- 자기 자신이나 자신의 하위 Task 밑으로는 옮길 수 없습니다 (`TASK_PARENT_INVALID`).
- 옮긴 뒤 서브트리의 가장 깊은 Task가 5단계를 넘으면 거부합니다 (`TASK_TREE_TOO_DEEP`).
- `status`는 이 API로 바꿀 수 없습니다. 아래 상태 변경 API를 사용합니다.
- 응답은 수정된 Task 한 건과 `changedAncestors`입니다. 상위를 옮겨 새 상위 Task가 다시 열리거나 시작되면 그 목록이 담기고, 그 밖의 수정은 `[]`입니다.

```json
{
  "id": "task-id",
  "parentId": "done-parent-id",
  "...": "...",
  "changedAncestors": [{ "id": "done-parent-id", "status": "IN_PROGRESS" }]
}
```

### 삭제

`DELETE /projects/:projectId/tasks/:taskId`

Task와 모든 하위 Task를 한 트랜잭션에서 삭제합니다. 연결돼 있던 Issue/PR 매핑(`GithubLink`)은 삭제하지 않고 `taskId`만 비워 프로젝트 단위 매핑으로 남깁니다.

```json
{ "id": "task-id", "deletedCount": 3 }
```

## 상태 변경

`PATCH /projects/:projectId/tasks/:taskId/status`

```json
{ "status": "DONE" }
```

### 허용하는 전이

| 현재 \ 변경 | NOT_STARTED | IN_PROGRESS | DONE |
|---|:---:|:---:|:---:|
| NOT_STARTED | - | 가능 | 가능 |
| IN_PROGRESS | 가능 | - | 가능 |
| DONE | 불가 | 가능 (재오픈) | - |

- 현재와 같은 상태로 요청하면 아무것도 바꾸지 않고 현재 값을 반환합니다.
- 하위 Task 중 DONE이 아닌 것이 있으면 DONE으로 바꿀 수 없습니다 (`409 TASK_CHILDREN_NOT_DONE`).

### 상위 Task 자동 반영

하위 Task의 상태가 바뀌거나, Task가 추가·이동되면 부모 방향으로 올라가며 상태를 맞춥니다.

- 하위에 시작된 Task가 생기면 `NOT_STARTED`인 상위 Task는 `IN_PROGRESS`가 됩니다.
- 하위에 완료되지 않은 Task가 생기면 `DONE`인 상위 Task는 `IN_PROGRESS`로 다시 열립니다.
- 하위 Task가 모두 끝나도 상위 Task를 자동으로 `DONE` 처리하지는 않습니다.

응답에는 자동으로 바뀐 상위 Task 목록이 가까운 부모부터 담깁니다.

```json
{
  "task": { "id": "task-id", "status": "IN_PROGRESS", "...": "..." },
  "changedAncestors": [
    { "id": "parent-id", "status": "IN_PROGRESS" },
    { "id": "root-id", "status": "IN_PROGRESS" }
  ]
}
```

## 주요 오류 코드

| HTTP | 오류 코드 | 의미 |
|---:|---|---|
| 400 | `VALIDATION_ERROR` | 제목 누락·길이 초과, 수정 필드 없음, 잘못된 상태 값 |
| 400 | `TASK_PARENT_INVALID` | 상위 Task가 없거나 다른 프로젝트 소속, 순환 이동 |
| 400 | `TASK_TREE_TOO_DEEP` | 트리 깊이 5단계 초과 |
| 400 | `TASK_ASSIGNEE_NOT_MEMBER` | 프로젝트 멤버가 아닌 담당자 지정 |
| 400 | `TASK_INVALID_STATUS_TRANSITION` | 허용하지 않는 상태 전이 (예: DONE → NOT_STARTED) |
| 401 | `TOKEN_MISSING` · `TOKEN_EXPIRED` · `TOKEN_INVALID` | 로그인 필요 또는 토큰 만료·무효 ([error-codes.md](error-codes.md)) |
| 403 | `PROJECT_ACCESS_DENIED` | 프로젝트 멤버 아님, 또는 삭제 시 관리자 권한 부족 |
| 404 | `PROJECT_NOT_FOUND` | 프로젝트 없음 |
| 404 | `TASK_NOT_FOUND` | Task 없음 (다른 프로젝트의 Task 포함) |
| 409 | `TASK_CHILDREN_NOT_DONE` | 완료되지 않은 하위 Task가 있는 상태에서 DONE 요청 |
