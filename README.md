# GitVide

GitHub를 쓰는 소규모 개발팀을 위한 AI Task 분해 + 진행도 자동화 Dashboard.
세종창의학기제 팀 프로젝트로, 팀원 A~D 4명이 역할을 나눠 개발했다.

**배포:** https://gitvide-web.onrender.com
(Render 무료 플랜이라 한동안 접속이 없으면 서버가 잠든다. 첫 접속은 30초~1분 걸릴 수 있다.)

## 무엇을 하나

기능 목록을 따로 만들고 진행률을 손으로 고치는 대신, **AI가 나눈 Task를 GitHub Issue·PR과 연결해 진행률이
저절로 오르게** 한다.

1. **AI Task 분해** — 프로젝트 설명이나 연결한 레포의 README·Issue·문서를 AI가 읽고 Task Tree를 제안한다.
   사람은 고치고 저장만 한다.
2. **GitHub 매핑** — Task와 Issue·PR을 연결한다. PR 본문의 `Task: <id>` 표기, 브랜치 이름, 제목·본문 내용으로
   연결할 Task를 추천하고, 사람이 확인한 것만 연결한다.
3. **자동 진행률** — 동기화하면 닫힌 Issue·병합된 PR에 연결된 Task가 완료되고 상위 Task와 프로젝트 진행률이 따라 오른다.
4. **근거 · 정체 확인** — 진행률을 만든 Issue·PR 목록, 오래 움직이지 않은 Task, 팀원별 업무량을 Dashboard에서 본다.

그 밖에 Task에서 AI로 GitHub Issue 만들기, Discord 일일 요약, 마감일 설정, 라이트/다크 테마, 모바일 화면,
홈 화면 설치(PWA)를 지원한다. 기능별 배경은 [PRD](docs/project/prd.md)에 있다.

## 화면

| 경로 | 화면 |
|---|---|
| `/login` | GitHub 로그인 |
| `/projects` | 내 프로젝트 목록 (진행률 포함) |
| `/projects/new` | 새 프로젝트 만들기 3단계 (레포 연결 → 프로젝트 설명·AI Task → 마감일·팀원·Discord) |
| `/projects/:id/dashboard` | 진행률, 진행률 근거, 정체 Task, 상태 분포, 기능별 진행도, 팀원별 업무량, 최근 GitHub 활동, 동기화 |
| `/projects/:id/tasks` | Task Tree 편집 (추가·수정·이동·삭제·상태 변경, Task로 Issue 만들기) |
| `/projects/:id/tasks/from-repository` | 기존 레포로 Task Tree 만들기 (함께 읽을 문서 고르기, 초안 다듬기·저장) |
| `/projects/:id/github` | GitHub 레포 연결, 레포로 Task Tree 만들기 진입 |
| `/projects/:id/github/issues` | Issue/PR 목록, Task 매핑·해제, 매핑 추천, Task로 Issue 만들기 |
| `/projects/:id/settings` | 프로젝트 이름·설명, 마감일, Discord 일일 요약, 삭제 |

## 기술 스택

| | |
|---|---|
| Frontend | Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui(Base UI) · Chart.js · MSW(목 API) · Vitest |
| Backend | NestJS 11 · Prisma 5 · PostgreSQL · GitHub OAuth + JWT · OpenAI API · Jest |
| 배포 | Render(프론트·백엔드 웹 서비스) · Supabase(PostgreSQL) · GitHub Actions(일일 작업 크론) |

Node 버전은 루트 `.nvmrc`(22)를 따른다.

## 저장소 구조

```
gitvide/
├── frontend/          # Next.js 프론트엔드
│   └── docs/          # 프론트 전용 문서 (타이포그래피, 와이어프레임, 설계·계획, UI 점검표)
├── backend/           # NestJS + Prisma 백엔드
│   └── docs/          # 백엔드 전용 문서 (아키텍처, ERD, 배포, 정체 판정 기준 등)
├── shared/            # frontend/backend 공용 코드 자리 (지금은 비어 있음)
├── docs/              # 프로젝트 공용 문서
│   ├── project/       # PRD, 로드맵, 중간점검, 추가 기능 아이디어
│   ├── api/           # API 명세, 공통 에러코드, 프론트 API 요구사항
│   └── handoff/       # 팀원 간 연동 안내
├── materials/         # 보고서·발표용 이미지 (팀원별 member-a~d, 공용 common)
└── .github/workflows/ # 일일 작업(진행률 스냅샷·Discord 요약) 크론
```

## 로컬에서 실행

### 프론트엔드만 (목 API)

백엔드 없이 화면을 볼 수 있다. 데이터는 브라우저 안의 목 API(MSW)가 만들고, 새로고침하면 처음 상태로 돌아간다.

```bash
cd frontend
npm install
npm run dev
```

http://localhost:3000 → 로그인 화면에서 로그인 버튼을 누르면 목업 사용자로 들어간다.

### 백엔드까지 함께

백엔드 기본 포트(3000)가 Next.js와 겹치므로 백엔드를 **4000번**으로 띄운다.

```bash
# 백엔드
cd backend
npm install
docker compose up -d          # 로컬 PostgreSQL
cp .env.example .env          # 키 설명은 backend/README.md
# .env에 PORT=4000, FRONTEND_URL=http://localhost:3000 설정
npx prisma generate
npx prisma migrate dev
npm run start:dev

# 프론트엔드 (다른 터미널)
cd frontend
cp .env.example .env.local    # NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
npm run dev
```

GitHub 로그인에는 GitHub OAuth App 키가, AI 기능에는 OpenAI 키가 필요하다(팀 내 공유).

### 테스트

```bash
cd frontend && npm test && npm run lint && npm run build
cd backend && npm test        # DB 없이 동작
```

## 배포

프론트와 백엔드를 각각 Render 웹 서비스로 올리고, DB는 Supabase를 쓴다. 브라우저는 프론트의 `/api/*`로만
요청하고 Next 서버가 백엔드로 전달한다(로그인 쿠키를 같은 사이트에서 유지하기 위해). 설정 값과 점검 목록은
[backend/docs/deployment.md](backend/docs/deployment.md)와 [frontend/.env.example](frontend/.env.example)에 있다.

## 문서 안내

| 알고 싶은 것 | 문서 |
|---|---|
| 서비스 기획, 기능 범위, 역할 분담 | [docs/project/prd.md](docs/project/prd.md) |
| 회차별 계획과 진행 상태 | [docs/project/roadmap.md](docs/project/roadmap.md) |
| API 명세 · 에러코드 | [docs/api/](docs/api/) |
| 백엔드 구조 · ERD · 배포 | [backend/README.md](backend/README.md), [backend/docs/](backend/docs/) |
| 프론트 구조 · 디자인 시스템 | [frontend/AGENTS.md](frontend/AGENTS.md), [frontend/docs/](frontend/docs/) |
| 보고서·발표 이미지 규칙 | [materials/README.md](materials/README.md) |

## 협업 규칙

브랜치(`develop`, `member-a`~`member-d`), 작업 시작 전 동기화, 병합 절차, 커밋 메시지 형식은
[CONTRIBUTING.md](CONTRIBUTING.md)를 따른다. AI 에이전트용 규칙은 [AGENTS.md](AGENTS.md)에 있다.

| 팀원 | 담당 |
|---|---|
| A | Backend · 인증, 프로젝트 관리, DB 설계 |
| B | Backend · GitHub 연동, AI, 진행률 |
| C | Frontend · Dashboard, Task Tree |
| D | Frontend · UI/UX, GitHub 연동 화면 |
