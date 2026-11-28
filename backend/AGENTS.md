# GitVide Backend

NestJS + Prisma(PostgreSQL) 백엔드. 팀원 A(인증·프로젝트 관리·DB 설계)와 팀원 B(GitHub 연동·AI·진행률)가 나눠 맡는다.
브랜치·커밋·병합·문서 최신화 같은 공통 규칙은 루트 `../AGENTS.md`와 `../CONTRIBUTING.md`를 따른다.
이 파일에는 백엔드에만 해당하는 내용만 둔다. 사람용 설명은 `README.md`에 있다.

## 명령어

```bash
docker compose up -d        # 로컬 PostgreSQL (postgres:16, 5432 포트)
cp .env.example .env        # 처음 한 번. 값 채우는 법은 README.md "환경변수"
npx prisma generate         # schema.prisma를 바꾼 뒤에도 다시 실행
npx prisma migrate dev      # 마이그레이션 적용
npm run start:dev           # 개발 서버 (watch)
npm test                    # Jest 전체. DB 없이 동작한다
npx jest src/tasks/tasks.crud.spec.ts   # 단일 파일
npx jest -t "테스트 이름"               # 이름으로
npm run lint
npm run build
```

- 프론트엔드(Next.js)가 3000 포트를 쓰므로 함께 띄울 때는 `.env`에 `PORT=4000`,
  `FRONTEND_URL=http://localhost:3000`을 둔다. 코드 기본값(`PORT` 3000, `FRONTEND_URL` 5173)에 기대지 않는다.
- `.env`는 읽거나 고치지 않는다. 새 환경변수는 `.env.example`에 설명과 함께 추가한다.

## 구조

- `src/<도메인>/` — 모듈 단위: `auth`, `users`, `projects`, `tasks`·`syncs`·`snapshots`·`task-issues`·`discord`(A),
  `github`, `github-link`, `ai`, `progress`, `repository-task-drafts`(B).
  모듈마다 `*.module.ts` / `*.controller.ts` / `*.service.ts` / `*.spec.ts`가 같은 폴더에 있다.
- `src/project-access/` — 프로젝트 멤버·역할 확인(`requireMember` 등). 프로젝트 하위 리소스를 다루는
  서비스는 직접 권한을 계산하지 말고 이 서비스를 거친다.
- `src/common/` — 전역 응답 래핑(`interceptors/transform.interceptor.ts`), 전역 예외 필터
  (`filters/http-exception.filter.ts`), 에러 코드(`constants/error-code.ts`), 암호화, `@CurrentUser()` 데코레이터.
- `src/prisma/` — `PrismaService`. 스키마와 마이그레이션은 `prisma/`.
- 백엔드 내부 문서: `docs/architecture.md`(모듈 흐름·토큰 정책), `docs/erd.md`.
  API 명세·에러 코드는 루트 `../docs/api/`에 있다.

## 코드 규약

- **응답 형식**: 성공 `{ success, data, message }`, 실패 `{ success: false, errorCode, message }`.
  컨트롤러는 data만 반환하고 감싸기는 전역 인터셉터·필터가 한다.
- **에러**: Nest 예외에 `{ errorCode: ErrorCode.XXX, message }`를 넘겨 던진다
  (예: `throw new NotFoundException({ errorCode: ErrorCode.PROJECT_NOT_FOUND, message: '...' })`).
  - 새 에러 코드는 `error-code.ts`와 루트 `../docs/api/error-codes.md`에 함께 추가한다.
    `error-code.spec.ts`가 문서에 없는 코드를 찾으면 실패한다.
  - 프론트 `frontend/src/lib/api-error-messages.ts`의 대응표와 테스트도 이 목록을 기준으로 한다.
    코드를 추가·삭제하면 프론트 담당에게 알린다.
