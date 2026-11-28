# frontend

GitVide 프론트엔드 (Next.js App Router). 담당: 팀원 C(Dashboard · Task Tree), 팀원 D(UI/UX · GitHub 연동 화면).
서비스 소개와 전체 실행 방법은 [루트 README](../README.md)에 있다.

## 실행

```bash
npm install
npm run dev        # http://localhost:3000
```

| 모드 | 설정 (`.env.local`) | 쓰임 |
|---|---|---|
| 목 API (기본) | `NEXT_PUBLIC_API_BASE_URL` 비움 | 백엔드 없이 화면 개발·테스트. MSW가 브라우저 안에서 응답하고, 새로고침하면 데이터가 처음 상태로 돌아간다 |
| 로컬 백엔드 | `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000` | 백엔드를 `PORT=4000`으로 띄워 실제 API 확인 |
| 배포 | `NEXT_PUBLIC_API_BASE_URL=/api`, `BACKEND_ORIGIN=https://<백엔드>` | 같은 출처 프록시(`src/lib/api-proxy.ts`). 두 값은 빌드할 때 확정된다 |

자세한 설명은 [.env.example](.env.example)에 있다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 |
| `npm run build` | 빌드 + 타입체크 (변경 후 검증 기준) |
| `npm test` | Vitest 전체 1회 실행 (jsdom) |
| `npm run lint` | ESLint |

## 더 읽을 것

- [AGENTS.md](AGENTS.md) — 요청·인증 흐름, 디자인 시스템(라이트/다크 토큰, 타이포그래피), 폴더 구조, 작업 규약
- [docs/typography.md](docs/typography.md) — 글자 크기 토큰
- [docs/wireframe.md](docs/wireframe.md) — 초기 와이어프레임 (기획 단계 기록)
- [docs/qa/](docs/qa/) — 팀원 D의 화면 UI 점검표
- [docs/specs/](docs/specs/), [docs/plans/](docs/plans/) — 팀원 D 작업의 설계와 실행 계획
- [../docs/api/api-requirements-frontend.md](../docs/api/api-requirements-frontend.md) — 프론트가 기대하는 API 계약
