# 타이포그래피 스케일

컬러 토큰(`src/app/globals.css`의 `:root`/`.dark`, AGENTS.md 디자인 시스템 절 참고)과
같은 방식으로 관리한다. 화면에서는 `text-2xl` 같은 Tailwind 기본 크기를 직접 쓰지 않고,
아래 토큰만 통해 참조한다.

## 토큰 정의 (`src/app/globals.css` `@theme inline`)

| 토큰 | 크기 | 짝지어 쓰는 굵기 | 기존 자리 |
|---|---|---|---|
| `text-heading-page` | 1.5rem (24px) | `font-semibold` | `text-2xl font-semibold` |
| `text-heading-section` | 1.125rem (18px) | `font-semibold` | `text-lg font-semibold` |
| `text-heading-card` | 0.875rem (14px) | `font-medium` | `text-sm font-medium` |
| `text-body` | 0.875rem (14px) | 기본(400) | `text-sm` |
| `text-caption` | 0.75rem (12px) | 기본(400) | `text-xs` |

`font-weight`는 Tailwind 4의 `--text-*` 토큰 문법에 포함되지 않아 크기와 함께 자동으로
붙지 않는다. 그래서 각 토큰은 반드시 위 표의 굵기 클래스와 짝지어 쓴다
(`className="text-heading-page font-semibold"`처럼).

## 용도

- **`heading-page`** — 각 화면의 최상단 `h1` 하나. 로그인처럼 카드 안에 들어가는
  화면도 예외를 두지 않고 이 토큰을 쓴다(일관성이 화면별 미세 조정보다 우선).
- **`heading-section`** — 페이지 안의 하위 섹션 제목. 현재는 프로젝트 목록 카드의
  프로젝트 이름(`h2`)에서만 쓰인다.
- **`heading-card`** — `CardHeader` 안의 `h2` 카드 소제목(예: "1단계 · 프로젝트 정보",
  "기능별 진행도"). 카드의 본문이나 강조 텍스트(진행률 %, 담당자 이름 등)는
  `heading-card`가 아니라 `text-body font-medium`으로 쓴다 — 제목이 아니라
  본문 강조이기 때문이다.
- **`body`** — 본문 텍스트, 리스트 항목, 설명 문구.
- **`caption`** — 보조 설명, 타임스탬프, 뱃지 안 텍스트처럼 가장 작은 글자.

## 적용 범위와 예외

- 제목류(`h1`/`h2`)는 전부 위 토큰으로 교체했다(2026-09 기준).
- 본문/캡션(`text-sm`/`text-xs`)은 화면 전반에 51곳/32곳 흩어져 있고 라벨·값·보조
  설명 등 용도가 다양해 한 번에 치환하지 않았다. **새로 작성하는 코드는 `text-body`/
  `text-caption`을 쓰고, 기존 코드는 그 파일을 다른 이유로 손댈 때 함께 정리한다.**
- `src/components/ui/*`(shadcn 원본 컴포넌트: `button.tsx`, `tabs.tsx`, `progress.tsx`
  등)는 토큰화 대상에서 제외한다. AGENTS.md 규칙을 따라 shadcn이 생성한 파일은 그대로
  두고, 실제로 구조를 바꿔야 할 일이 생기면 `npx shadcn@latest add`로 재생성 후
  검토한다.
- 차트 안에 표시되는 숫자(예: 도넛 차트 중앙의 합계)처럼 "제목"이 아닌 시각 요소는
  이 스케일 대상이 아니다 — 임의로 맞는 크기를 쓴다.
