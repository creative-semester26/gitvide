# 협업 규칙

팀원 A~D가 같은 저장소에서 충돌 없이 작업하기 위한 규칙입니다. 사람과 AI 에이전트 모두 따릅니다.
에이전트용 추가 규칙은 [AGENTS.md](AGENTS.md)에 있습니다.

## 1. 브랜치

| 브랜치 | 용도 |
|---|---|
| `main` | 주차 마감·발표용 안정 버전. develop에서만 병합한다 |
| `develop` | 개발 통합 브랜치. 각자의 작업 브랜치를 여기로 병합한다 |
| `member-a` ~ `member-d` | 각 팀원의 작업 브랜치. develop에서 만든다 |

- 작업 브랜치는 **반드시 `member-a`~`member-d` 중 자기 이름으로 시작**한다.
  - `member-d` 하나만 써도 되고, `member-d-github-mapping-ui`처럼 `-` 뒤에 작업명을 붙여도 된다.
    두 방식을 함께 써도 된다.
  - 작업명은 영문 소문자·숫자·`-`만 쓴다.
  - 구분자로 `/`는 쓰지 않는다. git은 `member-d`가 있으면 `member-d/작업명`을 만들 수 없다.
- `main`, `develop`에서는 직접 코드를 고치지 않는다.
- 강제 푸시(`--force`, `-f`)는 하지 않는다.

| 팀원 | 브랜치 접두어 | 담당 |
|---|---|---|
| A | `member-a` | Backend · 인증/프로젝트 관리 |
| B | `member-b` | Backend · GitHub 연동/AI/진행률 |
| C | `member-c` | Frontend · Dashboard 및 핵심 화면 |
| D | `member-d` | Frontend · UI/UX 및 GitHub 연동 화면 |

## 2. 작업 시작 전 (특히 오랜만에 시작할 때)

최신 develop을 받고, 내 브랜치에 합친 뒤 시작한다.

```bash
git fetch
git switch develop
git pull
git switch member-d          # 처음이면: git switch -c member-d
git merge develop
```

- 내 브랜치에는 `rebase` 대신 `merge`를 쓴다. 원격에 올린 브랜치를 rebase하면 강제 푸시가 필요해진다.

## 3. develop에 병합할 때

**작업이 끝나면 미루지 말고 develop에 병합한다.** 기능 하나가 완성되고 검증을 통과했으면 병합한다.
끝난 작업이 내 브랜치에만 오래 남아 있으면 다른 팀원이 그 위에서 작업할 수 없고, 나중에 합칠 때 충돌이 커진다.
진행 중인 작업은 병합하지 않는다. Claude Code를 켜면 develop에 병합하지 않은 커밋이 있는지 자동으로 알려 준다.

1. develop을 내 브랜치에 먼저 합친다(위 2번). **충돌은 내 브랜치에서 해결한다.**
2. 바뀐 패키지에서 검증한다.
   - frontend: `npm run build`, `npm test`, `npm run lint`
   - backend: `npm test`
3. develop으로 병합하고 푸시한다. **PR 없이 로컬에서 바로 merge해도 된다.**
   ```bash
   git switch develop
   git pull                 # 그 사이 다른 팀원이 올린 변경 받기
   git merge member-d
   git push
   ```
   - 1번에서 충돌을 미리 해결했으므로 여기서는 충돌이 나지 않아야 한다. 충돌이 나면 develop에서 고치지 말고
     `git merge --abort`로 되돌린 뒤 1번부터 다시 한다.
   - 리뷰를 받고 싶을 때는 PR을 열어 병합해도 된다.
4. `member-d-작업명`처럼 작업명을 붙인 브랜치는 병합 후 지운다.

develop → main 병합은 주차 마감 때 하고, `week08`처럼 주차 태그를 붙인다.

## 4. 커밋 메시지

Conventional Commits 접두어 + 한국어로 쓴다.

```
<type>: <대상> <무엇을 어떻게 바꿨는지>, <결과나 목적>

<배경: 왜 필요했는지>

- <변경 1>
- <변경 2>
```

- type: `feat` 기능 · `fix` 버그 · `refactor` 구조 변경 · `docs` 문서 · `style` 포맷 · `test` 테스트 · `chore` 설정·의존성
- 하나의 커밋은 하나의 목적만 담는다. 기능 추가와 버그 수정을 섞지 않는다.
- "수정", "업데이트"처럼 정보 없는 제목은 쓰지 않는다.

## 5. 충돌이 잘 나는 곳

- **Prisma 스키마·마이그레이션** (`backend/prisma/`): 두 사람이 동시에 마이그레이션을 만들면 순서가 꼬인다.
  스키마를 바꾸기 전에 팀원 A에게 먼저 알리고 한 명씩 진행한다.
- **API 명세** (`docs/api/`): 팀원 A·B가 관리한다. 다른 사람이 고칠 때는 담당자에게 확인받는다.
- **로드맵** (`docs/project/roadmap.md`): 모두가 고치는 파일이다. 자기 담당 줄만 고친다.
- **`package-lock.json`**: 손으로 고치지 않는다. 충돌하면 develop 쪽을 받은 뒤 `npm install`로 다시 만든다.
- 의존성을 추가하면 팀에 알리고 `package.json`과 lockfile을 같은 커밋에 넣는다.

## 6. 문서와 자료 위치

| 위치 | 내용 |
|---|---|
| `docs/project/` | PRD, 로드맵, 추가 기능 아이디어 |
| `docs/api/` | API 명세, 공통 에러코드, 프론트 API 요구사항 |
| `docs/handoff/` | 팀원 간 연동 안내 |
| `frontend/docs/`, `backend/docs/` | 각 패키지 안에서만 보는 문서 |
| `materials/` | 보고서·발표용 이미지 (팀원별 폴더, [규칙](materials/README.md)) |

- PRD·로드맵은 살아있는 문서다. 범위·역할·주차 계획이 바뀌면 코드와 함께 갱신한다.
  - MVP/Plus 범위나 담당 역할이 바뀔 때 → `docs/project/prd.md`
  - 주차 계획·완료 여부가 실제와 달라졌을 때 → `docs/project/roadmap.md`
- API가 바뀌면 `docs/api/`의 명세도 같이 고친다.

## 7. 환경

- AI 에이전트(Claude Code 등)는 **저장소 루트, `frontend/`, `backend/` 중 한 곳에서 실행**한다.
  Claude Code는 실행한 폴더의 `.claude/settings.json`만 읽어서, 그 밖의 폴더(`docs/`, `materials/` 등)에서
  실행하면 브랜치 보호 훅이 걸리지 않는다.
- Node 버전은 루트 `.nvmrc`를 따른다 (`nvm use`).
- 줄바꿈은 루트 `.gitattributes`에서 LF로 통일한다. Windows에서도 따로 설정할 필요 없다.
- `.env`, `.env.local`은 커밋하지 않는다. 새 환경변수는 `.env.example`에 추가한다.
- 폴더·파일 이름은 영문으로 짓는다. 한글 파일명은 macOS와 Windows에서 다르게 저장되어 git에서 문제가 생긴다.
