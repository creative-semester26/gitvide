# GitVide

GitHub를 쓰는 소규모 개발팀을 위한 AI Task 분해 + 진행도 자동화 Dashboard.
세종창의학기제 팀 프로젝트로, 팀원 A~D 4인이 역할을 나눠 개발하는 모노레포다.

- `frontend/` — Next.js 프론트엔드. 작업 전 [frontend/AGENTS.md](frontend/AGENTS.md)를 읽는다.
- `backend/` — NestJS + Prisma 백엔드. 작업 전 [backend/AGENTS.md](backend/AGENTS.md)를 읽는다.
- `shared/` — frontend/backend 공용 코드 자리(예정). 문서는 넣지 않는다.
- `docs/` — 프로젝트 공용 문서. `materials/` — 보고서·발표용 이미지.

## 협업 규칙

**작업을 시작하기 전에 [CONTRIBUTING.md](CONTRIBUTING.md)를 읽고 따른다.**
브랜치, 작업 시작 전 동기화, 병합 절차, 커밋 메시지 형식, 충돌 주의 파일, 문서 위치가 정리되어 있다.

## 에이전트 규칙

- **작업 브랜치를 먼저 확인한다.** 파일을 고치기 전에 `git branch --show-current`로 현재 브랜치가
  `member-a`~`member-d`(또는 그 뒤에 `-작업명`)인지 확인한다. `main`, `develop` 등 다른 브랜치라면 고치지 말고
  사용자에게 어느 팀원 브랜치에서 작업할지 묻는다.
- **작업을 시작할 때는 최신 develop을 내 브랜치에 합친다.** `git fetch` → `git switch develop && git pull`
  → `git switch <내 브랜치> && git merge develop` 순서를 먼저 제안한다. 충돌은 내 브랜치에서 해결하고,
  develop에서는 고치지 않는다. 원격 상태를 바꾸는 명령은 사용자 확인 후 실행한다.
- **충돌이 잘 나는 파일은 조심한다.** Prisma 스키마·마이그레이션(`backend/prisma/`)은 바꾸기 전에 팀원 A에게
  알리도록 사용자에게 말한다. `docs/api/`는 팀원 A·B 담당이고, `docs/project/roadmap.md`는 자기 담당 줄만
  고친다. `package-lock.json`은 손으로 고치지 않고 `npm install`로 다시 만든다.
- **`materials/`에 파일을 추가하기 전에 [materials/README.md](materials/README.md)를 읽는다.** 팀원별 폴더
  아래 `weekNN` 폴더(예: `member-d/week08/`), 영문 소문자 파일명에 번호 접두어(`1_api-diagram.png`),
  PNG·JPG 한 장 5MB 이하, 영상은 링크만, 최종본만 커밋한다.
- **`docs/`에 문서를 둘 때**: 기획·로드맵은 `docs/project/`, API 명세·에러코드는 `docs/api/`,
  팀원 간 연동 안내는 `docs/handoff/`. 한 패키지 안에서만 보는 문서는 `frontend/docs/`·`backend/docs/`에 둔다.
- **커밋·푸시·병합은 사용자가 명시적으로 요청할 때만 한다.** 메시지는 CONTRIBUTING.md 4번 형식을 따른다.
- **작업이 끝나면 develop 병합을 먼저 제안한다.** 기능이 완성되고 검증(빌드·테스트)을 통과해 커밋까지 했으면,
  CONTRIBUTING.md 3번 절차로 develop에 병합할지 사용자에게 묻는다. 이 제안 없이 작업을 끝냈다고 보고하지 않는다.
  진행 중인 작업은 병합하지 않는다.
- **세션을 시작하면 나오는 `[브랜치 상태]` 알림을 먼저 처리한다.** develop보다 뒤처졌으면 동기화를,
  develop에 병합하지 않은 끝난 작업이 있으면 병합을 첫 응답에서 제안한다.
- 강제 푸시, `--no-verify`, 다른 팀원 브랜치 수정은 하지 않는다.
- `.env`, `.env.local`은 읽거나 고치지 않는다. 필요한 값은 `.env.example`과 사용자에게 확인한다.
- 범위·역할·주차 계획이 바뀌는 작업이면 `docs/project/prd.md`, `docs/project/roadmap.md` 갱신 여부를
  사용자에게 확인한다. API를 바꾸면 `docs/api/` 명세도 함께 고친다.
- 변경 후에는 바뀐 패키지에서 검증한다 — frontend: `npm run build`·`npm test`·`npm run lint`, backend: `npm test`.

## 하네스

`.claude/hooks/`의 훅 스크립트와 설정 파일이 Claude Code에서 아래를 강제하거나 알린다. Claude Code는 실행한
폴더의 `.claude/settings.json`만 읽으므로, 루트·`frontend/`·`backend/`에 같은 내용의 설정을 두고 훅 스크립트는
루트 것 하나를 함께 쓴다. 규칙을 바꾸면 CONTRIBUTING.md, 이 파일, 훅 스크립트, 설정 3곳을 함께 고친다.

막는 것 (`guard.mjs`, 파일 편집·Bash 실행 직전)
- `member-a`~`member-d`로 시작하지 않는 브랜치(`main`, `develop` 포함)에서 파일 편집 차단
- 규칙에 맞지 않는 이름의 브랜치 생성, 강제 푸시, `--no-verify` 차단
- 명령 치환(`$(...)`)·`eval`·`sh -c` 안의 상태를 바꾸는 git 명령 차단. 조회 명령은 통과
- `git commit`, `git push`, `git merge`는 실행 전에 매번 사용자 확인 (설정의 권한 규칙)
- `.env`, `.env.local` 읽기·수정 차단 (설정의 권한 규칙)

알리는 것 (`session-status.mjs`, 세션 시작 시. 막지 않음)
- 원격 상태를 받아(최대 5초) 현재 브랜치가 develop보다 뒤처졌는지, develop에 병합하지 않은 커밋·원격에
  올리지 않은 커밋이 있는지, 다른 팀원 브랜치에 develop 미병합 작업이 있는지를 `[브랜치 상태]`로 알린다
