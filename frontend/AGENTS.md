<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# GitVide

GitHub를 쓰는 소규모 개발팀을 위한 AI Task 분해 + 진행도 자동화 Dashboard.
세종창의학기제 팀 프로젝트로, 팀원 A(Backend·인증/프로젝트 관리), B(Backend·GitHub 연동/AI/진행률),
C(Frontend·Dashboard 및 핵심 화면), D(Frontend·UI/UX 및 GitHub 연동 화면) 4인이 역할을 나눠 개발한다.
프로젝트 전체 배경·목표·역할 분담은 루트 `../docs/project/prd.md`, 회차별 계획은 `../docs/project/roadmap.md` 참고.

이 디렉터리는 모노레포(`gitvide/`)의 `frontend/`다. 형제 디렉터리로 `backend/`(NestJS)와 `shared/`가 있다.
브랜치·커밋·병합·문서 최신화 같은 공통 규칙은 루트 `../AGENTS.md`와 `../CONTRIBUTING.md`를 따른다.
이 파일에는 프론트엔드에만 해당하는 내용만 둔다.

## 명령어

- `npm run dev` — 개발 서버(기본 목 API 모드). 실제 백엔드에 붙이려면 `.env.example` 참고:
  백엔드를 `PORT=4000`으로 띄우고 `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000` 설정
- `npm run build` — 빌드 + 타입체크 (변경 후 검증 기준)
- `npm run lint` — ESLint
- `npm test` — Vitest 전체 1회 실행 (jsdom, `src/**/*.test.{ts,tsx}`, 테스트는 대상 파일 옆에 둔다)
- 단일 파일: `npx vitest run src/lib/task-tree.test.ts` / 이름으로: `npx vitest run -t "테스트 이름"` / 워치: `npx vitest`

## 요청·인증 흐름 (여러 파일에 걸친 구조)

- 화면 → `src/lib/services/*` → `src/lib/api.ts`의 `apiGet/apiPost/...` 순서로만 호출한다. 경로는 항상
  목 API 기준(`/api/projects/...`)으로 쓰고, 실제 백엔드 모드에서는 `resolveApiUrl`이 `/api` 접두사를 떼고
  base URL을 붙인다. 화면·서비스 코드는 모드를 몰라도 된다.
- 배포(Render)는 같은 출처 프록시를 쓴다: `NEXT_PUBLIC_API_BASE_URL=/api`, `BACKEND_ORIGIN=<백엔드 출처>`로 빌드하면
  브라우저는 프론트의 `/api/*`로만 요청하고 Next 서버(`src/lib/api-proxy.ts`)가 백엔드로 전달한다. 프론트와 백엔드가
  다른 사이트면 Refresh 쿠키가 실리지 않기 때문이다. 설정은 `.env.example`.
- 응답은 공통 형식 `{ success, data, message }` / 실패 시 `{ success: false, errorCode, message }`.
  실패는 `ApiError`(`code`, `status`)로 던지고 화면은 `err.is("TOKEN_EXPIRED")`처럼 분기한다.
  사용자용 문구는 `src/lib/api-error-messages.ts`.
- Access 토큰은 메모리에만 둔다. `TOKEN_EXPIRED`/`TOKEN_MISSING`이면 Refresh 쿠키로 한 번 재발급 후
  재시도하며, 동시 재발급은 하나의 Promise를 공유한다(서버가 Refresh 토큰을 회전시키므로 필수).
- 목 API 모드: `src/instrumentation-client.ts`가 MSW 워커를 시작하고, `apiFetch`는 매 요청 전
  `ensureWorkerStarted()`를 await 한다. 목 DB(`src/mocks/db.ts`)는 새로고침하면 초기화되며,
  로그인 여부는 `src/lib/session.ts`(sessionStorage)로 판단한다. 실제 모드는 토큰 기준(`authApi.ensureSignedIn`).
- `AuthGuard`는 하이드레이션 불일치를 피하려고 첫 렌더를 항상 "확인 중"으로 그린다. 브라우저 저장소를
  첫 렌더에서 바로 읽지 않는다.
- 역할별 버튼 노출은 `src/lib/permissions.ts`(백엔드 권한 표를 그대로 옮김). 화면은 숨기기만 하고 최종 판단은 서버(403)가 한다.
- API를 추가·변경할 때는 `services/` + `mocks/handlers.ts`·`db.ts` + `mocks/handlers.test.ts`를 함께 맞추고,
  프론트가 기대하는 계약은 루트 `../docs/api/api-requirements-frontend.md`에 반영한다.

## 기술 스택

- Next.js (App Router) + TypeScript + Tailwind CSS
- shadcn/ui (`@base-ui/react` 기반 — 일반 shadcn과 API가 다름. 특히 `Button`은 `asChild` 대신
  `render={<Link .../>}` + `nativeButton={false}` 패턴을 쓴다)
- MSW — 목 API 서버 (`src/mocks/handlers.ts`·`db.ts`). `NEXT_PUBLIC_API_BASE_URL`이 없으면 목 API, 있으면 실제 백엔드를 쓴다
- Chart.js + react-chartjs-2 — Dashboard 차트
- sonner(Toast), 자체 Dialog(Modal) — `src/components/ui/`

## 디자인 시스템

