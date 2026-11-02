# GitHub 연동 API

모든 엔드포인트는 `Authorization: Bearer <accessToken>` 헤더가 필요합니다. 성공·실패 응답은 전역 인터셉터와 필터가 공통 형식(`{ success, data, message }` / `{ success: false, errorCode, message }`)으로 감쌉니다.

GitHub API는 **요청한 사용자 본인의 GitHub OAuth 토큰**으로 호출합니다. 프로젝트 단위로 공유하는 토큰은 없습니다.

## 권한

프로젝트 권한과 GitHub 저장소 권한은 **별개**입니다. 두 조건을 모두 만족해야 합니다.

| 작업 | 프로젝트 권한 | GitHub 저장소 권한 (요청자 본인 기준) |
|---|---|---|
| 연결 가능한 저장소 목록 조회 | OWNER, ADMIN | — (본인이 접근 가능한 저장소만 반환) |
| 저장소 연결 | OWNER, ADMIN | 연결할 저장소의 읽기 권한(`pull`) |
| Issue / PR 목록 조회 | OWNER, ADMIN, MEMBER | 연결된 저장소의 읽기 권한 |

> **프로젝트 멤버마다 GitHub 권한이 다를 수 있습니다.**
> 저장소를 연결한 ADMIN은 읽기 권한이 있어도, 다른 멤버는 그 저장소(특히 private 저장소)에 접근 권한이 없거나 소속 Organization의 앱 승인 상태가 달라 Issue/PR 조회가 `403`/`404`로 실패할 수 있습니다. 이는 해당 멤버의 GitHub 권한 문제이며 프로젝트 권한(`Member.role`)과 무관합니다.

## 목록 조회 범위

Repository·Issue·PR 목록은 모두 GitHub API의 **첫 페이지(최대 100개)만** 반환합니다.

- Repository: 최근 갱신순 (`sort=updated`)
- Issue / PR: 최근 생성순. Issue 목록은 PR을 제외하므로 100개보다 적을 수 있습니다.

## 연결 가능한 저장소 목록

`GET /projects/:projectId/github/repos`

로그인 사용자가 접근 가능한 개인·협업·Organization 저장소(private 포함)를 반환합니다. 프로젝트에 저장소가 연결되어 있지 않아도 호출할 수 있습니다.

```json
[
  {
    "githubId": "123456",
    "name": "backend",
    "fullName": "creative-semester26/backend",
    "private": true,
    "htmlUrl": "https://github.com/creative-semester26/backend",
    "owner": {
      "githubId": "7890",
      "githubLogin": "creative-semester26",
      "profileUrl": "https://avatars.githubusercontent.com/u/7890"
    },
    "permissions": { "admin": false, "push": true, "pull": true }
  }
]
```

- `fullName`: 저장소 연결 요청의 `repositoryFullName`에 그대로 사용합니다.
- `permissions`: 요청자 본인의 GitHub 권한입니다. `pull`이 `false`인 저장소는 연결할 수 없습니다.
- Organization이 OAuth App 접근을 제한한 경우 목록에 나타나지 않거나, 연결 시 `GITHUB_OAUTH_APP_RESTRICTED`로 실패할 수 있습니다.

## 저장소 연결

`PUT /projects/:projectId/github/repository`

```json
{ "repositoryFullName": "owner/repo" }
```

처리 순서:

1. 프로젝트 OWNER/ADMIN 확인
2. `owner/repository` 형식 검증 (앞뒤 공백 제거)
3. 요청자 GitHub 토큰으로 `GET https://api.github.com/repos/{owner}/{repo}` 호출
4. 요청자에게 읽기 권한(`permissions.pull`)이 있는지 확인
5. GitHub가 반환한 **정식 `full_name`**을 `Project.repositoryFullName`에 저장

2~4 중 하나라도 실패하면 DB를 수정하지 않습니다. 이미 다른 저장소가 연결되어 있으면 새 저장소로 교체합니다.

