# 팀원 D 남은 작업 설계 (10~11회차)

> **상태: 완료 (2026-11-14 구현, 로드맵 10·11회차 D ✅).** 실행 계획은 `../plans/2026-11-14-member-d-remaining-work.md`.

작성: 2026-11-14 · 대상: 팀원 D(Frontend · UI/UX 및 GitHub 연동 화면) · 브랜치 `member-d`

## 1. 의도

로드맵(`docs/project/roadmap.md`)에 남은 D 항목을 끝낸다. 범위는 사용자가 정했다.

- **1군 — 끝까지 한다:** 서버 API가 이미 develop에 있거나 서버가 필요 없는 항목.
- **2군 — 할 수 있는 데까지 한다:** 다른 팀원(A·C)이 먼저 정해야 하는 항목. D가 계약을 제안하고 목업(MSW)으로
  화면을 먼저 만든 뒤, 넘길 내용을 문서로 남긴다. 4~6회차에 목업으로 먼저 만들고 실 API로 바꾼 방식과 같다.
- **제외:** 12회차 발표 항목(발표 자료·시연 시나리오·발표 진행). 코드가 아니다.

성공 기준: 1군 화면이 목업 모드에서, 명세(`docs/api/`)에 맞춘 요청·응답으로 동작하고(§7-2), 기능마다 테스트·빌드·린트를 통과해
develop에 병합되어 있다. 2군은 목업으로 동작하는 화면과 담당자에게 넘길 문서가 develop에 있다.
로드맵 D 줄의 표시가 실제와 맞는다.

## 2. 진행 방식 (사용자가 고름)

| 고려한 방식 | 장단점 | 결정 |
|---|---|---|
| A. 기능 하나씩 완성 → 검증 → 커밋 → develop 병합 | 충돌이 작고 팀이 중간 결과를 바로 씀. 병합 확인이 여러 번 | **채택** |
| B. 전부 만든 뒤 한 번에 병합 | 확인 한 번. 충돌이 커지고 CONTRIBUTING "끝나면 바로 병합"과 어긋남 | 버림 |

| 2군 처리 | 장단점 | 결정 |
|---|---|---|
| 가. D가 계약 제안 + 목업 화면 + 넘김 문서 | 진도가 나감. 상대가 다른 형태로 정하면 서비스 계층·일부 화면 수정 | **채택** |
| 나. 문서만 남기고 대기 | 고칠 일이 없지만 진도가 없음 | 버림 |

## 3. 제약 (저장소 규칙)

- 작업은 `member-d`에서. 시작 전 develop을 합친다. 커밋 메시지는 CONTRIBUTING 4번 형식.
- **다른 팀원 파일:** `task-tree.tsx`·Task Tree 페이지·Dashboard 페이지·차트는 C 담당이라 고치지 않는다.
  필요한 연결은 C에게 넘길 문서로 남긴다. `backend/`는 고치지 않는다. `docs/api/`는 A·B 담당이라
  D는 고치지 않고, 제안 계약은 `docs/handoff/`에 둔다.
- **공유 파일:** `src/lib/api-error-messages.ts`, `src/lib/domains/project.ts`, `src/lib/services/*`,
  `src/mocks/*`는 C도 쓴다. D는 자기 기능에 필요한 부분만 더하고, 기존 줄은 바꾸지 않는다.
- 색은 토큰만(라이트·다크 둘 다 확인), 제목은 타이포 토큰, 상태를 색만으로 구분하지 않는다
  (`frontend/AGENTS.md` 디자인 시스템).
- API를 더하면 `services/` + `mocks/handlers.ts`·`db.ts` + `mocks/handlers.test.ts`를 함께 맞춘다.
- 검증: `npm run build`, `npm test`, `npm run lint`. 화면은 목업 모드에서 Playwright로 1440px·390px,
  라이트·다크를 본다.

## 4. 작업 목록과 설계

순서는 서버 준비 여부와 효과 순이다. 각 번호가 커밋·병합 한 단위다.

### 1군

#### F1. 설정 화면: 마감일 · Discord 일일 요약 (11회차 D)

현재 설정 화면은 이름·설명·삭제만 있다. 서버 계약은 `docs/api/api-projects.md`(수정, Discord 일일 요약).

