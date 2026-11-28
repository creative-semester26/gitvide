# Dashboard · Task Tree API 요구사항 초안 (프론트엔드 → 팀원 A·B)

> 상태: **협의 전 초안**. 팀원 A·B에게 전달 후 확정 예정.
> 작성: 팀원 C (Dashboard · Task Tree 담당)
>
> **2026-11-28 안내 (팀원 D):** 이 문서는 3~8주차 협의 기록이다(11절에서 끝남). 앞쪽의 `[확정 필요]`는 6절 이후와
> 팀원 A의 10회차 답변으로 정리됐다. 9회차 이후 계약(동기화, 매핑 추천, Issue 만들기, 레포 분해, 마감일 · Discord,
> 새 프로젝트 마법사)은 이 문서가 아니라 `api-github.md`, `api-projects.md`, `api-tasks.md`가 최신이다.

프론트엔드에서 목업 데이터로 화면을 먼저 구현하면서 확인된, 서버 응답에 필요한 항목과
아직 결정되지 않은 논점을 정리한다. 각 항목 뒤의 `[확정 필요]` 표시가 협의 대상이다.

---

## 1. Task Tree 조회 API — 계층 구조 표현 방식

### 논점: 중첩 배열 vs parentId 평탄 배열

| | 중첩 배열 | parentId 평탄 배열 |
|---|---|---|
| 응답 형태 | 각 Task가 `children` 배열 보유 | 모든 Task가 한 배열, 각자 `parentId` 보유 |
| 프론트 처리 | 그대로 재귀 렌더링 | 변환 후 렌더링 |
| 부분 갱신 | 해당 노드를 트리에서 찾아야 함 | 배열에서 id로 바로 접근 |
| 서버 부담 | 조회 후 트리 조립 필요 | DB 조회 결과를 그대로 직렬화 |

**프론트엔드 입장: 어느 쪽이든 대응 가능하므로 서버 구현이 단순한 쪽을 선택해도 된다.**

평탄 배열로 응답할 경우를 대비해 변환 유틸을 `src/lib/task-tree.ts`에 미리 구현해 두었다
(`buildTaskTree`). 현재 목업 데이터도 평탄 배열을 원본으로 두고 화면에서 변환해 사용 중이므로,
평탄 배열로 확정되면 목업을 API 응답으로 교체하는 것만으로 연동이 끝난다.

다만 평탄 배열로 정할 경우 다음 두 가지를 지켜 주어야 한다. `[확정 필요]`

- **정렬 순서를 서버가 보장할 것.** 프론트는 배열 순서를 그대로 화면 순서로 사용한다.
  형제 Task 간 순서 기준(생성순/우선순위)이 필요하다면 별도 `order` 필드를 요청한다.
- **부모가 응답에 포함되지 않는 Task가 없을 것.** 현재 변환 로직은 부모를 찾지 못한 Task를
  최상위로 올려 유실을 막지만, 화면상 위치가 틀어지므로 서버에서 항상 완전한 집합을 내려주어야 한다.

### 필요한 필드

| 필드 | 용도 | 비고 |
|---|---|---|
| `id` | 트리 렌더링 key, 수정/삭제 대상 지정 | 필수 |
| `parentId` | 계층 구조 (평탄 배열인 경우) | 최상위는 `null` |
| `title` | Task 제목 | 필수 |
| `status` | 상태 뱃지 표시 | 아래 enum 참고 |
| `assignee` | 담당자 아바타 표시 | 이름 외에 아바타 이미지 URL도 필요한지 `[확정 필요]` |
| `linkedIssue` | 연결된 Issue/PR 칩 표시 | 미연결 시 생략 가능 |
| `description` | 우측 상세 패널 본문 | 현재 화면에 자리만 있고 값이 없음 `[확정 필요]` |

### 상태(status) 값 `[확정 필요]`

화면에는 **미시작 / 진행 중 / 완료** 3가지로 표시한다.
서버가 `TODO` / `IN_PROGRESS` / `DONE` 같은 영문 enum으로 내려주면 프론트에서 한글 라벨로 매핑한다.
**상태 종류가 3가지를 넘어갈 계획이 있는지** 미리 알려주어야 뱃지 색상·아이콘을 함께 설계할 수 있다.

---

## 2. Dashboard 진행률 응답 형식

### 2-1. 전체 진행률

```
프로젝트 전체 진행률(%) — 정수 0~100
```

**진행률 산출 규칙이 아직 정해지지 않았다.** `[확정 필요]`
현재 프론트에서는 화면 검증용으로 **완료된 최하위(리프) Task 수 ÷ 전체 리프 Task 수**로
임시 계산하고 있다(`calcProgress`). 다음을 팀원 B와 맞춰야 한다.

- 하위 Task를 가진 상위 Task도 집계에 포함하는가, 리프만 세는가
- '진행 중' 상태에 부분 가중치(예: 0.5)를 주는가, 완료만 1로 세는가
- 반올림은 서버와 프론트 중 어디서 하는가 (**서버에서 정수로 내려주는 쪽을 선호**)

> **7주차 팀원 B 구현 반영:** `GET /projects/:projectId/progress`가 위 프론트 규칙 그대로 서버에서 계산한다
> — 리프만 집계, `DONE`만 완료(진행 중 가중치 없음), 서버에서 `Math.round` 정수, Task가 없으면 0.
> 응답은 3주차 형태 `{ projectProgress, tasks: [{ taskId, progressRate }] }`에 `leafCounts`(리프 상태별 개수)를
> 더했다. 명세는 `api-github.md` "진행률 (Dashboard)". 가중치 도입 여부는 팀 논의로 바꿀 수 있으며, 바꾸면
> 서버와 `calcProgress`를 함께 고친다. 2-2 기능 단위, 2-4 상태별 개수를 프론트 계산 대신 `leafCounts`로 받을지는 아직 미정.

### 2-2. 기능별 진행도

막대 차트로 표시한다. 항목당 **라벨 + 0~100 정수** 두 값이면 충분하다.

```
[ { id, label, percentage }, ... ]
```

