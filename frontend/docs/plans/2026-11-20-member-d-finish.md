# 팀원 D 프론트 마무리 Implementation Plan

> **상태: 완료 (2026-11-20).** 실행하면서 아래 체크박스는 갱신하지 않았다. 결과는 로드맵 11회차 D 줄.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 레포 분해 화면에 "함께 읽을 문서 고르기"를 붙이고, 매핑 추천 작성자 null과 미룬 작은 문제를 고쳐 D 프론트 몫을 닫는다.

**Architecture:** 문서 목록·선택은 새 부품 `document-picker.tsx`와 순수 함수 `lib/repository-documents.ts`로 나누고, 페이지는 선택 상태만 들고 초안 요청에 넘긴다. 목 API는 B 명세를 축소해 흉내 낸다.

**Tech Stack:** Next.js App Router, TypeScript, Tailwind 토큰, base-ui shadcn, MSW, Vitest + Testing Library

**Spec:** `frontend/docs/specs/2026-11-20-member-d-finish-design.md`

## Global Constraints

- 문서는 최대 3개(`MAX_DRAFT_DOCUMENTS = 3`). 고르지 않으면 요청 본문 없이 보낸다(기존과 같음).
- 목록 API는 처음 펼칠 때 한 번만 부른다. 페이지 진입 시 부르지 않는다.
- 색은 토큰만, 제목은 `text-heading-*`, 누를 곳 24px 이상, 상태를 색만으로 구분하지 않는다.
- 화면 → `services/` → `api.ts`. API를 더하면 `services/`·`mocks/db.ts`·`handlers.ts`·`handlers.test.ts`를 함께 맞춘다.
- 커밋: Conventional Commits + 한국어, 공동 작성자 줄 없음, `git add -A`/`.` 금지.

## Review Focus

1. 문서를 고른 채 "다시 만들기" → 같은 `documentPaths`가 가야 한다 (Task 4 테스트).
2. 목록 불러오기 실패 후 다시 시도 → 한 번 더 부르고 목록이 나온다 (Task 3 테스트).
3. 찾기로 숨겨진 문서를 이미 골랐을 때 → 개수에 계속 들고 3개 제한도 유지 (Task 3 테스트).
4. `skippedDocuments` 이유가 모르는 값 → "읽지 못했어요" (Task 2 테스트).
5. 409로 막힌 뒤 → 다시 만들기·저장 모두 막힘 (Task 5 테스트).

---

### Task 0: Issue 대화 상자 AI 초안 점검 커밋

이미 고치고 테스트 17개 통과(덮어쓴 글 되돌리기, AI 도는 동안 입력·만들기 막기, 다시 쓰기 실패 문구, 연타 테스트).

- [ ] `npx vitest run src/components/create-issue-dialog.test.tsx` → 17 passed
- [ ] 커밋: `fix: Issue 대화 상자 AI 초안이 고친 글을 말없이 덮어쓰던 문제를 되돌리기로 막고, AI가 쓰는 동안 입력·만들기를 잠금`

### Task 1: 문서 목록 API와 documentPaths (서비스·목업)

**Files:** Modify `src/lib/domains/github.ts`, `src/lib/services/github.ts`, `src/mocks/db.ts`, `src/mocks/handlers.ts`, `src/mocks/handlers.test.ts`

**Interfaces — Produces:**
- `type RepositoryDocument = { path: string; size: number }`
- `type RepositoryDocumentList = { files: RepositoryDocument[]; truncated: boolean; omittedFileCount: number }`
- `type DraftDocument = { path: string; htmlUrl: string | null; truncated: boolean }`
- `type SkippedDraftDocument = { path: string; reason: string }`
- `RepositoryTaskDraft`에 `documents?: DraftDocument[]; skippedDocuments?: SkippedDraftDocument[]`
- `githubApi.listRepositoryDocuments(projectId): Promise<RepositoryDocumentList>` → `GET /api/projects/:id/repository-task-drafts/documents`
- `githubApi.createRepositoryTaskDraft(projectId, documentPaths: string[] = [])` — 비어 있으면 본문 없이, 아니면 `{ documentPaths }`

- [ ] **테스트 먼저** (`handlers.test.ts`, 기존 "repository-task-drafts" describe 안):
  - `문서 목록: 프로젝트 4는 docs-site 문서 4개를 얕은 경로순으로 준다` → `files.map(f=>f.path)` = `["CONTRIBUTING.md","docs/plan.md","notes/meeting.txt","docs/guide/setup.md"]`, `truncated false`, `omittedFileCount 0`
  - `문서를 고르면 읽은 문서와 건너뛴 문서를 함께 준다` → body `{documentPaths:["docs/plan.md","docs/missing.md"]}` → `documents[0].path "docs/plan.md"`, `skippedDocuments` = `[{path:"docs/missing.md",reason:"NOT_FOUND"}]`
  - `문서를 고르지 않으면 documents 필드가 없다` → 본문 없음 → `not.toHaveProperty("documents")`
  - `문서 4개는 400` → message `분석에 추가할 문서는 최대 3개까지 고를 수 있습니다.`
