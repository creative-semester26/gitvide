<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# GitVide

GitHub를 쓰는 소규모 개발팀을 위한 AI Task 분해 + 진행도 자동화 Dashboard.
세종창의학기제 팀 프로젝트로, 팀원 A(Backend·인증/프로젝트 관리), B(Backend·GitHub 연동/AI/진행률),
C(Frontend·Dashboard 및 핵심 화면), D(Frontend·UI/UX 및 GitHub 연동 화면) 4인이 역할을 나눠 개발한다.
프로젝트 전체 배경·목표·역할 분담은 `docs/prd.md`, 주차별 계획은 `docs/roadmap.md` 참고.

## 기술 스택

- Next.js (App Router) + TypeScript + Tailwind CSS
- shadcn/ui (`@base-ui/react` 기반 — 일반 shadcn과 API가 다름. 특히 `Button`은 `asChild` 대신
  `render={<Link .../>}` + `nativeButton={false}` 패턴을 쓴다)
- MSW — 목 API 서버 (`src/mocks/handlers.ts`·`db.ts`). `NEXT_PUBLIC_API_BASE_URL`이 없으면 목 API, 있으면 실제 백엔드를 쓴다
- Chart.js + react-chartjs-2 — Dashboard 차트
- sonner(Toast), 자체 Dialog(Modal) — `src/components/ui/`

## 디자인 시스템

- 다크 전용 테마 (라이트 모드 없음). 컬러 토큰은 `src/app/globals.css`의 `:root`/`.dark`에 정의하고
  컴포넌트에서는 항상 토큰(`bg-primary`, `text-muted-foreground`, `border-border` 등)을 통해 참조한다.
  `yellow-500` 같은 Tailwind 기본 색상 하드코딩 금지 — 필요하면 토큰을 새로 추가한다.
- Chart.js는 canvas에 직접 그리므로 CSS 변수를 못 읽는다. `src/components/charts/chart-tokens.ts`의
  `useChartTokens()`로 런타임에 토큰 값을 읽어 전달한다(SSR 안전, `useSyncExternalStore` 사용).
- 상태를 색상만으로 구분하지 않는다(WCAG 2.2 Use of Color). Task 상태 뱃지처럼 아이콘/텍스트를 병행한다.
- 타이포그래피도 컬러와 같은 방식으로 토큰화한다. 제목류(`h1`/`h2`)는 `text-heading-page`
  `text-heading-section` `text-heading-card`만 쓰고 `text-2xl` 같은 기본 크기를 직접 쓰지 않는다.
  스케일 전체와 본문/캡션(`text-body`/`text-caption`) 적용 범위는 `docs/typography.md` 참고.

## 폴더 구조

- `src/app/` — 라우트 (App Router). `/login`, `/auth/callback`, `/projects`, `/projects/new`,
  `/projects/[id]/{dashboard,tasks,github,github/issues,settings}`
- `src/components/ui/` — shadcn 원본 컴포넌트 (버튼, 카드, 다이얼로그 등)
- `src/components/` — 프로젝트 공용 컴포넌트 (사이드바, 상태 뱃지, Task Tree 등)
- `src/components/charts/` — Chart.js 래퍼
- `src/lib/domains/` — 도메인 타입과 목 데이터. `src/lib/services/` — API 호출 서비스 계층(화면은 이 계층만 부른다)
- `src/lib/api.ts` — 공통 API 계층(토큰·재발급·에러). `src/lib/task-tree.ts` — Task 트리 변환/집계 순수 함수
- `src/mocks/` — MSW 핸들러와 인메모리 목 DB
- `docs/` — PRD, 로드맵, 와이어프레임, 발표 템플릿

## docs/ 최신화 규칙

- **`docs/prd.md`, `docs/roadmap.md`는 살아있는 문서다.** 스코프·역할 분담·우선순위·주차별 계획이
  바뀌면 코드 작업과 별개로 반드시 함께 갱신한다. 특히 다음 상황에서는 갱신 여부를 사용자에게 확인한다.
  - MVP/Plus 범위가 바뀌거나 담당 역할이 재조정될 때 → `docs/prd.md`
  - 특정 주차의 계획·완료 여부가 실제와 달라졌을 때 → `docs/roadmap.md`
- 오래된 정보를 그대로 두고 새 기능을 코드에만 반영하지 않는다. 문서와 코드가 어긋나면 신뢰할 수 없는
  문서가 된다.

## 작업 규약

- AI 에이전트는 git 커밋 및 푸시를 임의로 진행하지 않는다. 커밋/푸시는 반드시 사용자의 명시적 요청이 있을 때만 수행한다.
- 새 shadcn 컴포넌트를 추가할 때는 `npx shadcn@latest add <name>`을 쓰고, 설치된 API가 일반 shadcn
  문서와 다를 수 있으니 실제 생성된 파일을 확인한 뒤 사용한다(위 `Button` 사례 참고).
- 변경 후에는 `npm run build`(타입체크 포함)로 검증한다.
