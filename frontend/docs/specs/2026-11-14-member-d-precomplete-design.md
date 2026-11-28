# D 몫 미리 끝내기 설계 (2026-11-14)

> **상태: 완료 (2026-11-14 구현, 로드맵 10·11회차 D ✅).** 실행 계획은 `../plans/2026-11-14-member-d-precomplete.md`.

## 왜

D 줄에 남은 🟡 항목이 "C가 먼저 해야 끝난다"는 이유로 멈춰 있다. 11월 들어 D 말고는 프론트 코드를 고친 사람이 없고,
레포 분해 확인 화면에 필요한 서버 API(B)도 develop에 있다. C의 확인을 기다리지 않고 **D 항목과 D가 찾은 문제**는 D가
직접 끝내고, C에게는 무엇을 반영했는지 알린다.

## 범위

| # | 작업 | 로드맵 | 닿는 파일 |
|---|---|---|---|
| 1 | "이 레포로 Task Tree 만들기" 확인 화면 + 진입 카드 켜기 | 11회차 D 🟡 | 새 페이지(`tasks/from-repository/`), `feature-flags.ts`, 목업 |
| 2 | 모바일 Dashboard 배치 변경 | 10회차 D 🟡 | Dashboard 페이지(C 파일) |
| 3 | D 점검에서 찾은 C 화면 사항 수정 | 11회차 D 🟡 "디자인 개선 주도" | `task-tree.tsx`, Dashboard 페이지, 목업 시작 경로 |
| 4 | 미뤄 둔 작은 개선 6건 | — | D 파일 |
| 5 | 넘김 문서·로드맵 D 줄 갱신 | — | `docs/handoff/2026-11-member-d-to-c.md`, `roadmap.md` D 줄 |

**하지 않는 것 (비목표)**
- 로드맵 C 항목: Task Tree "Issue 만들기" 버튼, 마지막 동기화 시각 상시 표시, 진행률 근거, 정체 Task. C 몫으로 둔다.
- 매핑 자동 추천 실연동(A 서버 대기), 정체 Task(B 기준 대기), 실서버 재검증(키·저장소·채널 대기).
- C 파일은 위 2·3번에 필요한 부분만 고친다. 구조 정리·리팩터링은 하지 않는다.

**실패로 보는 것 (반목표)**
- 페이지에 들어가기만 해도 AI 호출 횟수가 줄어드는 것.
- 저장 버튼 연타·재전송으로 Task가 두 번 만들어지는 것(서버가 409로 막지만 화면도 막는다).
- 데스크톱 Dashboard 배치가 달라지는 것.

## 1. 레포 분해 확인 화면 (방식 B: 가벼운 수정)

### 고른 방식과 버린 대안
- A. 미리보기만 — AI가 이상한 Task 하나를 만들어도 다시 만드는 수밖에 없고, 그때마다 AI 호출을 쓴다. 버림.
- **B. 가벼운 수정 (선택)** — 제목 고치기, Task 지우기(하위 포함), Task에서 Issue 빼기. "초안 → 다듬기 → 저장" 흐름이 서고
  테스트 범위가 감당할 만하다.
- C. 전체 편집(추가·이동·끌어 옮기기) — 키보드 대체 동작까지 2~3배 작업. 저장 뒤 Task Tree에서 할 수 있는 일과 겹친다. 버림.

### 서버 계약
`docs/api/api-github.md` "저장소 기반 Task Tree 초안"(B, 협의 전 초안). 화면은 이 문서를 그대로 따른다.
- `POST /api/projects/:id/repository-task-drafts` → 200 초안 `{ repositoryFullName, readme, tasks, issues, source, adjustments }`
- `POST /api/projects/:id/repository-task-drafts/apply` `{ repositoryFullName, tasks }` → 201 `{ createdTaskCount, createdLinkCount, tasks }`
- 서비스 함수는 `src/lib/services/github.ts`에, 타입은 `src/lib/domains/github.ts`에 둔다.

### 화면 흐름 (주소 `/projects/[id]/tasks/from-repository`)
1. **들어가기 전 확인** (프로젝트·Task 목록을 읽음)
   - 저장소 미연결 → 기존 `RepoNotLinkedState`.
   - Task가 이미 있음 → "이미 Task가 있는 프로젝트예요" 안내 + Task Tree로 가는 링크. 초안 버튼 없음.
   - 불러오기 실패 → 다시 시도 버튼이 있는 EmptyState.