- **인증**: 보호할 컨트롤러에 `@UseGuards(JwtAuthGuard)`, 사용자는 `@CurrentUser()`로 받는다.
- **API를 추가·변경하면** 루트 `../docs/api/`의 해당 명세(`api-projects.md`, `api-tasks.md`, `api-github.md`)를
  같은 커밋에서 고친다. 프론트는 이 명세를 기준으로 목 API와 화면을 맞춘다.

## 테스트

- Jest + ts-jest, `src/**/*.spec.ts`. 실제 DB 없이 PrismaService를 가짜로 바꿔 끼운다
  (예: `src/tasks/fixtures/fake-task-prisma.ts`).
- OpenAI 호출은 `jest.mock('openai')`로 대체한다. 테스트에서 실제 API를 부르지 않는다(비용 발생).

## Prisma 마이그레이션 주의

- 두 사람이 동시에 마이그레이션을 만들면 순서가 꼬인다. **스키마를 바꾸기 전에 팀원 A에게 먼저 알린다.**
- develop을 받은 뒤에는 `npx prisma migrate dev`로 다른 사람의 마이그레이션을 먼저 적용하고 작업한다.
- 이미 develop에 들어간 마이그레이션 파일은 고치지 않는다. 바꿀 것이 있으면 새 마이그레이션을 만든다.

## 알려진 상태

- `github-link` 모듈이 Task–Issue/PR 매핑 API(등록·조회·해제)를 제공한다(7주차, `../docs/api/api-github.md`).
  등록 시 GitHub 존재 확인은 `GithubService.getRepositoryItemState`를 거친다.
- `progress` 모듈이 리프 Task 기준 진행률을 계산하고 `GET /projects/:projectId/progress`로 제공한다. 프론트
  `frontend/src/lib/task-tree.ts`의 `calcProgress`와 같은 결과를 내야 하며 `progress.frontend-parity.spec.ts`가
  확인한다. 완료는 Task 상태(DONE)로만 판정하고 Issue/PR 상태는 보지 않는다.
- `syncs` 모듈(A)이 `POST /projects/:projectId/syncs`로 매핑된 Issue/PR 상태를 다시 조회한다.
  연결 항목이 모두 끝난 Task(Issue는 닫힘, PR은 병합. 병합 없이 닫힌 PR은 판정에서 뺌 — 12회차)를
  `TasksService.completeTasksFromGithub`로 DONE 처리하고
  `Project.lastSyncedAt`을 갱신한다. 진행률은 이렇게 바뀐 Task 상태를 따라간다.
- 동기화는 PR 본문 `Task: <taskId>`·브랜치 `task/<taskId>-설명`을 인식해 매핑 **추천**(`LinkSuggestion`)을 만들고
  (`syncs/task-reference.ts`, 팀원이 수락해야 매핑), 표기가 없는 열린 PR은 제목·본문 내용으로 추천한다(`CONTENT`, `syncs/content-match.ts`).
  같은 프로젝트 동시 동기화는 `SYNC_IN_PROGRESS`로 막는다. 끝나면 오늘 진행률 스냅샷을 남긴다.
- `snapshots` 모듈이 하루 한 건 진행률을 `ProgressSnapshot`에 남기고 `GET /projects/:projectId/progress-snapshots`로 준다.
- `task-issues` 모듈이 `POST /tasks/:taskId/github-issues`로 연결 저장소에 Issue를 만들고 그 Task에 매핑한다.
- `discord` 모듈이 Discord 일일 요약과 일일 작업(`DailyJobsService`, 외부 크론 `POST /internal/daily-jobs`)을 맡는다.
  정체 판정(`stalled-tasks.ts`)의 기준은 `docs/stalled-task-criteria.md`(팀원 B). 연결 항목의 활동 시각은
  `GithubLink.githubUpdatedAt`(동기화가 GitHub `updated_at`을 저장)과 `createdAt` 중 늦은 쪽이다.
  `GithubLink.updatedAt`은 동기화만 해도 바뀌므로 활동 시각으로 쓰지 않는다.
- `npm run lint`는 ESLint 설정 파일이 없어 현재 실행되지 않는다.