응답:

```json
{
  "projectId": "project-id",
  "repositoryFullName": "Owner/Repo",
  "repository": {
    "githubId": "123456",
    "name": "Repo",
    "fullName": "Owner/Repo",
    "private": true,
    "htmlUrl": "https://github.com/Owner/Repo",
    "owner": { "githubId": "7890", "githubLogin": "Owner", "profileUrl": "https://avatars.githubusercontent.com/u/7890" },
    "permissions": { "admin": false, "push": true, "pull": true }
  }
}
```

- `repositoryFullName`은 입력값과 대소문자가 다르거나, 이름이 변경된 저장소라면 새 이름일 수 있습니다. 화면에는 응답 값을 사용하세요.
- `repository`는 목록 조회 항목과 같은 형식입니다.

### 연결 해제

별도 API 없이 기존 `PATCH /projects/:projectId`에 `{ "repositoryFullName": null }`을 보냅니다 ([api-projects.md](api-projects.md)).

### 오류

| HTTP | errorCode | 의미 | 프론트 안내 예시 |
|---:|---|---|---|
| 400 | `VALIDATION_ERROR` | `owner/repository` 형식이 아님 | 저장소 이름 확인 |
| 403 | `PROJECT_ACCESS_DENIED` | 프로젝트 OWNER/ADMIN이 아님 | 관리자에게 요청 |
| 404 | `PROJECT_NOT_FOUND` | 프로젝트 없음 | — |
| 404 | `USER_NOT_FOUND` | 저장된 GitHub 토큰 없음 | 다시 로그인 |
| 403 | `GITHUB_TOKEN_INVALID` | GitHub 토큰 만료 또는 권한 철회 (GitHub 401) | GitHub 다시 로그인 |
| 403 | `GITHUB_OAUTH_APP_RESTRICTED` | Organization이 이 OAuth App 접근을 제한 | Organization 관리자에게 앱 승인 요청 |
| 403 | `GITHUB_SSO_REQUIRED` | Organization SAML SSO 인증 필요 | GitHub에서 SSO 인증 후 재시도 |
| 403 | `GITHUB_REPOSITORY_NOT_ACCESSIBLE` | 저장소 접근 거부 또는 읽기(`pull`) 권한 없음 | 저장소 권한 확인 |
| 404 | `GITHUB_REPOSITORY_NOT_ACCESSIBLE` | 저장소가 없거나 접근 권한 없는 private 저장소 (GitHub가 둘을 구분하지 않음) | 저장소 이름·권한 확인 |
| 429 | `GITHUB_API_ERROR` | GitHub API 호출 한도 초과 | 잠시 후 재시도 |
| 502 | `GITHUB_API_ERROR` | GitHub 연결 실패 또는 GitHub 서버 오류 | 잠시 후 재시도 |

- GitHub 토큰 문제는 `401`이 아니라 `403`으로 내립니다. `401`은 우리 서비스 토큰(JWT) 만료를 뜻하며, 프론트가 `/auth/refresh`를 반복 호출하지 않도록 구분합니다.
- 원인별 errorCode(`GITHUB_TOKEN_INVALID`, `GITHUB_OAUTH_APP_RESTRICTED`, `GITHUB_SSO_REQUIRED`, `GITHUB_REPOSITORY_NOT_ACCESSIBLE`)는 현재 **저장소 연결 API에서만** 사용합니다. 목록·Issue·PR 조회는 기존과 같이 `GITHUB_API_ERROR`를 반환합니다.

## Issue 목록

`GET /projects/:projectId/github/issues?state=OPEN|CLOSED`

연결된 저장소의 Issue를 반환합니다(PR 제외). `state`를 생략하면 OPEN/CLOSED를 모두 반환합니다.