- [ ] 실행 → 4건 FAIL 확인
- [ ] 구현. 목업 문서: `CONTRIBUTING.md`(2048), `docs/plan.md`(1530), `notes/meeting.txt`(400), `docs/guide/setup.md`(900). 정렬은 깊이 → 경로. 다른 프로젝트는 `files: []`. 배열 아님 → 400 `documentPaths는 문서 경로 문자열 배열이어야 합니다.`, 중복 제거 후 4개 이상 → 400. `htmlUrl`은 `https://github.com/${repo}/blob/main/${path}`.
- [ ] `npx vitest run src/mocks/handlers.test.ts` → PASS
- [ ] 커밋: `feat: 레포 분해 목업·서비스에 저장소 문서 목록 API와 documentPaths 선택 문서를 B 11회차 명세대로 추가`

### Task 2: 문서 순수 함수

**Files:** Create `src/lib/repository-documents.ts`, `src/lib/repository-documents.test.ts`

**Produces:**
- `MAX_DRAFT_DOCUMENTS = 3`
- `filterDocuments(files: RepositoryDocument[], query: string): RepositoryDocument[]` — trim, 대소문자 무시 부분 일치, 빈 질의면 그대로
- `formatDocumentSize(bytes: number): string` — 1024 미만 `"400B"`, 이상 `"1.5KB"`(소수 한 자리, `.0` 생략: 2048 → `"2KB"`)
- `skipReasonLabel(reason: string): string` — 설계 표 문구, 모르는 값 `"읽지 못했어요"`
- `toggleDocument(selected: string[], path: string): string[]` — 있으면 빼고, 없고 3개 미만이면 끝에 더하고, 3개면 그대로

- [ ] 테스트: 위 각 함수 값 그대로 + `toggleDocument(["a","b","c"],"d")` → `["a","b","c"]`, `skipReasonLabel("COUNT_LIMIT")` → `"읽지 못했어요"`
- [ ] FAIL 확인 → 구현 → PASS
- [ ] (Task 3과 함께 커밋)

### Task 3: DocumentPicker 부품

**Files:** Create `src/app/projects/[id]/tasks/from-repository/document-picker.tsx`, `document-picker.test.tsx`

**Produces:** `DocumentPicker({ projectId, selected, onChange, disabled }: { projectId: string; selected: string[]; onChange: (paths: string[]) => void; disabled: boolean })`

동작: 접힌 버튼 "함께 읽을 문서 고르기 (선택, 최대 3개)"(`aria-expanded`, `aria-controls`). 처음 펼칠 때만 `githubApi.listRepositoryDocuments`. 펼친 칸: 찾기 `Input`(라벨 "문서 이름 찾기"), 체크박스 목록(라벨 = 경로, 옆에 크기), `"{n}/3 골랐어요"`(`aria-live="polite"`), 3개면 안 고른 칸 `disabled`. 상태: 로딩 스켈레톤, 실패 `role="alert"` + "다시 시도", 빈 목록 "고를 수 있는 .md·.txt 문서가 없어요", `truncated || omittedFileCount>0` → "목록에 없는 문서가 있을 수 있어요". 접혀 있어도 고른 게 있으면 버튼 옆에 `"{n}개 고름"`.

- [ ] 테스트(`vi.spyOn(githubApi,"listRepositoryDocuments")`):
  - `펼치기 전에는 목록을 부르지 않고, 펼치면 한 번 부른다` (접었다 다시 펴도 1회)
  - `3개를 고르면 나머지는 막힌다` → onChange 상태를 감싼 테스트용 래퍼로 확인
  - `찾기로 숨긴 문서도 고른 수에 들어간다` → 고른 뒤 찾기로 숨겨도 `"1/3 골랐어요"`
  - `불러오기 실패 후 다시 시도하면 목록이 나온다` → 첫 호출 reject, 두 번째 resolve, 호출 2회
  - `목록이 잘렸으면 안내한다`
- [ ] FAIL 확인 → 구현 → PASS
- [ ] 커밋: `feat: 레포 분해 시작 카드용 문서 고르기 부품(펼칠 때만 목록 조회, 찾기, 최대 3개)과 문서 순수 함수 추가`

### Task 4: 페이지 연결과 읽은 문서 요약

**Files:** Modify `page.tsx`, `page.test.tsx`; 요약 부품 `DraftDocumentsSummary({ documents, skipped })`는 `document-picker.tsx`에 둔다.

