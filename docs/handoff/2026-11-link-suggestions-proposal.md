# 매핑 자동 추천 API 제안 (팀원 D → 팀원 A)

작성 2026-11-14 · 상태: **서버 구현 완료(2026-11-15, 팀원 A `member-a-week11`)** · 프론트 목업과 화면은 `member-d`에 있음

> **A의 답변 (2026-11-15):** 이 문서의 계약(경로·필드 이름)을 **그대로** 구현했습니다. 명세는 `docs/api/api-github.md`의 "매핑 추천 조회·수락·무시".
> - 추천은 **DB에 저장**합니다(`LinkSuggestion` 테이블). 동기화 때마다 계산하면 "무시한 추천을 다시 만들지 않는다"를 지킬 수 없기 때문입니다. 같은 PR은 프로젝트에서 추천 한 건이고, 무시·수락한 PR은 다시 추천하지 않습니다.
> - 자동 인식(10회차)은 **추천으로 바꿨습니다.** 동기화는 더 이상 PR을 바로 매핑하지 않습니다. 그래서 권고 3(MERGED일 때만 완료)은 따로 두지 않았습니다. 완료 판정에 쓰이는 매핑이 모두 사람이 확인한 것(수동 등록 또는 추천 수락)이라 수동 매핑과 같은 규칙(`CLOSED`·`MERGED` 모두 완료)을 씁니다. 이 규칙을 `MERGED`만으로 좁힐지는 별도 결정이 필요합니다.
>   **→ 2026-11-28 결정(팀 합의, 팀원 D 반영):** PR은 `MERGED`일 때만 완료로 보고, 병합 없이 닫힌 PR은 완료 판정에서 뺍니다(`syncs.service.ts`, 명세 "Task 완료 규칙").
> - 동기화 응답의 `autoLinkedCount`는 `suggestedCount`(새로 만든 추천 수)로 바꿨습니다. 프론트는 이 필드를 쓰지 않았습니다.
> - 서버에 아직 이 API가 배포되지 않은 환경(404)에서는 카드를 숨기는 지금 동작 그대로 두면 됩니다.
> - 아래 본문은 제안 당시 그대로 둡니다("서버 쪽 권고 1·2·3", "정해 주실 것"은 위 답변으로 정리됨).

## 왜 제안하나

지금 동기화(`POST /projects/:projectId/syncs`, `backend/src/syncs/syncs.service.ts`)는 PR 본문의
`Task: <id>`나 브랜치 `task/<id>-…`를 보면 **바로 매핑을 저장**하고, 그 PR이 `CLOSED`이기만 해도
Task를 완료로 바꾼다. 2026-11-13 자동 보안 검토가 이 흐름을 짚었다.

- 동기화는 연결 저장소의 PR을 작성자·포크 여부와 상관없이 모두 읽는다. 공개 저장소면 팀원이 아닌
  사람도 Task id를 적은 PR을 열 수 있고, Task id는 팀원이 쓴 브랜치 이름·PR 본문에 그대로 드러난다.
- 외부인이 PR을 열었다가 바로 닫으면 다음 동기화 때 그 Task가 완료되고 진행률이 오른다.
  팀원이 실수로 PR을 닫아도 같다.

PRD의 "Issue/PR ↔ Task 매핑 자동 **추천**"과도 맞추려고, 자동 인식 결과를 바로 저장하지 않고
**추천으로 보여 준 뒤 팀원이 확인**하는 흐름을 제안한다. 화면은 10회차 D "매핑 자동 추천 UI"다.

## 서버 쪽 권고

1. 동기화의 자동 인식 결과는 매핑이 아니라 **추천**으로 저장한다(같은 PR은 한 번만, 무시한 추천은 다시 만들지 않음).
2. 추천에 PR 작성자의 `author_association`과 포크 여부(`head.repo.fork` 또는 `head.repo.full_name !== base.repo.full_name`)를 함께 남긴다.
3. 자동으로 연결된 PR은 `MERGED`일 때만 완료 판정에 넣는다. 병합 없이 닫힌 PR로는 완료하지 않는다.
   (1을 하면 사람이 확인한 매핑만 남으므로, 3은 수동 매핑 규칙과 맞출지 함께 정한다.)

## 제안 엔드포인트

권한: 조회는 프로젝트 멤버, 수락·무시는 매핑 등록과 같게(멤버 누구나). 응답은 공통 형식.

### 추천 목록

`GET /projects/:projectId/link-suggestions` → `200`

```json
[
  {
    "id": "ls_1",
    "itemType": "pr",
    "githubItemNumber": 38,
    "title": "Discord 일일 요약 설정 화면",
    "htmlUrl": "https://github.com/owner/repo/pull/38",
    "author": "yujin-choi",
    "authorAssociation": "MEMBER",
    "headRepoIsFork": false,
    "branch": "task/t4-2-discord-settings",
    "githubState": "OPEN",
    "taskId": "t4-2",
    "taskTitle": "Issue/PR 매핑 UI",
    "reason": "BRANCH"
  }
]
```

- `authorAssociation`: GitHub의 값 그대로(`OWNER`·`MEMBER`·`COLLABORATOR`·`CONTRIBUTOR`·`NONE` 등). 화면은 앞의 셋이 아니면 "외부 기여자"로 표시한다.
- `reason`: `BODY`(PR 본문 `Task: <id>`) 또는 `BRANCH`(브랜치 이름).
- 이미 매핑된 PR, 무시한 추천, 삭제된 Task를 가리키는 추천은 넣지 않는다.

### 수락

`POST /projects/:projectId/link-suggestions/:suggestionId/accept` → `201`, 응답은 매핑 등록과 같은 `TaskGithubLink`.
추천은 목록에서 빠진다.

| 상태 | errorCode | 상황 |
|---|---|---|
| 404 | `NOT_FOUND` | 추천이 없음(이미 처리됨) |
| 409 | `LINK_ALREADY_EXISTS` | 그 사이 같은 PR이 수동으로 매핑됨. 추천은 목록에서 빠진다 |

### 무시

`POST /projects/:projectId/link-suggestions/:suggestionId/dismiss` → `200`(data `null`). 같은 PR·Task 조합은 다시 추천하지 않는다.

## 프론트 현황 (member-d)

- 서비스: `githubApi.listLinkSuggestions`·`acceptLinkSuggestion`·`dismissLinkSuggestion` (위 계약 그대로)
- 목업: 추천 2건(팀원 브랜치 표기 PR #38, 외부 기여자 포크·본문 표기·닫힘 PR #27)
- 화면: Issue/PR 목록 위 "추천 연결 n건" 카드. 외부 기여자·포크는 경고 뱃지. [연결]·[무시]
- 실제 서버에 API가 없으면(404) 카드를 조용히 숨긴다. 서버가 생기면 서비스 함수만 맞추면 된다.

## 정해 주실 것

- 위 경로·필드 이름을 그대로 쓸지, 추천을 DB에 남길지(동기화 때마다 계산할지)
- 자동 인식(10회차 A)을 추천으로 바꿀지, 지금처럼 바로 매핑하되 3번(MERGED만 완료)만 적용할지