```json
[
  {
    "number": 12,
    "title": "로그인 버그 수정",
    "state": "OPEN",
    "htmlUrl": "https://github.com/owner/repo/issues/12",
    "assignees": [
      {
        "githubId": "101",
        "githubLogin": "octocat",
        "profileUrl": "https://avatars.githubusercontent.com/u/101",
        "userId": "clx1abc..."
      }
    ]
  }
]
```

## PR 목록

`GET /projects/:projectId/github/pulls?state=OPEN|CLOSED|MERGED`

연결된 저장소의 PR을 반환합니다. Issue와 같은 형식이며 `state`는 `OPEN` | `CLOSED` | `MERGED`입니다 (closed이면서 `merged_at`이 있으면 `MERGED`). `state`를 생략하면 모두 반환합니다.

### state 필터

- 값은 응답의 `state`와 같은 **대문자**만 허용합니다. 소문자, 빈 값(`?state=`), 중복 지정(`?state=OPEN&state=CLOSED`), Issue에 `MERGED`는 `400 VALIDATION_ERROR`입니다.
- PR의 `CLOSED`/`MERGED`: GitHub Pulls API에는 merged 상태가 없어, 최근 닫힌 PR 100개를 받은 뒤 `merged_at`으로 나눕니다. 그래서 결과가 100개보다 적을 수 있고, 그보다 오래된 PR은 나오지 않습니다.

### assignee 담당자 매핑 (`userId`)

- 각 assignee의 GitHub 계정(`githubId`)으로 가입한 사용자가 **이 프로젝트의 소유자 또는 멤버**이면 `userId`에 그 사용자의 id가 들어갑니다. Task 담당자(`assignee.id`), 멤버 목록(`user.id`)과 같은 값입니다.
- 서비스에 가입하지 않았거나 프로젝트 멤버가 아니면 `userId: null`입니다. 멤버에서 제거되면 다음 조회부터 `null`이 됩니다.
- 조회 시점에 계산할 뿐이며, Task 담당자를 바꾸거나 DB에 저장하지 않습니다.
- 저장소 목록·연결 응답의 `owner`에는 `userId`가 없습니다.

### Issue / PR 공통 오류

| HTTP | errorCode | 의미 |
|---:|---|---|
| 400 | `VALIDATION_ERROR` | 허용하지 않는 `state` 값 |
| 403 | `PROJECT_ACCESS_DENIED` | 프로젝트 멤버가 아님 |
| 404 | `NOT_FOUND` | 프로젝트에 연결된 저장소가 없음 |
| 403 | `GITHUB_API_ERROR` | GitHub 토큰 무효 또는 저장소 접근 거부 |
| 404 | `GITHUB_API_ERROR` | 저장소가 없거나 접근 권한 없음 |
| 429 / 502 | `GITHUB_API_ERROR` | 호출 한도 초과 / GitHub 오류 |

## Task – Issue/PR 매핑

Task와 연결된 저장소의 Issue/PR을 연결합니다. 경로·필드는 프론트 3주차 명세(목 API)를 그대로 따릅니다.

| 작업 | 경로 | 프로젝트 권한 |
|---|---|---|
| 매핑 등록 | `POST /tasks/:taskId/github-links` | OWNER, ADMIN, MEMBER (Task가 속한 프로젝트 기준) |
| Task 매핑 조회 | `GET /tasks/:taskId/github-links` | OWNER, ADMIN, MEMBER |
| 프로젝트 전체 매핑 조회 | `GET /projects/:projectId/github-links` | OWNER, ADMIN, MEMBER |
| 매핑 해제 | `DELETE /projects/:projectId/github-links/:linkId` | OWNER, ADMIN, MEMBER |

### 매핑 등록

`POST /tasks/:taskId/github-links`

```json
{ "itemType": "issue", "githubItemNumber": 12 }
```

- `itemType`: `issue` | `pr` (**소문자**. 프론트 명세 기준이며 `state` 값과 달리 대문자는 400)
- `githubItemNumber`: 양의 정수(JSON number)

처리 순서:

1. 입력값 검증 (DB·GitHub 조회 전)
2. Task 존재 확인 → 없으면 `TASK_NOT_FOUND`
3. Task가 속한 프로젝트의 멤버 확인, 연결된 저장소 확인, 요청자 GitHub 토큰 조회 (Issue/PR 목록 조회와 같은 기준)
4. 같은 프로젝트에 같은 Issue/PR 매핑이 있는지 확인 → 있으면 `LINK_ALREADY_EXISTS` (GitHub 호출 전)
5. 요청자 GitHub 토큰으로 `GET /repos/{owner}/{repo}/issues/{n}` 또는 `/pulls/{n}` 호출해 존재·유형·소속 저장소 확인
6. 중복을 다시 확인하고 저장 (Serializable 트랜잭션, 동시 요청 대비)

응답 (`201`):

```json
{
  "id": "cm2...",
  "projectId": "cm1...",
  "taskId": "cm3...",
  "itemType": "issue",
  "githubItemNumber": 12,
  "githubState": "OPEN",
  "lastSyncedAt": "2026-10-25T01:00:00.000Z"
}
```

- `githubState`: 등록 시점에 GitHub에서 확인한 상태(`OPEN` | `CLOSED` | `MERGED`). 이후 변화는 동기화(9주차)에서 반영합니다.
- `lastSyncedAt`: 등록한 시각. API 이전에 저장된 매핑은 `null`일 수 있습니다.
- **같은 Issue/PR은 프로젝트 안에서 Task 하나에만** 매핑됩니다. 다른 Task로 옮기려면 해제 후 다시 등록합니다.
- Task를 삭제하면 매핑은 `taskId: null`인 프로젝트 단위 매핑으로 남으며([api-tasks.md](api-tasks.md)), 이것도 중복으로 봅니다.

### 매핑 조회

`GET /projects/:projectId/github-links`, `GET /tasks/:taskId/github-links`

등록 응답과 같은 형식의 배열을 먼저 등록한 순서로 반환합니다. 없으면 `[]`. DB에 저장된 값만 읽고 GitHub를 호출하지 않습니다. 프로젝트 전체 조회에는 `taskId: null` 매핑도 포함됩니다.

### 매핑 해제

`DELETE /projects/:projectId/github-links/:linkId` → `data: null`

매핑만 지우며 GitHub의 Issue/PR은 바뀌지 않습니다. 다른 프로젝트의 매핑 id는 `LINK_NOT_FOUND`입니다.

### 오류

| HTTP | errorCode | 의미 |
|---:|---|---|
| 400 | `VALIDATION_ERROR` | `itemType`·`githubItemNumber` 형식 오류 |
| 403 | `PROJECT_ACCESS_DENIED` | 프로젝트 멤버가 아님 |
| 404 | `TASK_NOT_FOUND` | Task 없음 |
| 404 | `PROJECT_NOT_FOUND` | 프로젝트 없음 (조회·해제) |
| 404 | `NOT_FOUND` | 프로젝트에 연결된 저장소가 없음 (등록) |
| 404 | `USER_NOT_FOUND` | 저장된 GitHub 토큰 없음 (등록) |
| 404 | `GITHUB_ITEM_NOT_FOUND` | 저장소에 해당 번호가 없음, 삭제됨, Issue로 요청했는데 PR(또는 반대), 다른 저장소로 이동된 Issue |
| 409 | `LINK_ALREADY_EXISTS` | 같은 Issue/PR이 이미 매핑됨 |
| 404 | `LINK_NOT_FOUND` | 해제할 매핑 없음 |
| 403 / 404 / 429 / 502 | `GITHUB_API_ERROR` | GitHub 토큰 무효·저장소 접근 거부 / 저장소 없음 / 호출 한도 초과 / GitHub 오류 (Issue/PR 조회와 같은 규칙) |

## 진행률 (Dashboard)