**'기능'의 단위가 무엇인지 확정이 필요하다.** `[확정 필요]`
현재 프론트는 **최상위 Task 하나 = 기능 하나**로 보고 하위 Task 완료율을 집계하고 있다.
서버가 Task와 별개의 '기능' 엔티티를 둘 계획이라면 그 기준에 맞춘다.

### 2-3. 팀원별 담당 Task 현황

카드 4개로 표시한다.

```
[ { id, name, role, assignedCount, completionRate }, ... ]
```

- `role`은 화면에 그대로 출력하므로 표시용 문자열로 내려주면 된다.
- 아바타는 현재 이름 첫 글자로 대체 표시 중이다. GitHub 프로필 이미지 URL을 받을 수 있는지 `[확정 필요]`

### 2-4. Task 상태 분포

도넛 차트에 사용한다. 별도 API 없이 **Task 목록에서 프론트가 집계**하므로 추가 응답은 필요 없다.
다만 Dashboard에서 Task 목록 전체를 조회하지 않아도 되도록
**상태별 개수만 내려주는 편이 낫다면 그 형태도 수용 가능하다.** `[확정 필요]`

---

## 3. 최근 GitHub 활동 요약

```
[ { id, title, type: "issue" | "pr", status: "open" | "closed" | "merged", timestamp }, ... ]
```

- `timestamp`를 **"2시간 전" 같은 문자열로 내려줄지, ISO 8601로 내려주고 프론트가 변환할지** `[확정 필요]`
  → **ISO 8601 선호.** 문자열로 받으면 시간이 지나도 갱신되지 않는다.
- Dashboard에 노출할 **최대 건수**(현재 화면 기준 4~5건) 확인 필요

---

## 4. 공통 사항

### 4-1. 공통 응답 형식

팀원 A가 정리한 `성공 여부 · 데이터 · 메시지` 형식을 그대로 따른다.
프론트에서 공통 응답 처리 래퍼를 만들 예정이므로 **모든 엔드포인트가 예외 없이 같은 형식**이어야 한다.

### 4-2. 빈 상태

신규 프로젝트처럼 Task가 하나도 없는 경우 **빈 배열을 반환**해 주어야 한다.
`null`이 오면 차트가 깨지므로, 프론트에서도 방어 처리는 해두었지만 응답 형식 자체를 고정해 두는 편이 낫다.

### 4-3. GitHub 동기화

수동 버튼 방식으로 결정됨에 따라, 화면에서 **요청 → 진행 중 → 완료/실패** 상태를 표시해야 한다.

- 동기화가 동기 응답인지, 작업 ID를 받아 폴링하는 방식인지 `[확정 필요]`
- 실패 시 사용자에게 보여줄 메시지를 서버가 내려주는지, 프론트가 에러 코드로 매핑하는지 `[확정 필요]`

---

## 5. 확정 필요 항목 요약

| # | 항목 | 대상 |
|---|---|---|
| 1 | Task 조회 응답: 중첩 배열 vs parentId 평탄 배열 | A |
| 2 | 형제 Task 정렬 순서 보장 방식 | A |
| 3 | Task status enum 값과 상태 종류 확장 계획 | A |
| 4 | 담당자 아바타 이미지 URL 제공 여부 | A |
| 5 | Task description 필드 제공 여부 | A |
| 6 | 진행률 산출 규칙 (리프 기준 / 가중치 / 반올림 위치) | B |
| 7 | '기능'의 단위 정의 | B |
| 8 | 상태별 개수 집계 API 제공 여부 | B |
| 9 | GitHub 활동 timestamp 형식 (ISO 8601 선호) | B |
| 10 | GitHub 동기화 응답 방식 (동기 / 폴링) 및 실패 메시지 | B |

---

## 6. 3주차 후속 — 팀원 B 확정 명세와의 대조 결과

> 상태: **프론트엔드 목 API를 명세에 맞춰 정렬 완료**. 아래 표는 협의가 필요한 잔여 항목이다.
> 목 API 계약은 `src/mocks/handlers.test.ts`가 검증한다(19건).

### 6-1. 정렬 완료 (프론트 코드 반영됨)

| 기능 | 이전 프론트 경로 | 반영한 명세 경로 |
|---|---|---|
| 진행률 조회 | (프론트 임시 계산) | `GET /api/projects/{id}/progress` |
| 동기화 | `POST .../github/sync` | `POST /api/projects/{id}/syncs` |
| Repository 목록 | `GET /api/github/repositories` | `GET /api/projects/{id}/github/repos` (page·per_page) |
| Repository 연결 | (없음, 화면 상태만) | `POST .../github/repo-links` |
| Issue / PR 목록 | `GET .../github/issues` 한 건 | `GET .../github/issues` + `GET .../github/pulls` |
| Task 매핑 | `PATCH .../issues/{id}` + Task **제목** | `POST /api/tasks/{taskId}/github-links` (id·번호 기반) |

- 실패 응답은 모두 `{ success, errorCode, message }` 형식으로 통일했고, 프론트 공통 래퍼가
  `errorCode`를 `ApiError.code`로 보존한다. 코드별 화면 동작은 `src/lib/api-error-messages.ts` 참고.
- 시각은 전부 ISO 8601로 받고 화면에서 상대 시간으로 변환한다(`src/lib/format-time.ts`).

### 6-2. 협의 필요 `[확정 필요]`