```
프로젝트 정보   [이름] [설명]               [저장]
일정            마감일 [YYYY-MM-DD 날짜 입력] D-37   [저장] [마감일 지우기]
Discord 요약    상태: ● 연결됨 / ○ 설정 안 됨 (아이콘+글자)
                웹훅 주소 [https://discord.com/api/webhooks/…]  [저장]
                [테스트 전송]  [연결 해제]
                설명: 매일 오전 9시(서울) 진행률·마감·살펴볼 Task를 보냅니다
위험 구역       [프로젝트 삭제]
```

- 타입: `Project`에 `dueDate: string | null`, `discordWebhookConfigured: boolean`, `lastSyncedAt: string | null`
  추가(서버 공통 응답 필드). 목업 데이터에도 채운다.
- 서비스: `projectApi.update`의 patch 타입에 `dueDate`, `discordWebhookUrl` 추가.
  `projectApi.sendDiscordSummary(projectId)` 추가(`POST /projects/:projectId/discord-summaries`).
- 마감일: `<input type="date">`. 빈 값 저장 = 해제(`null`). 오늘 기준 남은 날(D-n, 지났으면 "n일 지남") 표시.
- 웹훅: 서버는 URL을 돌려주지 않는다(비밀 값). 입력칸은 항상 비어 있고, 상태는 `discordWebhookConfigured`로 표시.
  저장 전 프론트에서 서버와 같은 형식(`https://(canary.|ptb.)?discord(app)?.com/api/webhooks/<숫자>/<토큰>`)을
  미리 검사해 문구로 알린다. 최종 판단은 서버.
- 테스트 전송: 연결됐을 때만 활성. 성공 토스트에 보낸 시각, 실패는 에러 문구.
- 권한: 수정·테스트 전송은 OWNER·ADMIN(`permissions.canEditProject`). 멤버에게는 읽기 전용 안내.
- 에러 문구: `DISCORD_WEBHOOK_NOT_CONFIGURED`, `DISCORD_WEBHOOK_FAILED`를 `api-error-messages.ts`에 추가.
- 목업: PATCH가 `dueDate`·`discordWebhookUrl`을 받고(형식 검사, URL은 저장만 하고 응답에는 `configured`만),
  discord-summaries 핸들러 추가.
- 함께 고침: 설정 조회 실패 시 끝없는 스켈레톤 → 안내 + "다시 시도"(EmptyState, 프로젝트 목록과 같은 방식).

#### F2. AI로 Issue 만들기: 미리보기 · 수정 · 생성 (11회차 D)

서버 계약은 `docs/api/api-github.md` "Task에서 GitHub Issue 만들기". AI 본문 생성(B)은 아직 없어 서버 기본 초안을 쓴다.

- 공용 대화 상자 `CreateIssueDialog({ projectId, task, open, onOpenChange, onCreated })`.
  열리면 `GET /tasks/:taskId/github-issues/draft`로 초안을 받아 제목·본문 입력칸에 채움 → 사용자가 고침 →
  "GitHub에 Issue 만들기" → `POST /tasks/:taskId/github-issues` → 성공 시 Issue 번호와 GitHub 링크를 보여 주고
  `onCreated(link)` 호출.
- 본문 미리보기: 입력/미리보기 탭. 마크다운 렌더러 의존성은 추가하지 않고, 미리보기는 줄바꿈을 살린 일반 글자로
  보여 준다(새 의존성은 팀 공지가 필요해서). 본문 끝 `Task: <id>` 줄을 지우면 "PR 자동 연결에 쓰이는 줄이에요"
  경고를 보여 준다(막지는 않음).
- 길이 제한: 제목 1~256자, 본문 60,000자. 입력 중에 표시.
- 저장소 미연결이면 대화 상자 대신 GitHub 연동으로 가는 안내.
- **진입점(D 화면 안):** Issue/PR 화면 상단에 "Task로 Issue 만들기" 버튼 → Task 선택(기존 매핑 선택 UI와 같은
  `Select`) → 대화 상자. 만든 뒤 목록을 다시 불러와 새 Issue가 "연결됨"으로 보인다.
