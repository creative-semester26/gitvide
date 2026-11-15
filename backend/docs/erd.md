# ERD (2주차 확정)

1주차 초안(User/Project/Member/Task/GitHubLink)을 팀 피드백 반영해 정규화했습니다. 실제 정의는 [`prisma/schema.prisma`](../prisma/schema.prisma) 참고.

## 엔터티 요약

| 엔터티 | 주요 속성 | 관계 |
|---|---|---|
| User | githubId(unique), githubLogin(unique, nullable), name, profileUrl, accessToken | Project(owner) 1:N, Member 1:N, Task(assignee) 1:N |
| Project | ownerId, name, visibility, repositoryFullName, lastSyncedAt, dueDate, discordWebhookUrl(암호문), lastDiscordSummaryAt | User N:1, Member 1:N, Task 1:N, GithubLink 1:N, ProgressSnapshot 1:N |
| Member | userId, projectId, role | User·Project 다대다를 표현하는 연결 엔터티 |
| Task | projectId, parentId(self-ref), assigneeId, status, progressRate | 상하위 Task 자기참조, GithubLink 1:N |
| GithubLink | projectId, taskId, issuePrNumber, type, state, lastSyncedAt, githubUpdatedAt | Project/Task ↔ GitHub Issue·PR 매핑 전용 |
| ProgressSnapshot | projectId, date(DATE, 서울 기준), progress, 리프 상태별 개수 | Project N:1. `(projectId, date)` 유일 — 하루 한 건 (9회차) |

## 1주차 대비 변경한 부분 (정규화)

- `role`(Member), `visibility`(Project), `status`(Task), `type`/`state`(GithubLink)를 자유 문자열 대신 **enum**으로 전환 → 잘못된 상태값이 DB 레벨/타입 레벨에서 원천 차단됨
- `Project`에 `repositoryFullName` 필드를 신설해 "프로젝트에 연동된 저장소 자체" 정보를 분리. `GithubLink`는 Issue/PR 매핑 기록만 담당하도록 책임을 좁혀 두 개념이 한 테이블에 섞이지 않게 정리함
- `Member(userId, projectId)` 유니크 제약 추가 — 동일 사용자가 같은 프로젝트에 중복으로 속하는 상태를 애초에 만들 수 없게 함
- `User.githubLogin`은 멤버 초대 검색용 GitHub 로그인 아이디입니다. 기존 사용자는 다음 OAuth 로그인 때 값이 채워지므로 nullable로 시작합니다.

## 팀원 B 피드백 반영 (2주차 추가)

- `User.accessToken` — GitHub API 인증용 토큰. AES-256-GCM 암호화 후 저장(3주차 적용).
  평문이 필요하면 `UsersService.getGithubAccessToken(userId)`로 꺼낸다
- `User.refreshTokenHash` — Refresh 토큰의 SHA-256 해시. 원문은 저장하지 않으며, NULL로 비우면 세션이 무효화된다
- `Task.progressRate` — Issue/PR 상태 기반으로 계산된 진행률 캐시. Dashboard 조회마다 재계산하지 않도록 저장
- `GithubLink.lastSyncedAt` — 마지막 GitHub 동기화 시점 표시
- `GithubLink.githubUpdatedAt` (11회차 B) — GitHub Issue/PR의 `updated_at`(마지막 동기화 시점 기준). 정체 판정의 활동 시각으로 쓴다. 동기화만 해도 바뀌는 `updatedAt` 대신 쓴다(`stalled-task-criteria.md` F1)

## 인덱스

1주차에 정리한 조회 후보를 그대로 반영:

- `Project(ownerId)` — 사용자별 소유 프로젝트 조회
- `Member(userId)`, `Member(projectId)` — 사용자별 소속 프로젝트 / 프로젝트별 멤버 조회
- `Task(projectId)`, `Task(parentId)`, `Task(assigneeId)` — 프로젝트별 Task 목록, 하위 Task, 담당자별 Task 조회
- `GithubLink(projectId)`, `GithubLink(taskId)` — GitHub 연결 조회

## 마이그레이션

`prisma/migrations/`에 위 스키마를 반영한 초기 마이그레이션 SQL이 있습니다 (로컬 DB 연결 없이 `prisma migrate diff`로 생성한 초안이며, 3주차 실제 개발 착수 시 `prisma migrate dev`로 이력 관리를 이어갑니다).
