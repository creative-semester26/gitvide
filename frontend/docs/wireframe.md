# v0 Wireframe Prompt — GitVide (C + D)

> **기획 단계(2회차) 기록이다. 지금 구현과 다르다.** 실제 앱은 Next.js 16 · 라이트/다크 두 테마 · shadcn/ui(Base UI)를
> 쓰고, 색은 아래 hex 값이 아니라 `src/app/globals.css`의 토큰으로 관리한다(`../AGENTS.md` 디자인 시스템 절).
> 화면 목록은 루트 `README.md`의 "화면" 표가 최신이다.

Initialize a Next.js 14 App Router project with TypeScript and Tailwind CSS,
then build the following wireframe pages:

---

## 📋 Master Prompt

```
Build a complete multi-page wireframe for a developer collaboration web app called "GitVide" — a GitHub-integrated project management tool that automatically decomposes project features using AI and visualizes progress.

---

## Design System

- Background: pure black (#000000)
- Card background: #0f0f0f, secondary card: #141414
- Primary green: #4ade80
- Dimmed green: #22c55e
- Muted green border: #166534
- Subtle green background: #0f2718
- Text primary: #ffffff
- Text secondary: #a3e6b8
- Text muted: #6b7280
- Border: #1f2f23
- Font: system-ui or Inter
- All UI text and labels should be in Korean.

---

## Tech Stack

- Next.js 14 App Router (TypeScript)
- Tailwind CSS only (no external UI libraries)
- Shared design system via CSS variables or Tailwind config

---

## Routing Structure

/login                         — GitHub OAuth login (D)
/projects                      — Project list & creation (C+D)
/projects/[id]                 — Project detail layout with sidebar nav
/projects/[id]/dashboard       — Dashboard: progress, member status (C)
/projects/[id]/tasks           — Task Tree: AI decomposition + CRUD (C)
/projects/[id]/github          — GitHub Repository connection (D)
/projects/[id]/github/issues   — Issue / PR list & Task mapping (D)

---

## Shared Layout (after login)

Global sidebar navigation with:
- Service logo / name at top
- Nav items: Dashboard, Task Tree, GitHub 연동
- Current project name display
- User avatar + logout at bottom
- Green accent for active state, dark background

---

## Pages to Build

### 1. /login — GitHub OAuth Login (D)
- Centered card on black background
- Service logo + name "GitVide"
- One-line service description
- "GitHub로 로그인" button with GitHub icon, green styling
- Loading state (spinner inside button)
- Error message area below button (red-tinted, shown conditionally)

### 2. /projects — Project List (C+D)
- Top bar with "내 프로젝트" title + "새 프로젝트 만들기" button (green)
- Project cards grid (2~3 columns):
  - Project name, description, member count, overall progress bar (green)
  - "입장" button
- Empty state when no projects exist

### 3. /projects/new — Create Project + AI Task Decomposition (C+D)
- Step 1: Project name + description textarea input
- "AI로 기능 분해하기" button (green gradient)
- Step 2: AI result (already saved by the server) displayed as a read-only task tree
  - "Task Tree에서 편집하기" / "Dashboard로 이동" buttons (editing happens in Task Tree)
  - (4주차 변경: AI Task 생성이 즉시 저장으로 확정되어 체크박스·담당자 선택 단계를 제거 — docs/api/api-requirements-frontend.md 8-1)

### 4. /projects/[id]/dashboard — Dashboard (C)
- Top: overall progress bar with percentage
- Member status cards (4 cards in a row):
  - Avatar, name, role, assigned task count, completion rate
- Feature progress section:
  - Each feature as a row with label + progress bar + percentage
- Recent GitHub activity section:
  - List of recent Issues / PRs (title, status badge, timestamp)
- GitHub sync button (top right, green outline)

### 5. /projects/[id]/tasks — Task Tree (C)
- Sidebar or top area: AI decompose button ("AI 기능 분해")
- Tree structure task list:
  - Collapsible parent tasks with children indented
  - Each task: expand icon, title, status badge (미시작/진행 중/완료), assignee avatar, linked Issue/PR chip
  - Hover actions: edit, delete
- "Task 추가" button at bottom
- Right panel (optional): Task detail on click (title, description, assignee, linked issue)

### 6. /projects/[id]/github — GitHub Repository Connection (D)
- Connected GitHub account display (avatar + username) at top
- Repository search input
- Repository list as cards:
  - Repo name, description, language badge, star count, last updated
  - "연결" button per card, turns to "연결됨 ✓" (green) when selected
- "연결 확인" CTA button at bottom (green, full width)

### 7. /projects/[id]/github/issues — Issue / PR List & Task Mapping (D)
- Filter tabs: 전체 / open / closed / merged (green active state)
- Issue / PR cards:
  - Number badge, title, status badge (color-coded: green=merged, yellow=open, gray=closed)
  - Assignee avatar, label chips, created date
  - "Task 매핑" dropdown: select which Task this Issue/PR belongs to
- Mapped items show a green "연결됨" chip

---

## Common Components (provided by D, consumed by C)

- Button: primary (green fill), secondary (green outline), ghost
- Input: dark background, green focus border
- Card: dark bg (#0f0f0f), subtle green border
- Badge/Chip: status colors (green, yellow, gray, red)
- Modal: dark overlay, centered card
- Toast: bottom-right notification
- Dropdown: dark background, green highlight on hover
- Avatar: circular, with fallback initials
- Progress bar: green fill on dark track
- Empty state: centered icon + message + CTA

---

Build all pages as separate route components under the Next.js App Router structure. Use realistic Korean placeholder content. Apply consistent dark + green design system across all pages.
```