- **고를 수 있는 Task (D의 결정):** 서버는 같은 Task로 Issue를 또 만드는 것을 막지 않고, 만든 Issue는 실제 저장소에
  남는다. 그래서 모든 Task를 보여 주되 이미 Issue/PR이 연결된 Task에는 "연결 n건"을 붙이고, 그런 Task로 만들
  때는 생성 직전에 "이미 연결된 Issue가 있어요. 그래도 만들까요?"를 한 번 더 묻는다. 생성 버튼은 요청 중
  비활성으로 두어 연타로 중복 생성되지 않게 한다. 같은 규칙을 C 넘김 문서에 적는다.
- **Task Tree 진입 버튼은 C 몫(11회차 C).** 대화 상자를 그대로 쓰면 되도록 넘김 문서에 사용법을 적는다.
- 서비스·목업: `githubApi.getIssueDraft`, `githubApi.createIssueFromTask`. 목업은 초안 생성, Issue 번호 발급,
  매핑 저장까지 흉내 낸다.

#### F3. 품질 마무리: 접근성 · 반응형 · 마이크로인터랙션 · 빈/에러 상태 (10회차 🟡, 11회차 D)

점검 → 수정 방식. 대상은 D 화면과 공용 틀: 로그인, 프로젝트 목록·생성, GitHub 연동, Issue/PR, 설정,
GNB·사이드바·계정 메뉴·프로젝트 전환, 공용 `EmptyState`·`ui/`.

- 점검 기준(체크리스트로 문서에 남김):
  - 접근성: 아이콘 버튼 이름, 키보드만으로 모든 조작, 포커스 표시(`focus-visible`), 폼 라벨·오류 연결
    (`aria-describedby`), 상태를 색만으로 구분하지 않음, 라이트·다크 대비 4.5:1.
  - 반응형: 390·800·1440px에서 가로 스크롤 없음, 터치 영역 최소 40px 안팎, 긴 이름 말줄임.
  - 마이크로인터랙션: 버튼 hover·active·disabled, 로딩 중 스켈레톤 또는 스피너, 전환 시간 통일(토큰 또는 공통 클래스).
  - 빈/에러 상태: 조회 실패 시 끝없는 로딩이 없는지, 각 실패에 "다시 시도"가 있는지.
- C 화면(Dashboard·Task Tree)은 점검만 하고 발견 사항을 넘김 문서로 전달한다(예: Task Tree AI 버튼의
  `to-emerald-400` 하드코딩).
- 결과물: 수정 커밋(성격별로 나눔) + `frontend/docs/qa/2026-11-member-d-ui-audit.md` 점검표.

#### F4. PWA 설치 지원 (11회차, 여유 시)

- Next.js App Router의 `app/manifest.ts`(설치된 Next 버전 문서 `node_modules/next/dist/docs/` 확인 후).
  이름·짧은 이름·테마 색(라이트 배경)·`display: standalone`·시작 주소 `/projects`.
- 아이콘: 192·512px PNG. 지금 로고는 검은 배경이라 그대로 쓰면 앱 아이콘으로는 문제없다(배경 있는 정사각 아이콘).
  `public/`에 생성.
- 서비스 워커·오프라인·푸시는 하지 않는다(로드맵: 푸시 제외). 목업용 MSW 워커와 겹치지 않게 한다.

### 2군

#### F5. 매핑 자동 추천 UI (10회차 D) — 계약 제안 + 목업

배경: 지금 서버는 PR 본문·브랜치의 Task id를 보고 **바로 매핑**하고, 닫히기만 한 PR로도 Task를 완료한다.
2026-11-13 자동 보안 검토가 "외부인이 Task id를 적은 PR을 열고 닫으면 Task가 완료된다"고 지적했다
(`backend/src/syncs/syncs.service.ts`). 추천 → 팀원 확인 흐름이 이 문제의 해결책 중 하나이자 PRD
"매핑 자동 추천"의 화면이다.

제안 계약(`docs/handoff/2026-11-link-suggestions-proposal.md`에 작성, A가 확정):

- `GET /projects/:projectId/link-suggestions` → `[{ id, itemType: "pr", githubItemNumber, title, htmlUrl,
  author, authorAssociation, headRepoIsFork, branch, githubState, taskId, taskTitle, reason: "BODY"|"BRANCH" }]`