2. **시작 안내**: 연결 저장소 이름, "README와 열린 Issue를 읽어 AI가 Task Tree 초안을 만들어요. AI 호출 1회를 써요",
   "초안 만들기" 버튼. **페이지에 들어가자마자 호출하지 않는다.**
3. **만드는 중**: 버튼 비활성 + 진행 문구(`aria-live`).
4. **초안 편집**
   - 위쪽 요약: "README와 열린 Issue n건을 읽었어요". `omittedIssueCount > 0`이면 "최근 50건만 읽었어요" 안내.
     `adjustments`에서 0이 아닌 값이 있으면 한 줄로 "AI 결과 중 일부를 고쳤어요"(세부 숫자는 builder 재량).
   - 트리: 들여쓰기 목록(`ul`/`li`, 단계별 들여쓰기). Task마다
     - 제목 입력칸(`aria-label` "N단계 Task 제목" 수준의 이름). 앞뒤 공백 제거 후 1~200자. 비면 칸 아래 오류, `aria-invalid`·`aria-describedby`.
     - 연결 Issue 칩 `#12 제목` + 빼기 버튼(`aria-label` "#12 연결 빼기"). 뺀 Issue는 아래 "연결 안 된 Issue"로 간다.
     - 지우기 버튼(`aria-label` "<제목> 지우기"). 하위가 있으면 "하위 n개도 함께 지워져요" 확인을 한 번 거친다.
       지운 Task에 붙어 있던 Issue는 "연결 안 된 Issue"로 간다.
   - 아래쪽 "어느 Task에도 연결 안 된 Issue n건": 번호·제목·GitHub 링크만. 다시 붙이는 기능은 없다(방식 B 범위 밖).
   - Task를 전부 지우면 저장 버튼 비활성 + "Task가 하나 이상 있어야 저장할 수 있어요".
5. **저장**: "Task n개 저장" 버튼. 연타 방지(진행 중 ref). 성공하면 "Task n개와 Issue 연결 m건을 저장했어요" 알림 후
   Task Tree 페이지(`/projects/[id]/tasks`)로 이동.
6. **다시 만들기**: 편집 중에만 보인다. "고친 내용이 사라지고 AI 호출 1회를 써요" 확인 후 2번 호출을 다시 한다.

### 오류 처리
| 코드 | 화면 |
|---|---|
| 초안 400 `VALIDATION_ERROR` | "README도 열린 Issue도 없어 초안을 만들 수 없어요" |
| `AI_RATE_LIMIT_EXCEEDED` | 기존 공통 문구 |
| 저장 409 `TASK_TREE_NOT_EMPTY` | "그 사이 Task가 생겼어요" + Task Tree 링크. 저장 버튼 비활성 |
| 저장 409 `REPOSITORY_MISMATCH` | "연결 저장소가 바뀌었어요. 초안을 다시 만들어 주세요" |
| 저장 409 `LINK_ALREADY_EXISTS`, 404 `GITHUB_ITEM_NOT_FOUND` | 서버 `message`를 보여 주고 편집 상태 유지 |
| 그 밖 | 공통 오류 문구, 편집 상태 유지 |

오류는 `role="alert"`. `TASK_TREE_NOT_EMPTY`·`REPOSITORY_MISMATCH`를 `api-error-messages.ts`에 더하고 `api.test.ts` 코드 목록에도 넣는다
(넘김 문서에서 C 몫으로 남겼던 코드지만 D가 처음 쓰게 되므로 D가 넣는다. `SYNC_IN_PROGRESS`는 그대로 C 몫).

### 목업
- `db.ts`: 저장소가 연결돼 있고 Task가 0개인 목업 프로젝트 하나(시연·캡처용). 초안은 그 저장소의 목업 Issue로 만든 고정 트리.
  apply는 트리를 Task로 만들고 Issue를 OPEN 매핑으로 등록. Task가 있으면 409 `TASK_TREE_NOT_EMPTY`, 저장소 이름이 다르면 409 `REPOSITORY_MISMATCH`.
- `handlers.ts`: 두 엔드포인트. 검증 규칙(제목 1~200자, 5단계, 80개, Issue 번호 중복)은 서버 표 그대로. `resetDb`가 새 상태를 비운다.