| # | 항목 | 대상 | 내용 |
|---|---|---|---|
| 1 | AI 분해 저장 시점 **→ 4주차 확정(8-1)** | B | 명세는 즉시 저장 후 `createdTaskCount`만 반환한다. 현재 화면은 초안을 확인·수정한 뒤 저장하는 흐름이고 와이어프레임(`/projects/new` 2단계)도 동일하다. **저장 전 초안 반환**(또는 `dryRun`)이 필요하다. 프로젝트 생성 전 호출 가능 여부도 함께 확정해야 한다 |
| 2 | 에러코드 구현 **→ 4주차 확정(8-2)** | A·B | 정의된 코드 상당수가 백엔드에 아직 구현되어 있지 않다. 실패 응답에 `errorCode`를 항상 포함하는 것부터 합의 필요 |
| 3 | 활동 요약 엔드포인트 | B | Dashboard 최근 활동은 현재 `/issues` + `/pulls`를 프론트에서 병합한다. 요약 API 신설 여부와 노출 최대 건수를 정해야 한다 |
| 4 | Task별 progressRate 표기 | B | `progressRate`(0~100)와 화면의 3단계 상태 뱃지를 함께 어떻게 보여줄지 미정 |
| 5 | Repository 응답 필드 | B | 명세는 `id·fullName·private`만 내려준다. 목록에서 구분하려면 `description·language·updatedAt`이 필요하다 |
| 6 | 연결 상태 조회·해제 | B | `GET`/`DELETE .../github/repo-links`가 명세에 없다. 화면 복원과 연결 변경에 필요하다 |
| 7 | 프로젝트 전체 매핑 조회 | B | `GET /api/projects/{id}/github-links`가 없으면 Issue 목록 화면이 Task 수만큼 ⑧을 호출해야 한다 |
| 8 | 매핑 해제 | B | 해제 API가 명세에 없다 |
| 9 | Task.linkedIssue 중복 | A·B | Task 응답의 `linkedIssue` 문자열과 `github-links` 매핑이 이중 관리된다. 한쪽으로 일원화해야 한다 |
| 10 | 기존 이월 항목 | A | 1~5절의 Task 조회 응답 형태·정렬 순서·status enum·아바타 URL·description은 여전히 미확정 |

### 6-3. 프론트에서 먼저 정한 것 (3주차 확정)

백엔드 협의를 기다리지 않아도 되는 항목은 프론트 기준을 먼저 확정하고 목 API에 반영했다.

| 항목 | 정한 기준 | 근거 |
|---|---|---|
| 팀원별 `assignedCount` · `completionRate` | 고정값이 아니라 **해당 프로젝트 Task에서 산출**한다. 리프 Task만 세고(`calcMemberStats`), 담당 Task가 없으면 0% | 진행률(`calcProgress`)과 같은 규칙이어야 Dashboard의 두 숫자가 어긋나지 않는다. 2-3절 응답 형태는 그대로 |
| 저장 대기 표시 | 생성·수정·삭제 다이얼로그는 **서버 응답을 받은 뒤에 닫는다.** 대기 중 버튼 잠금 + 스피너, 실패 시 입력값을 남긴 채 유지 | 즉시 닫으면 실패했을 때 사용자가 입력을 잃는다 |
| ~~AI 분해 일괄 저장~~ (4주차 폐기 — 서버가 트리 전체를 한 트랜잭션으로 저장하므로 부분 실패가 없다. 8-1) | `Promise.allSettled`로 저장해 **성공분은 반영하고 실패 건수를 안내**한다. 전부 실패했을 때만 다이얼로그를 유지 | 한 건 실패로 나머지를 버리면 AI를 다시 호출해야 한다 |

> 2-3절의 아바타 URL, 6-2의 10개 항목은 여전히 협의 대기다.

---

## 7. 우선 협의 요청 — AI 분해 저장 시점 (6-2 #1 상세)

> **4주차 결정: 즉시 저장.** 결과와 프론트 반영 내용은 8-1절 참고. 아래는 결정 전 검토 기록이다.
>
> 6-2절 표에는 한 줄로만 적혀 있지만, 8주차 중간점검 전 중간 규모 재작업으로 이어질 수 있어
> 가장 먼저 결정을 요청한다. 결정만 되면 프론트 반영은 반나절 내로 끝난다.

### 지금 프론트가 가정한 흐름 (초안 반환)

1. `POST /api/tasks/decompose`가 **저장하지 않고** Task 초안 배열만 반환한다.
2. 사용자가 `/projects/new`(2단계) 또는 `AiDecomposeDialog`에서 제목·담당자·상태를 수정하고
   일부를 체크 해제할 수 있다.
3. "추가" 버튼을 눌러야 그제서야 `POST .../tasks`를 항목별로 호출해 저장한다.

이 흐름은 와이어프레임 2단계("AI 분해 결과 확인 및 수정")와 그대로 맞물려 있고,
`src/components/ai-decompose-dialog.tsx` · `src/app/projects/new/page.tsx` ·
`src/mocks/handlers.ts`의 `POST /api/tasks/decompose` 핸들러가 전부 이 가정 위에 있다.

### 팀원 B 명세가 가정한 흐름 (즉시 저장)

`POST /api/projects/{id}/task-generations`가 호출 즉시 Task를 저장하고
`createdTaskCount`만 반환한다. 이 경우 "확인 후 수정"은 저장된 Task를 다시 수정하는
별도 왕복이 되어, 지금 화면의 2단계 확인 UI 의미가 달라진다.

### 결정을 요청하는 이유 — 어느 쪽이든 코드는 바뀐다

| 선택 | 프론트가 바꿔야 하는 것 |
|---|---|
| **초안 반환 유지**(현재 화면 그대로) | 엔드포인트 경로만 `/api/tasks/decompose` → `/api/projects/{id}/task-generations?dryRun=true` 같은 형태로 교체. 화면 흐름·컴포넌트는 무변경 |
| **즉시 저장으로 전환** | `/projects/new` 2단계 UI를 "확인 후 저장"에서 "저장됨, 취소 시 삭제"로 다시 설계해야 함. `AiDecomposeDialog`의 체크박스(선택 저장)도 "저장 후 삭제"로 의미가 바뀜. 재작업 규모가 위 칸보다 크다 |

**프론트 권장안**: 초안 반환(`dryRun`) 방식. 화면을 다시 설계하지 않아도 되고,
프로젝트 생성 전(프로젝트 id가 아직 없는 시점)에도 호출 가능해야 하는
`/projects/new` 요구사항과도 맞다. 다만 최종 선택은 팀원 B의 AI 호출 비용·구현
난이도를 우선한다 — 즉시 저장 쪽이 서버 구현이 단순하다면 위 표의 재작업을 감수하고
전환한다.

**요청 시한**: 8주차 중간점검 전에는 확정되어야 화면 재작업 시간을 확보할 수 있다.

---

## 8. 4주차 확정 결과 — AI 계약 · 에러코드 · 실제 API 전환