- `POST /projects/:projectId/link-suggestions/:id/accept` → 매핑 응답과 같은 `TaskGithubLink`
- `POST /projects/:projectId/link-suggestions/:id/dismiss` → `204`
- 서버 쪽 권고: 자동 매핑은 추천으로만 저장, 포크·외부 작성자 표시, 자동 연결 PR은 병합됐을 때만 완료 판정.

화면: Issue/PR 화면 맨 위에 "추천 연결 n건" 카드. 항목마다 PR 번호·제목·작성자·근거(본문/브랜치)·대상 Task,
외부 작성자나 포크면 경고 뱃지(아이콘+글자). [연결] [무시]. 연결하면 목록에서 빠지고 아래 목록이 "연결됨"으로 바뀜.
추천이 없으면 카드를 숨긴다. 서비스 함수는 이 제안 계약대로 만들고 목업으로만 동작한다(실제 API 모드에서
404면 카드를 숨김).

#### F6. "이 레포로 Task Tree 만들기" 진입 버튼 (11회차 D)

- GitHub 연동 화면(D)에서 저장소를 연결했고 프로젝트 Task가 0개일 때(`taskCount === 0`, apply API의
  `TASK_TREE_NOT_EMPTY` 조건과 같음) 안내 카드 + 버튼을 보여 준다. Task가 있으면 숨김.
- 버튼이 갈 주소는 C의 확인 화면(10회차 C). 제안 주소 `/projects/[id]/tasks/from-repository`를 넘김 문서로 C와
  정한다. **그 화면이 생기기 전에는 버튼을 숨긴다**(빈 페이지로 보내지 않음). 숨김은 상수 하나로 켜고 끈다.
- 확인 화면 자체는 C 몫이라 만들지 않는다(§7 열린 질문 1).

#### F7. 모바일 Dashboard 요약 우선 배치 (10회차 D, C와 협의)

- Dashboard는 C 파일이라 고치지 않는다. 390px에서 요약(진행률·동기화) → 정체 Task → 차트 순으로 보이게 하는
  제안을 목업 캡처(현재/제안) 2장과 함께 넘김 문서에 적는다. 제안 캡처는 브라우저에서 순서만 바꿔 찍는다.

### 마무리

#### F8. 넘김 문서와 로드맵

- `docs/handoff/2026-11-member-d-to-c.md`: Issue 대화 상자 사용법(Task Tree 진입 버튼), 레포 분해 진입 주소,
  모바일 Dashboard 제안, 점검에서 찾은 C 화면 사항.
- `docs/handoff/2026-11-link-suggestions-proposal.md`: F5 계약 제안과 보안 지적(A).
- 로드맵 D 줄 표시 갱신, 변경 이력 추가(D 줄만).

## 5. 목표가 아닌 것

- 백엔드 수정(자동 매핑 보안 문제 포함), `docs/api/` 수정.
- C 화면 파일 수정, 레포 분해 확인 화면 구현, 업무량 차트·정체 Task·진행률 근거.
- 마크다운 렌더러 등 새 의존성 추가.
- 12회차 발표 자료.

## 6. 실패로 보는 것 (기술적으로 동작해도)

- C의 파일을 고쳐 C의 작업과 충돌하는 것.
- 2군 화면이 실제 API 모드에서 깨지거나 빈 페이지로 보내는 것(목업 전용 기능은 실제 모드에서 숨겨져야 함).
- 웹훅 URL 같은 비밀 값을 화면·로그·응답 목업에 다시 노출하는 것.
- 한쪽 테마에서만 맞는 색.

## 7. 사용자가 정한 것 (2026-11-14)

1. **레포 분해 확인 화면은 만들지 않는다.** D는 진입 버튼(F6)까지만 한다. 확인 화면은 C의 10회차 몫으로 둔다.
2. **"실제 API 계약 기준으로 동작"은 명세에 맞춘 목업과 테스트로 확인한다.** 실제 백엔드에 붙인 확인은 GitHub
   OAuth App 키·테스트용 저장소·Discord 채널이 준비되면 별도로 한다. 로드맵 D 줄에 "🆕 실 API 전환 · 재검증:
   설정(마감일·Discord) · Issue 만들기"를 ⬜로 남긴다.

## 8. 빌더에게 맡기는 것

컴포넌트 이름·파일 분할, 테스트 사례 구성, 점검에서 찾은 사항의 수정 방법, 커밋을 나누는 세부 단위.