### 진입 카드
`FEATURE_REPOSITORY_TASK_DRAFT`를 `true`로. GitHub 연동 화면 테스트를 켠 상태 기준으로 고친다.
플래그 자체는 남겨 둔다(서버 계약이 "협의 전 초안"이라 끌 일이 생길 수 있음).

## 2. 모바일 Dashboard 배치

`sm`(640px) 미만에서만: 요약 → **Task 상태 분포** → **최근 GitHub 활동** → 팀원 카드 **2열** → 기능별 진행도.
`sm` 이상은 지금과 같다. 차트 두 개가 한 grid 안에 있어서 모바일에서만 순서를 떼어 놓을 구조 조정(예: `order-*` + `sm:contents`)이 필요하다.
방법은 builder 재량이되, 데스크톱 DOM 순서·화면은 바뀌지 않아야 한다. 화면 낭독기 읽기 순서는 모바일 화면 순서와 같게 한다
(CSS `order`만 쓰면 읽기 순서가 어긋나므로, 모바일 순서를 DOM 순서로 두고 데스크톱에서 grid 배치로 되돌리는 쪽을 우선).
팀원 카드 2열은 390px에서 카드 내용이 넘치지 않는지 확인한다.

## 3. C 화면 점검 사항 (`frontend/docs/qa/2026-11-member-d-ui-audit.md`)
- Task Tree AI 버튼 `to-emerald-400` → `to-ai-gradient-end` 토큰.
- Task Tree 펼치기/접기 버튼 20px → 24px 이상, Task 행 높이도 24px 이상.
- Dashboard 최근 활동 링크 높이 24px 이상(`min-h-6`).
- 목업 첫 진입 404(`/api/projects`, `/api/users/me`): `ensureWorkerStarted`로 막혀 있어야 하는데 남는다. 원인을 찾아 고친다.
  원인이 이 범위에서 고치기 어렵게 크면(예: Next 내부 요청) 점검표에 원인만 기록하고 넘긴다.
- `Button render={<Link/>}` 사례는 C 파일 전체를 훑지 않는다. 위 수정 중 만나는 것만 `buttonVariants` + `Link`로 바꾼다.

## 4. 미뤄 둔 작은 개선
1. 설정 Discord 테스트 전송 성공 알림에 보낸 시각(`sentAt`)을 넣는다.
2. Issue/PR 화면: Issue를 만든 뒤 다시 불러오기가 실패하면 이전 목록과 오류가 같이 보인다 → 목록은 두고 위에 "새로고침에 실패했어요, 다시 시도" 한 줄로 바꾼다.
3. Issue 만들기 대화 상자: 초안 불러오기 실패 시 원인(공통 오류 문구)을 보여 준다.
4. 목업 PATCH가 저장소 이름 검증보다 웹훅을 먼저 저장한다 → 검증을 다 통과한 뒤에 저장.
5. 실서버 모드에서 매핑 추천 404가 콘솔에 남는다 → 404는 조용히 숨기는 게 의도이므로, 이 404는 `console`에 찍지 않는다(가능한 범위: 화면 코드가 찍는 로그만. 브라우저가 찍는 네트워크 로그는 못 막음).
6. MEMBER에게 Discord 카드의 "새 주소를 저장하면 바뀌어요" 안내가 보인다 → OWNER·ADMIN에게만.

## 5. 문서
- 넘김 문서: 2·3번을 "D가 반영함"으로, 1번 확인 화면 주소를 "D가 만듦"으로 고친다.
- 로드맵: 10회차 D "모바일 Dashboard" ✅, 11회차 D "레포 진입 버튼" ✅, "디자인 개선 주도" ✅. 변경 기록 한 줄. **D 줄만**.

## 진행 방식 (D의 판단)
- 한 계획으로 묶어 기능별 커밋. develop 병합은 끝에 사용자 요청으로.
- 검증: `npm run build`·`npm test`·`npm run lint`, 확인 화면·모바일 Dashboard는 목업 서버에서 Playwright로 눈으로 확인.
- 확인 화면은 목업과 명세로만 확인한다. 실서버 확인은 기존 "실 API 재검증" ⬜ 항목에 확인 화면을 더한다.

## builder 재량으로 남긴 것
요약 문구의 세부 표현, 트리 들여쓰기 크기, 확인 단계의 형태(인라인 확인 vs 작은 대화 상자), 모바일 Dashboard 구조 조정 방법.