- 라이트/다크 두 테마. 컬러 토큰은 `src/app/globals.css`의 `:root`(라이트)와 `.dark`(다크)에 같은 이름으로
  정의하고, 컴포넌트에서는 항상 토큰(`bg-primary`, `text-muted-foreground`, `border-border` 등)을 통해 참조한다.
  토큰을 거치지 않은 색은 한쪽 테마에서 깨지므로, 새 토큰을 추가할 때는 두 테마의 값을 함께 정한다.
  흰 배경에서 글자 대비(4.5:1)를 지키려고 라이트의 초록·노랑은 다크보다 진하다.
- 테마 전환은 `next-themes`(`src/components/theme-provider.tsx`)가 `<html>`에 `dark` 클래스를 붙이고 떼는
  방식이다. 처음에는 OS 설정을 따르고, GNB의 해/달 버튼(`theme-toggle.tsx`)을 누르면 그 선택을 localStorage에
  저장한다. 테마는 브라우저에서만 알 수 있으므로 첫 렌더에서 `resolvedTheme`으로 화면을 바꾸지 않는다.
- 화면 틀: 프로젝트 화면은 `ProjectShell`(`project-sidebar.tsx`: 사이드바 + GNB + 본문), 프로젝트 목록·생성
  화면은 `projects/layout.tsx`의 `ProjectsHeader`. 두 GNB 모두 "내 프로젝트 › …" 경로로 시작한다. 프로젝트
  이름은 GNB에만 두고(`project-switcher.tsx`: 누르면 같은 화면을 유지한 채 다른 프로젝트로 전환) 사이드바에는
  메뉴만 둔다. GNB(`app-header.tsx`) 오른쪽에 테마 버튼과 계정 메뉴(`account-menu.tsx`: GitHub 프로필 사진,
  이름, 연동 상태, 로그아웃)가 있다.
  모바일(lg 미만)에서는 사이드바가 base-ui Dialog 메뉴로 바뀐다(Esc·초점 가두기·초점 복귀). 본문 영역(`main`)은
  프로젝트 화면은 `ProjectShell`이, 목록·생성 화면은 `ProjectsMain`(`app-header.tsx`)이 화면마다 하나씩 그린다.
  D 화면의 접근성·반응형 점검 기준과 결과는 `docs/qa/2026-11-member-d-ui-audit.md`.
  `yellow-500` 같은 Tailwind 기본 색상 하드코딩 금지 — 필요하면 토큰을 새로 추가한다.
- Chart.js는 canvas에 직접 그리므로 CSS 변수를 못 읽는다. `src/components/charts/chart-tokens.ts`의
  `useChartTokens()`로 런타임에 토큰 값을 읽어 전달한다(SSR 안전, `useSyncExternalStore` 사용).
  `<html>`의 class가 바뀌면 다시 읽으므로 테마를 바꾸면 차트 색도 바로 바뀐다.
- 상태를 색상만으로 구분하지 않는다(WCAG 2.2 Use of Color). Task 상태 뱃지처럼 아이콘/텍스트를 병행한다.
- 타이포그래피도 컬러와 같은 방식으로 토큰화한다. 제목류(`h1`/`h2`)는 `text-heading-page`
  `text-heading-section` `text-heading-card`만 쓰고 `text-2xl` 같은 기본 크기를 직접 쓰지 않는다.
  스케일 전체와 본문/캡션(`text-body`/`text-caption`) 적용 범위는 `docs/typography.md` 참고.

## 폴더 구조

- `src/app/` — 라우트 (App Router). `/login`, `/auth/callback`, `/projects`, `/projects/new`(3단계 마법사),
  `/projects/[id]/{dashboard,tasks,tasks/from-repository,github,github/issues,settings}`
- `src/components/ui/` — shadcn 원본 컴포넌트 (버튼, 카드, 다이얼로그 등)
- `src/components/` — 프로젝트 공용 컴포넌트 (사이드바, 상태 뱃지, Task Tree 등)
- `src/components/charts/` — Chart.js 래퍼
- `src/lib/domains/` — 도메인 타입과 목 데이터. `src/lib/services/` — API 호출 서비스 계층(화면은 이 계층만 부른다)
- `src/lib/api.ts` — 공통 API 계층(토큰·재발급·에러). `src/lib/task-tree.ts` — Task 트리 변환/집계 순수 함수
- `src/mocks/` — MSW 핸들러와 인메모리 목 DB
- `docs/` — 프론트 전용 문서(타이포그래피, 와이어프레임, `specs/` 설계, `plans/` 실행 계획, `qa/` UI 점검표). 프로젝트 공용 문서(PRD·로드맵·API 명세·에러코드)는 루트 `../docs/`,
  발표·보고서 이미지는 루트 `../materials/`(팀원별 `member-a`~`member-d`, 공용 `common`)에 둔다

## 작업 규약

- 커밋·푸시, PRD·로드맵 최신화 규칙은 루트 `../AGENTS.md`를 따른다.
- 새 shadcn 컴포넌트를 추가할 때는 `npx shadcn@latest add <name>`을 쓰고, 설치된 API가 일반 shadcn
  문서와 다를 수 있으니 실제 생성된 파일을 확인한 뒤 사용한다(위 `Button` 사례 참고).
- 변경 후에는 `npm run build`(타입체크 포함)로 검증한다.