> 기준: 백엔드 `main`(팀원 B AI Task 생성, PR #1) + `feat/project-management`(팀원 A 프로젝트·멤버 API).
> 프론트 반영 검증: `src/lib/api.test.ts`, `src/mocks/handlers.test.ts`, `src/lib/task-tree.test.ts` (총 80건).

### 8-1. AI Task 생성 — 즉시 저장으로 확정

| 항목 | 확정 내용 |
|---|---|
| 경로 | `POST /projects/{projectId}/task-generations` (프론트 서비스 계층 경로는 `/api/...`, 8-3 참고) |
| 요청 | `{ "description": string }` — 비어 있으면 `400 VALIDATION_ERROR` |
| 응답 | `{ "tasks": [{ "title", "children": [...] }] }` — **호출 즉시 저장**되며 id·담당자·상태는 없다 |
| 저장 방식 | 트리 전체를 한 트랜잭션으로 저장(최대 5단계, 초과 시 `TASK_TREE_TOO_DEEP`). 부분 저장 없음 |
| 선행 조건 | 프로젝트가 먼저 있어야 한다(멤버 권한 검사 → 호출 제한 → AI 호출 순) |
| 호출 제한 | 사용자별 60초당 5회(환경변수로 조정), 초과 시 `429 AI_RATE_LIMIT_EXCEEDED` |

**채택 이유**: 7절에서 검토한 두 안 중 즉시 저장은 백엔드에 이미 구현·검증(시연 케이스 3건, 실제 호출로 38개 Task 저장 확인)되어 있고,
트랜잭션 저장 덕분에 프론트의 부분 실패 처리가 필요 없어진다. 초안 편집 기능은 저장 후 Task Tree의 기존 수정·삭제 기능으로 대체한다.

**프론트 반영**

- `/projects/new`: 프로젝트 생성 → AI Task 생성 → 저장된 트리 확인 → "Task Tree에서 편집하기".
  AI 생성만 실패하면 만들어진 프로젝트를 기억해 두고 **재시도 시 프로젝트를 중복 생성하지 않는다.**
  호출 한도 초과처럼 다시 눌러도 같은 결과인 오류는 재시도 버튼을 잠그고 "Task 없이 이동"을 제공한다.
- `AiDecomposeDialog`(Task Tree 화면): 체크박스·담당자 선택을 없애고 "생성 → 저장된 결과 확인"으로 변경.
  응답에 id가 없으므로 생성 후 Task 목록을 다시 조회해 트리를 갱신한다.
- 3주차에 만든 일괄 저장 부분 실패 처리(`bulk-result.ts`)는 쓰는 곳이 없어져 제거했다.

### 8-2. 에러코드 — 백엔드 enum 기준으로 확정

- 모든 실패 응답에 `errorCode`가 포함된다(백엔드 전역 `HttpExceptionFilter`가 없으면 HTTP 상태로 기본 코드를 채운다).
- 프론트 대응표(`src/lib/api-error-messages.ts`)를 백엔드 `ErrorCode` 23개 기준으로 다시 맞췄다.
  - 추가: `TOKEN_MISSING` `REFRESH_TOKEN_INVALID` `OAUTH_*` `USER_NOT_FOUND` `PROJECT_ACCESS_DENIED`
    `PROJECT_OWNER_REQUIRED` `PROJECT_OWNER_IMMUTABLE` `PROJECT_MEMBER_*` `INVALID_MEMBER_ROLE`
    `AI_RATE_LIMIT_EXCEEDED` `TASK_TREE_TOO_DEEP` `GITHUB_API_ERROR` `INTERNAL_SERVER_ERROR` 등
  - 제거: 백엔드에 없는 `AI_QUOTA_EXCEEDED` `DESCRIPTION_TOO_SHORT` `AI_RESPONSE_PARSE_FAILED`
  - `VALIDATION_ERROR`는 서버 문구("프로젝트 이름을 입력해 주세요.")가 더 구체적이라 화면 문구로 덮지 않는다.
- 백엔드 코드가 하나라도 대응표에서 빠지면 `api.test.ts`의 "백엔드 에러코드 대응표" 테스트가 실패한다.
  백엔드에 코드를 추가하면 테스트의 목록과 대응표를 함께 갱신한다.
- GitHub 연동 코드(`REPO_NOT_LINKED` 등)는 팀원 B 3주차 명세 기준이며 백엔드 구현 시 다시 대조한다.

### 8-3. 실제 API 전환 방법

| 항목 | 내용 |
|---|---|
| 전환 스위치 | `.env.local`에 `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000`. 비우면 MSW 목 API(기본) |
| 경로 | 서비스 계층은 `/api/...`를 그대로 쓰고, `resolveApiUrl`이 `/api`를 떼고 base URL을 붙인다(백엔드에는 `/api` 접두사가 없다) |
| 포트 | 백엔드 기본 포트(3000)가 Next.js와 겹친다. 백엔드를 `PORT=4000`, `FRONTEND_URL=http://localhost:3000`으로 띄운다(CORS 허용 출처도 이 값) |
| 인증 헤더 | Access 토큰은 메모리에만 두고 모든 요청에 `Authorization: Bearer` |
| 재발급 | `TOKEN_EXPIRED`·`TOKEN_MISSING`(새로고침으로 토큰 유실)이면 `POST /auth/refresh`(`credentials: include`) 후 **한 번만** 재요청. 재발급 실패 시 그 오류(`REFRESH_TOKEN_INVALID` 등)를 던진다 |
| 동시 재발급 | 서버가 Refresh 토큰을 호출마다 회전시키므로, 동시에 만료된 요청들이 각자 재발급하면 두 번째부터 실패해 로그아웃된다. 진행 중인 재발급 Promise를 공유해 한 번만 호출한다 |
| 로그인 콜백 | 백엔드가 로그인 후 `/auth/callback`으로 돌려보낸다. 이 화면이 재발급으로 첫 Access 토큰을 받아 `/projects`로 이동하고, 실패하면 `/login?error=코드`로 보낸다 |
| 로그인 가드 | `/projects` 이하는 `AuthGuard`가 `authApi.ensureSignedIn()`으로 확인한다. 실제 API 모드는 메모리의 Access 토큰을 보고, 없으면(새로고침 등) 재발급을 한 번 시도해 실패할 때만 `/login`으로 보낸다. 목 API 모드는 목업 로그인이 저장한 세션 정보를 본다 |
| 로그아웃 | `authApi.logout()`이 `POST /auth/logout`을 부르고, 결과와 상관없이 세션 정보와 메모리의 Access 토큰을 지운다 |

### 8-4. 전달 사항

- **팀원 D (로그인 화면)**: 실제 연동 시 로그인 버튼은 `authApi.login()` 대신
  `window.location.href = authApi.githubLoginUrl()`로 이동한다. `/login?error=코드`의 코드는
  `describeApiError`와 같은 대응표(`API_ERROR_MESSAGES`)로 문구를 보여주면 된다. 토큰 저장·재발급은 공통 API 계층이 처리한다.
- **팀원 A**: 멤버 목록 응답(`{ id, role, user: {...} }`)에는 Dashboard가 쓰는 담당 건수·완료율이 없다.
  2-3절 형태로 별도 제공할지, 프론트가 Task 목록에서 산출할지 5주차 Task API와 함께 정한다.
  6-2 #10의 이월 항목(Task 조회 응답 형태·정렬 순서·status enum·아바타 URL·description)도 Task API 구현 전 확정이 필요하다.
  **로그인 사용자 정보 `[확정 필요]`:** OAuth 로그인은 토큰만 돌려주고 사용자 이름·아바타를 주지 않아, 실제 API 모드에서는
  사이드바와 GitHub 연동 화면이 "사용자"로만 보인다. 내 정보 조회 API(예: `GET /users/me`)가 있는지, 그리고
  `POST /auth/logout`이 Refresh 토큰을 무효화하는지 확인이 필요하다.
- **팀원 B**: 생성 응답에 저장된 Task id가 없어 프론트가 목록을 한 번 더 조회한다. 응답에 id를 포함하면 이 왕복을 줄일 수 있다(필수 아님).

## 9. 5주차 확정 결과 — Task API 연동 · 권한 · 팀원 현황

팀원 A의 Task API(`docs/api/api-tasks.md`, PR #3·#4, main `33fe1de`)를 기준으로 프론트를 전환하고,
로컬에 실제 백엔드를 띄워 화면 흐름을 확인했다. 8-4의 팀원 A 이월 항목은 이 절로 모두 정리된다.

### 9-1. Task 계약 (프론트 반영 완료)

| 항목 | 확정 내용 | 프론트 반영 |
|---|---|---|
| 조회 응답 형태 | 서버가 `children`으로 조립한 **트리**(1절 논점 종료) | 화면 상태는 `flattenTaskTree`로 펴서 들고, 그릴 때 `buildTaskTree`로 다시 만든다 |
| 정렬 | 같은 부모 아래 생성 순서 | 그대로 사용 |
| status | `NOT_STARTED` · `IN_PROGRESS` · `DONE` | 데이터는 enum, 화면 문구만 `TASK_STATUS_LABEL`로 변환 |
| 담당자 | `assignee: { id, githubLogin, name, profileUrl } \| null`, 지정은 `assigneeId`(사용자 id) | 폼은 프로젝트 멤버의 `user.id`로 선택, "담당자 없음" 지원 |
| 상태 변경 | 전용 `PATCH .../tasks/:taskId/status`, 일반 수정 API로는 불가 | 폼에서 상태를 빼고 상세 패널의 상태 선택으로 분리 |
| 상태 전이 | `DONE → NOT_STARTED` 불가, 하위 미완료 시 `DONE` 불가(409) | 전이 표에 없는 선택지는 숨기고, 하위 미완료면 이유와 함께 비활성 |
| 상위 자동 반영 | 응답 `changedAncestors`(가까운 부모부터) | 바뀐 상위 Task만 다시 그린다 |
| 삭제 | 하위 포함, `{ id, deletedCount }`, OWNER·ADMIN만 | MEMBER에게는 삭제 버튼을 보이지 않는다 |
| Issue 연결 | Task 필드가 아니라 매핑 API(팀원 B) | 폼의 "연결된 Issue" 입력 제거, 뱃지는 매핑 목록으로 표시 |
| description · 아바타 | Task에 description 없음, 아바타는 `assignee.profileUrl` | 상세 패널의 임시 설명 문구 제거 |

에러코드 4종(`TASK_PARENT_INVALID` `TASK_ASSIGNEE_NOT_MEMBER` `TASK_INVALID_STATUS_TRANSITION`
`TASK_CHILDREN_NOT_DONE`)을 대응표에 추가했다. 백엔드 목록을 5주차 main으로 갱신하자 누락 방지 테스트가
이 4건을 먼저 잡아냈다.

### 9-2. 권한 · 프로젝트 · 팀원 현황

- 화면 권한은 `src/lib/permissions.ts`에 팀원 A의 권한 표를 그대로 옮겼다(수정 OWNER·ADMIN, 프로젝트 삭제 OWNER, Task 삭제 OWNER·ADMIN). 최종 판단은 서버이며, 화면은 거부될 버튼을 미리 숨긴다.
- 프로젝트 수정(PATCH) 응답에는 `myRole`·`memberCount`가 없어 기존 값 위에 덮어쓴다.
- 프로젝트 응답에 진행률이 없어 목록 카드는 값이 있을 때만 진행률을 그린다(팀원 B 진행률 API 연동 시 채움).
- **팀원별 현황은 프론트가 Task에서 산출하는 것으로 확정**(2-3절 종료). 담당자는 이름이 아니라 `assignee.id`로 맞춘다.

### 9-3. 실제 백엔드 연동 확인 (로컬)

GitHub OAuth 화면만 건너뛰고(서버와 같은 방식으로 Refresh 토큰을 DB에 넣고 쿠키로 전달), 나머지는 실제 서버로 확인했다.

- 확인한 흐름: `/auth/callback` → `/auth/refresh` → `/users/me` → 세션 저장 → `/projects`, 새로고침 시 401 6건이 재발급 1회로 모두 복구, 손자 Task 시작 시 상위 자동 반영, 완료된 상위 밑 추가 시 재오픈, 담당자 해제, 하위 포함 삭제, MEMBER 화면 제한, Dashboard 팀원 현황.
- 발견해 고친 것: 실제 로그인 콜백 뒤 세션이 저장되지 않아 로그인 가드가 다시 `/login`으로 보내던 문제(콜백에서 `/users/me` 호출 추가), 보호 화면 새로고침 시 하이드레이션 오류(로그인 가드).
- 아직 서버에 없어 대체 표시하는 것: 진행률 API(→ Task 상태로 산출), 최근 활동·매핑 목록 API(→ 해당 영역만 실패/빈 상태).

### 9-4. 전달 사항

- **팀원 A**: Task **생성·이동** 응답에도 `changedAncestors`를 담아 주면 좋겠다. 지금은 완료된 상위 밑에 추가하면 서버가 상위를 다시 열지만 응답에 없어, 프론트가 트리를 한 번 더 조회한다(필수 아님).
- **팀원 B**: 백엔드가 `OPENAI_API_KEY` 없이는 기동하지 않는다. AI를 쓰지 않는 로컬 검증·프론트 연동을 위해 키가 없을 때는 AI 호출 시점에만 실패하도록 바꾸는 것을 제안한다.
- **팀원 B**: 프론트가 쓰는 매핑 목록(`GET /projects/:id/github-links`)과 진행률(`GET /projects/:id/progress`)이 아직 라우트에 없다(현재 404). 6~7주차 구현 시 3주차 명세 형태를 유지하면 프론트 수정 없이 연결된다.
  → 7주차 팀원 B: 두 라우트 모두 3주차 형태로 구현했다(`api-github.md` "Task – Issue/PR 매핑", "진행률 (Dashboard)").
- **팀원 D**: Task 조회가 트리 응답으로 바뀌어 Issue/PR 화면의 매핑 대상 목록에 `flattenTaskTree`를 적용했다(하위 Task까지 선택 가능). 로그인 버튼의 실제 이동(8-4)은 그대로 남아 있다.

---

## 10. 6주차 확정 결과 — GitHub 연동 API · 에러코드 31개 · 로그아웃

팀원 B의 GitHub 연동(backend PR #5·#7, `docs/api/api-github.md`)과 팀원 A의 로그아웃·에러코드 확정(PR #6,
`docs/api/error-codes.md`)을 기준으로, 3주차 명세에 맞춰 두었던 프론트 가정을 대조하고 서비스·타입·목 API를 전환했다.
기준 커밋은 backend main `7b4f08a`.

### 10-1. GitHub 계약 (프론트 반영 완료)

| 항목 | 3주차 명세 기준 프론트 가정 | 실제 구현 (팀원 B) | 프론트 반영 |
|---|---|---|---|
| 저장소 목록 | `id`(number), 설명·언어·별·갱신 시각, `page`·`per_page` | `githubId`(string), `owner`, `permissions`, `htmlUrl`. 첫 페이지 100개, 페이지 파라미터 없음. **OWNER·ADMIN만** | 카드에서 설명·언어·별 제거, 공개 여부·GitHub 링크 표시. `pull` 권한 없으면 연결 버튼 비활성. MEMBER는 목록을 부르지 않고 안내 표시 |
| 연결 | `POST .../repo-links`, 이미 연결되면 409 | `PUT .../github/repository { repositoryFullName }`, **교체 가능**, GitHub 정식 이름으로 저장 | 해제 후 재연결하던 2단계를 1회 호출로. 응답의 `repositoryFullName`을 화면에 사용 |
| 연결 상태 조회·해제 | `GET`·`DELETE .../repo-links` (신설 요청) | 별도 API 없음. 상태는 **프로젝트 응답의 `repositoryFullName`**, 해제는 `PATCH /projects/:id { repositoryFullName: null }` | 요청 철회. 연결 여부를 프로젝트 응답으로 판단 |
| state | 소문자 `open`·`closed`·`merged`, `all` | **대문자** `OPEN`·`CLOSED`·`MERGED`, 생략하면 전체. 소문자·빈 값·중복은 400 | 데이터는 대문자, 화면 표시만 소문자 라벨 |
| 담당자 | `assignee` 이름 문자열 | `assignees[]: { githubId, githubLogin, profileUrl, userId }`. 프로젝트 멤버면 `userId` | 담당자 여러 명 표시, `userId`가 있으면 "팀원" 뱃지 |
| labels · 시각 | `labels`, `createdAt`, `updatedAt`, `mergedAt` | 없음. `htmlUrl`만 추가 | 라벨·날짜 표시 제거, GitHub 링크로 대체 |
| Issue/PR 구분 | 응답의 `itemType` | 없음(엔드포인트로 구분) | 서비스 계층(`githubApi`)이 붙인다 |
| 미연결 조회 | 400 `REPO_NOT_LINKED` | **404 `NOT_FOUND`** (다른 404와 같은 코드) | Dashboard·Issue/PR 화면이 호출 전에 `repositoryFullName`으로 먼저 판단. 기존 방식이면 실서버에서 "Repository 연결" 안내가 나오지 않는다 |

- **Dashboard 최근 활동**은 시각 필드가 없어 Issue·PR을 합친 뒤 **번호 내림차순**으로 정렬한다. GitHub는 한 저장소의 Issue와 PR에 번호를 하나의 순서로 매기므로 "최근 생성순"과 같다. "최근 갱신순"은 시각 필드가 생겨야 가능하다.
- **매핑(`github-links`)·동기화(`syncs`)는 아직 서버에 없다.** 백엔드 `GithubLinkService`에 저장·조회 로직은 있지만 `GithubLinkController`에 엔드포인트가 없다. 목 API는 3주차 명세 형태를 유지하고(상태 값만 대문자로), 실서버에서는 Issue/PR 목록은 보여주되 매핑 선택만 "매핑 준비 중"으로 비활성화한다.

### 10-2. 에러코드 — 팀원 A 확정 31개 기준

- 백엔드 코드 목록(테스트)을 27개 → 31개로 갱신하자 누락 방지 테스트가 `GITHUB_OAUTH_APP_RESTRICTED`·`GITHUB_SSO_REQUIRED`·`GITHUB_REPOSITORY_NOT_ACCESSIBLE` 3건을 잡아냈고, 화면 문구를 추가했다. 세 코드와 `GITHUB_TOKEN_INVALID`는 사용자가 GitHub에서 권한을 바꿔야 풀리므로 재시도 버튼을 잠근다.
- 반대 방향 테스트를 추가했다: 대응표에 **백엔드에 없는 코드**가 남아 있으면 실패한다. 이 테스트로 3주차 명세에만 있던 `REPO_NOT_LINKED`·`REPO_ALREADY_LINKED`·`GITHUB_RATE_LIMITED`를 제거했다. 매핑 목업 전용 `GITHUB_ITEM_NOT_FOUND`·`LINK_ALREADY_EXISTS`만 예외로 두고, 매핑 API가 나오면 다시 맞춘다.

### 10-3. Task 이동 (팀원 A 5주차 API, 화면 신규)

- 상세 패널에 "상위 Task" 선택을 추가했다(`PATCH .../tasks/:taskId { parentId }`). 자기 자신·하위 Task(400 `TASK_PARENT_INVALID`)는 선택지에서 빼고, 옮긴 뒤 5단계를 넘는 위치(400 `TASK_TREE_TOO_DEEP`)는 "옮기면 N단계가 돼요"로 비활성화한다(`moveOptionsFor`).
- 이동 응답에도 `changedAncestors`가 없다. 완료된 상위 밑으로 옮기면 서버가 상위를 다시 열지만 응답에는 옮긴 Task만 있어, 생성과 같이 트리를 다시 조회한다(9-4 제안과 같은 내용).
- 5단계 Task에는 "하위 Task 추가" 버튼을 숨긴다.

### 10-4. 실제 백엔드 연동 확인 (로컬, 6주차)

Docker PostgreSQL + backend main(`7b4f08a`)을 로컬에서 실행하고 `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000`으로 연결했다.
GitHub OAuth 화면만 건너뛰고(서버와 같은 방식으로 GitHub 토큰을 암호화해 저장하고 Refresh 토큰을 쿠키로 전달), 나머지는 실제 서버로 확인했다.
GitHub 데이터는 팀 저장소 `creative-semester26/backend`(실제 PR 7건)를 **읽기만** 했다.

- 브라우저 자동화로 29개 항목 확인(소유자 24 + 멤버 5), 전부 통과.
- 확인한 것: 실제 저장소 목록·연결 해제(PATCH)·재연결(PUT), 대소문자가 다른 이름으로 연결해도 정식 이름 저장, 없는 저장소 404 `GITHUB_REPOSITORY_NOT_ACCESSIBLE`, 소문자 state 400, 실제 PR 7건 표시·merged/open 필터, 담당자 `dahye-iris` → 멤버 `userId` 매핑 4건, Dashboard 최근 활동, Task 이동(선택지 제한·완료 상위 재오픈), MEMBER 화면 제한, 로그아웃 후 세션 무효화.
- **AI Task 생성**: OpenAI 키가 없어 **AI 응답만 로컬 대체 서버로** 돌렸다(백엔드 코드 수정 없이 OpenAI SDK의 `OPENAI_BASE_URL`만 지정). 권한 확인·호출 제한·트랜잭션 저장·트리 조립은 실제 백엔드 코드가 처리했고, 생성 → Task 10개 저장 → Task Tree 3단계 표시까지 확인했다. 실제 OpenAI 응답 품질은 확인하지 않았다.
- **실서버에서만 드러나 고친 문제 — 로그아웃이 서버 세션을 끊지 못함.** 프론트(`:3000`)와 백엔드(`:4000`)는 출처가 달라, `credentials` 없이 보낸 `POST /auth/logout`에는 Refresh 쿠키가 빠진다. 서버는 쿠키가 없어도 200을 주도록 설계되어 있어(이미 만료된 상태에서도 로그아웃이 성공해야 하므로) 화면은 로그아웃되지만 `tokenVersion`이 그대로였고, 보호 화면에 다시 들어가면 재발급으로 로그인된 상태가 됐다. 재발급과 같이 `credentials: "include"`로 바꿔, 로그아웃 뒤 이전 Access 토큰 401 `TOKEN_EXPIRED`, 이전 Refresh 401 `REFRESH_TOKEN_INVALID`, DB `tokenVersion` 0 → 1을 확인했다.

### 10-5. 전달 사항

- **팀원 B**: Issue/PR 응답에 `createdAt`·`updatedAt`(PR은 `mergedAt`)을 추가해 주면 Dashboard 최근 활동을 "최근 갱신순"으로 바꿀 수 있다(지금은 번호순). 매핑 API는 3주차 명세 형태(`POST /tasks/:taskId/github-links`, `GET /projects/:id/github-links`, 해제)를 유지하면 프론트 수정 없이 연결된다.
- **팀원 A**: 로그아웃 문서(`handoff-week3-auth.md`)에 "프론트는 `credentials: 'include'`로 호출해야 한다"를 한 줄 추가하면 같은 실수를 막을 수 있다. 6주차 PR에서 정리해 준 에러코드 문서(`docs/api/error-codes.md`)는 프론트 대응표와 테스트로 맞췄다.
- **팀원 D**: GitHub 연결·Issue/PR 화면을 새 타입에 맞추는 데 필요한 부분만 고쳤다(설명·언어·별·라벨·날짜 제거, 담당자 배열, 연결 상태 판단, MEMBER 안내, 매핑 준비 중). 연결 화면의 "GitHub 계정 연동됨" 문구는 실제 연동 여부(`/users/me`의 `githubConnected`)와 무관하게 고정되어 있어 7주차 실 API 재검증 때 함께 봐 주면 좋겠다.

---

## 11. 8주차 확정 결과 — 매핑·진행률 API 실서버 전환 · MVP 화면 점검

팀원 B의 매핑·진행률 API(`member-b` `e1d31b6`, `docs/api/api-github.md` "Task – Issue/PR 매핑", "진행률 (Dashboard)")에
맞춰 서비스·타입·목 API를 전환하고, 이 브랜치를 그대로 띄운 로컬 실서버로 MVP 화면 전체를 확인했다.
프론트는 3주차 명세 경로를 유지하고 있어 **경로 변경 없이** 연결됐고, 응답 형태 차이만 반영했다.

### 11-1. 계약 대조 (프론트 반영 완료)

| 항목 | 3주차 명세 기준 프론트 가정 | 실제 구현 (팀원 B) | 프론트 반영 |
|---|---|---|---|
| 매핑 응답 | `{ id, taskId, itemType, githubItemNumber, githubState, lastSyncedAt }` | `projectId` 추가. `taskId`·`lastSyncedAt`은 **null 가능** | 타입 수정. 목 매핑 데이터에 `projectId` |
| Task 삭제 시 매핑 | 함께 삭제(목 API) | 지우지 않고 **`taskId: null`**로 프로젝트 단위 매핑으로 남김. 이것도 중복으로 봄 | 목 API를 같은 규칙으로. Task Tree는 null 매핑을 뱃지로 붙이지 않음 |
| `itemType` | 소문자 | 소문자만. 대문자는 400 `VALIDATION_ERROR` (Issue/PR `state`와 반대) | 목 API도 소문자·양의 정수만 받음 |
| 에러코드 | 목업 전용 2개 | `GITHUB_ITEM_NOT_FOUND`·`LINK_ALREADY_EXISTS`·`LINK_NOT_FOUND` 3개 정식 추가(34개) | 대응표·테스트 34개로 동기화, 목업 전용 예외 목록 삭제 |
| 진행률 응답 | `{ projectProgress, tasks[] }` | `leafCounts { total, notStarted, inProgress, done }` 추가 | Dashboard의 전체 진행률·상태 분포·기능별 진행도를 **모두 서버 응답 하나**로 표시(`summarizeProgress`). 실패하면 같은 규칙으로 트리에서 산출 |

- 진행률 계산 규칙(리프만, `DONE`만 완료, `Math.round`)은 프론트 `calcProgress`와 같다. 실서버에서 상태를 바꿔 가며 서버 값과 프론트 계산을 비교해 일치를 확인했다(71% → 79%).

### 11-2. 실제 백엔드 연동 확인 (로컬, 8주차)

`member-b`를 별도 작업 폴더(git worktree)로 띄웠다(코드 수정 없음). GitHub OAuth 화면만 건너뛰는 방식은 6주차와 같고,
GitHub 데이터는 팀 저장소 `creative-semester26/backend`(실제 PR 7건)를 **읽기만** 했다. AI 응답만 로컬 대체 서버로 돌렸다.

- **API 시나리오 16개 통과** (실제 API 63회 호출): 진행률 = 프론트 규칙, `leafCounts` 합계, 상위 Task 진행률, MEMBER 조회, 매핑 등록 201, 중복 409 `LINK_ALREADY_EXISTS`, 대문자 400, PR 번호를 issue로 요청·없는 번호 404 `GITHUB_ITEM_NOT_FOUND`, MEMBER 매핑 등록, 전체 매핑 조회, 재해제 404 `LINK_NOT_FOUND`, Task 삭제 후 `taskId: null` 유지·중복 차단, 상태 변경 후 진행률 일치.
- **화면 확인 22개 통과** (브라우저 자동화, 소유자·멤버·모바일): Dashboard 진행률·차트·최근 활동, Task Tree 매핑 뱃지, Issue/PR 화면의 매핑 선택 활성화·등록·다른 Task로 옮기기, 상태 변경 후 Dashboard 갱신, MEMBER 조회·매핑, 새 프로젝트 + AI Task 생성, GitHub 연동, 설정, 로그아웃 상태의 보호 화면 차단, 콘솔 오류 없음.
- **실서버에서만 드러나 고친 문제 2건**
  - **로그인 버튼이 실서버에서 동작하지 않음.** 실제 API 모드에서도 목업 전용 `POST /auth/login`을 불러 "Cannot POST /auth/login"이 표시됐다. 실제 모드는 백엔드 `/auth/github`로 페이지를 이동하도록 고쳤고, GitHub 인가 페이지(`client_id`·`state` 포함)까지 이동하는 것을 확인했다. 백엔드가 실패 시 돌려보내는 `/login?error=<코드>`도 화면 문구로 표시한다. OAuth App 키가 없어 GitHub 동의 이후 단계는 확인하지 못했다.
  - **새 탭에서는 사이드바 이름이 "사용자"로 나옴.** 이름은 `/auth/callback`에서만 `/users/me`로 받아 sessionStorage에 저장하는데, 새 탭·브라우저 재시작은 Refresh 쿠키로 로그인되면서 콜백을 거치지 않는다. 재발급 직후 세션이 비어 있으면 `/users/me`로 채우도록 했다(실패해도 로그인은 유지).

### 11-3. 전달 사항

- **팀원 A**: 프로젝트 **목록** 응답에 진행률이 없어 실서버에서는 `/projects` 카드의 진행률 바가 보이지 않는다(목 API에는 있다). 목록 응답에 `progress`(0~100 정수, 진행률 API와 같은 규칙)를 넣어 주면 프론트는 그대로 표시된다. 어렵다면 프론트가 프로젝트별로 진행률 API를 부르는 방법도 있으나 N번 호출이 된다.
- **팀원 B**: 매핑·진행률 API는 수정 없이 연결됐다. `member-b`를 develop에 병합하면 프론트도 같은 시점에 병합하겠다. Issue/PR 시각 필드(10-5) 요청은 그대로 유효하다.
- **팀원 D**: ① 로그인 화면(4주차 분담상 D)의 실제 GitHub 이동을 중간점검 시연 때문에 C가 먼저 고쳤다(`src/app/login/page.tsx`, 목업 모드 동작은 그대로). ② 삭제된 Task의 매핑(`taskId: null`)은 Issue/PR 화면에서 "연결됨" 뱃지는 보이지만 선택된 Task가 없다. 다른 Task를 고르면 해제 후 재등록되어 정상 동작하지만, 뱃지를 "Task 삭제됨" 등으로 구분하면 덜 헷갈린다. ③ 매핑 선택은 실서버에서 활성화되어 "매핑 준비 중" 분기는 이제 매핑 조회가 실패했을 때만 보인다.