- 페이지 상태 `documentPaths: string[]`. 시작 카드에서 설명 문단과 "초안 만들기" 사이에 `DocumentPicker`. `generate()`가 `createRepositoryTaskDraft(id, documentPaths)`. 다시 만들기도 같은 값.
- 초안 뒤 `sourceSummary` 아래에 `DraftDocumentsSummary`: `documents`가 있으면 "함께 읽은 문서" 목록(htmlUrl 있으면 새 탭 링크, `truncated`면 " · 앞부분만 읽음"), `skippedDocuments`가 있으면 "읽지 못한 문서" 목록 `경로 — skipReasonLabel`. 둘 다 없으면 아무것도 그리지 않는다.

- [ ] 테스트:
  - `고른 문서와 함께 초안을 만들고, 다시 만들기도 같은 문서를 쓴다` → spy 호출 인자 `("4", ["docs/plan.md"])` 두 번
  - `문서를 고르지 않으면 빈 배열로 부른다` → `("4", [])`
  - `읽은 문서와 못 읽은 이유를 보여 준다` → "docs/plan.md", "docs/missing.md — 파일을 찾지 못했어요"
- [ ] FAIL → 구현 → PASS
- [ ] 커밋: `feat: 레포 분해 확인 화면에서 함께 읽을 문서를 골라 초안을 만들고, 읽은 문서·못 읽은 이유를 보여 줌`

### Task 5: 레포 분해 화면 미룬 작은 문제

**Files:** Modify `page.tsx`, `page.test.tsx`, `src/lib/domains/github.ts`

- [ ] 테스트:
  - `확인 대화 상자가 닫히는 동안 문구가 바뀌지 않는다` → 하위 있는 Task 지우기 대화 상자에서 "지우기" 누른 직후 `screen.queryByText("초안을 다시 만들까요?")`가 없다
  - `제목 오류로 저장이 막히면 버튼 옆에 이유를 보여 준다` → 제목 비우면 "제목을 고쳐야 저장할 수 있어요 (1곳)"
  - `409로 막히면 다시 만들기도 막힌다` → apply가 TASK_TREE_NOT_EMPTY → "다시 만들기" disabled
  - `초안 만들기를 연달아 눌러도 한 번만 부른다` → `fireEvent.click` 두 번, 호출 1회
  - `README 링크가 없으면(htmlUrl null) 링크 없이 보여 준다` — readme 링크를 그리지 않으면 타입 변경만(테스트 생략, 빌드로 확인)
- [ ] FAIL 확인(연타 테스트는 이미 통과할 수 있음 — 그러면 회귀 고정용으로 둔다)
- [ ] 구현: ConfirmDialog에 넘길 내용을 `confirm`이 null이 아닐 때만 갱신하는 `lastConfirm` ref; `invalidTitleCount`로 이유 문구(`aria-describedby`로 저장 버튼에 연결); 다시 만들기 `disabled={busy || !!saveError?.blocked}`; `generateInFlight` ref; `readme.htmlUrl: string | null`
- [ ] PASS → 커밋: `fix: 레포 분해 확인 화면의 미룬 문제 다섯 가지(닫힐 때 문구, 저장 막힘 이유, 409 뒤 다시 만들기, 연타, README 링크 타입)`

### Task 6: 매핑 추천 작성자 null

**Files:** Modify `src/lib/domains/github.ts`, `src/lib/services/github.ts`(주석), `src/components/link-suggestions-card.tsx`, 테스트

- [ ] 테스트: `작성자가 없으면 "알 수 없는 작성자"로 보여 준다` (author null, authorAssociation null → 외부 기여자 경고도 보임)
- [ ] FAIL → `author: string | null`, `authorAssociation: string | null`, 표시 `s.author ?? "알 수 없는 작성자"` → PASS
- [ ] 커밋: `fix: 매핑 추천 카드가 탈퇴한 작성자(null)를 "null"로 찍던 문제를 A 서버 계약에 맞춰 고침`

### Task 7: 문서·마무리

- [ ] `docs/api/`는 A·B 담당이라 고치지 않는다. 대신 `../docs/handoff/2026-11-member-d-to-c.md` 맨 위 갱신 메모에 "문서 고르기 화면은 D가 만듦, B 초안 계약 그대로 사용"을 적는다
- [ ] `../docs/project/roadmap.md` D 줄과 변경 이력(2026-11-20)
- [ ] `npm test`, `npm run lint`, `npm run build` 모두 통과
- [ ] 커밋: `docs: D 프론트 마무리(문서 고르기·추천 null·미룬 문제) 결과를 로드맵 D 줄과 프론트 API 요구사항에 반영`