`GET /projects/:projectId/progress` — 프로젝트 멤버(OWNER·ADMIN·MEMBER) 누구나 조회합니다. GitHub를 호출하지 않으며 DB를 읽기만 합니다.

```json
{
  "projectProgress": 60,
  "leafCounts": { "total": 5, "notStarted": 1, "inProgress": 1, "done": 3 },
  "tasks": [
    { "taskId": "task-a", "progressRate": 67 },
    { "taskId": "task-a-1", "progressRate": 100 }
  ]
}
```

- `projectProgress`: 완료 리프 Task 수 ÷ 전체 리프 Task 수 × 100을 `Math.round`한 0~100 정수. 리프가 없으면 `0`.
- `leafCounts`: 리프 Task(하위 Task가 없는 Task)의 상태별 개수. `total = notStarted + inProgress + done`.
- `tasks`: 프로젝트의 모든 Task를 트리 순서(부모 → 자식, 형제는 생성 순서)로. 리프는 `0` 또는 `100`, 상위 Task는 하위 리프 전체 중 완료 비율입니다(바로 아래 자식 평균이 아님).

계산 규칙:

- 리프만 셉니다. 상위 Task는 자기 상태와 상관없이 집계하지 않습니다(중복 집계 방지).
- 완료는 Task 상태 `DONE`만입니다. `IN_PROGRESS`는 부분 가중치 없이 미완료로 셉니다.
- 연결된 Issue/PR 상태(`CLOSED`·`MERGED`)로 Task를 완료 처리하지 않습니다. GitHub 상태를 Task 상태에 반영하는 것은 동기화(아래 "동기화")의 몫이며, 동기화가 Task 상태를 바꾸면 진행률은 이 규칙으로 따라갑니다.
- 부모가 프로젝트에 없는 Task는 최상위로 봅니다(Task 트리 조회와 같은 규칙).
- 프론트 `calcProgress`·`calcTaskProgressRates`(`frontend/src/lib/task-tree.ts`)와 같은 결과를 냅니다(`backend/src/progress/progress.frontend-parity.spec.ts`).

| 상태 | errorCode | 상황 |
|---|---|---|
| 401 | `TOKEN_MISSING` / `TOKEN_INVALID` / `TOKEN_EXPIRED` | 인증 실패 |
| 403 | `PROJECT_ACCESS_DENIED` | 프로젝트 멤버가 아님 |
| 404 | `PROJECT_NOT_FOUND` | 프로젝트 없음 |

- Task 응답의 `progressRate` 컬럼(캐시)은 이 API가 갱신하지 않아 `0`으로 남습니다. Task별 진행률은 이 API의 `tasks`를 사용하세요.

## 동기화

`POST /projects/:projectId/syncs` (팀원 A 9주차, `backend/src/syncs/`)

Dashboard의 동기화 버튼이 호출합니다. 요청 본문은 없고, 프로젝트 멤버면 누구나 호출할 수 있습니다. 작업 ID를 돌려주는 방식이 아니라, 요청 한 번 안에 끝나는 동기 응답(`200`)입니다.

```json
{
  "syncedAt": "2026-11-01T03:00:00.000Z",
  "updatedTaskCount": 2,
  "syncedLinkCount": 5
}
```

- `syncedAt`: 동기화 시각. `Project.lastSyncedAt`(프로젝트 응답의 `lastSyncedAt`)과, 이번에 상태를 확인한 매핑의 `lastSyncedAt`에 같은 값으로 저장합니다.
- `updatedTaskCount`: 이번 동기화로 `DONE`이 된 Task 수입니다.
- `syncedLinkCount`: GitHub에서 상태를 다시 확인한 매핑 수입니다.

처리 순서:

