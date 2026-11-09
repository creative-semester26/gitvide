# GitHub OAuth 권한 범위 검토 (9회차 팀원 A)

"Task에서 AI로 GitHub Issue 만들기"(PRD 추가 채택 기능)에 GitHub 쓰기 권한이 필요한지 확인한 결과다.

## 결론

**권한 범위를 바꾸지 않는다.** 로그인 때 이미 `read:user repo`를 요청하고 있고(`src/auth/auth.service.ts`의
`GITHUB_SCOPE`), OAuth App의 `repo` 범위에는 공개·비공개 저장소의 Issue 생성이 포함된다. 따라서

- 기존 사용자에게 재로그인(재동의)을 요구하지 않아도 된다.
- Issue 생성 API(`POST /tasks/:taskId/github-issues`, 10회차)는 저장된 토큰을 그대로 쓴다.

## 확인한 내용

| 항목 | 내용 |
|---|---|
| 현재 요청 범위 | `read:user`(프로필), `repo`(비공개 저장소 Issue·PR 조회 — 팀원 B 요청으로 3회차부터) |
| Issue 생성에 필요한 권한 | OAuth App 기준 `repo`(비공개) 또는 `public_repo`(공개만). `repo`가 상위 범위다 |
| 실제로 막히는 경우 | 사용자가 저장소에 쓰기 권한(Triage 이상)이 없을 때, Organization이 OAuth App 접근을 제한했을 때, 저장소에서 Issues 기능을 꺼 두었을 때 |
| 서버 처리 | 각각 `403 GITHUB_REPOSITORY_NOT_ACCESSIBLE`, `403 GITHUB_REPOSITORY_NOT_ACCESSIBLE`(GitHub이 403/404로 응답), `400 GITHUB_API_ERROR`(410)로 구분해 안내한다 |

## 고려했지만 하지 않은 것

- **`repo` → `public_repo`로 줄이기:** 비공개 팀 저장소의 Issue/PR을 읽지 못하게 되어 핵심 기능이 깨진다.
- **GitHub App으로 전환:** 저장소 단위 세밀한 권한(Issues: write만)을 줄 수 있어 더 안전하지만, 설치 흐름·토큰 갱신을
  새로 만들어야 해 학기 범위를 넘는다. `docs/project/future-ideas.md` 4-8(GitHub 토큰 보안)의 후속으로 남긴다.
- **쓰기 기능을 쓸 때만 범위 추가(점진적 동의):** 사용자가 이미 `repo`에 동의한 상태라 얻는 것이 없다.

## 보안상 지켜야 할 것

- 토큰은 지금처럼 AES-256-GCM으로 암호화해 저장한다(`EncryptionService`).
- Issue 생성은 프로젝트 멤버 확인(`getRepositoryContext`) 뒤에만 한다. 요청자 본인의 토큰으로 만들기 때문에
  GitHub에 그 사용자 이름으로 기록되고, GitHub 권한이 없는 사용자는 우리 서버를 통해서도 만들 수 없다.