1. 멤버 권한, 연동 저장소, 요청자의 GitHub 토큰을 확인합니다(Issue/PR 조회와 같은 `getRepositoryContext`).
2. 프로젝트의 매핑마다 GitHub에서 현재 상태를 조회합니다. 매핑 등록 때와 같은 `getRepositoryItemState`를 쓰고, 동시에 최대 5건씩 보냅니다.
3. 한 트랜잭션에서 매핑의 `githubState`·`lastSyncedAt`, 완료 Task, `Project.lastSyncedAt`을 저장합니다.

Task 완료 규칙:

- Task에 연결된 Issue/PR이 **모두** `CLOSED` 또는 `MERGED`이면 Task를 `DONE`으로 바꿉니다. 하나라도 `OPEN`이면 바꾸지 않습니다.
- 완료되지 않은 하위 Task가 있는 Task는 건너뜁니다(상태 변경 API의 `TASK_CHILDREN_NOT_DONE`과 같은 규칙). 하위와 상위가 함께 대상이면 하위부터 처리하므로 둘 다 완료될 수 있습니다.
- 상위 Task 자동 반영(`NOT_STARTED` → `IN_PROGRESS`)은 상태 변경 API와 같습니다.
- Issue가 다시 열려도 이미 `DONE`인 Task를 되돌리지 않습니다. 완료 취소는 사람이 판단합니다.
- 진행률(`GET .../progress`)은 Task 상태로 계산하므로, 동기화 뒤에 다시 조회하면 바뀐 값이 나옵니다.

GitHub에서 삭제되었거나 다른 저장소로 옮겨진 항목(`GITHUB_ITEM_NOT_FOUND`)은 건너뛰고, 그 매핑은 저장된 상태를 그대로 둡니다. 그 밖의 GitHub 오류가 나면 동기화 전체가 실패하고 아무것도 저장하지 않습니다.

| 상태 | errorCode | 상황 |
|---|---|---|
| 401 | `TOKEN_MISSING` / `TOKEN_INVALID` / `TOKEN_EXPIRED` | 인증 실패 |
| 403 | `PROJECT_ACCESS_DENIED` | 프로젝트 멤버가 아님 |
| 404 | `PROJECT_NOT_FOUND` | 프로젝트 없음 |
| 404 | `NOT_FOUND` | 연동된 저장소가 없음 |
| 401·403·502 | `GITHUB_TOKEN_INVALID` / `GITHUB_API_ERROR` 등 | GitHub 호출 실패(Issue / PR 공통 오류와 같음) |

## 알려진 한계

- **매핑에는 저장소 정보가 저장되지 않습니다.** `GithubLink`에 저장소 컬럼이 없어, 프로젝트의 연결 저장소를 다른 저장소로 바꾸면 기존 매핑의 번호는 이전 저장소 기준으로 남습니다. 저장소를 바꾼 뒤에는 매핑을 정리해야 합니다(스키마 보강은 팀원 A와 협의 대상).
- 중복 방지는 DB 유니크 제약이 아니라 Serializable 트랜잭션으로 처리합니다. 스키마에 `@@unique([projectId, type, issuePrNumber])`를 추가하면 DB 수준에서도 보장할 수 있습니다(마이그레이션 필요, 협의 대상).

- **기존 `PATCH /projects/:projectId`는 GitHub 검증을 거치지 않습니다.** `repositoryFullName`을 형식 검사만 하고 저장하므로, 이 경로로 연결하면 존재하지 않거나 접근할 수 없는 저장소도 저장될 수 있습니다(`POST /projects`도 동일). 저장소 **연결**에는 `PUT /projects/:projectId/github/repository`를 사용하고, PATCH는 연결 **해제**(`null`)에만 사용하세요. PATCH에서 검증을 강제하는 것은 프로젝트 관리 모듈 담당자와 협의 후 진행합니다.
- 연결 시점에 검증한 권한은 연결한 사용자 기준이며, 이후 권한 변경·토큰 철회·Organization 정책 변경은 Issue/PR 조회 시점에 오류로 드러납니다.
- 목록은 첫 페이지(최대 100개)까지만 반환합니다.
