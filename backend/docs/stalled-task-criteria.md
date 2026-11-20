# 정체 Task 판정 기준

9회차 B 항목 "정체 Task 판정 기준 정의"의 결과다(11회차에 작성). 판정 함수는 팀원 A가 11회차에 만든
`src/discord/stalled-tasks.ts`의 `findStalledTasks()`를 그대로 쓴다. 이 문서는 그 함수가 무엇을 정체로 보는지,
어떤 데이터를 "활동"으로 보는지, 그리고 알려진 한계를 정리한다.

PRD 원문(`docs/project/prd.md` "정체 Task 표시"): "진행 중인데 연결된 PR이 N일 동안 업데이트되지 않았거나,
연결된 Issue / PR이 아예 없는 Task".

## 1. 기준

| 항목 | 기준 | 위치 |
|---|---|---|
| 대상 | `status = IN_PROGRESS`인 **리프** Task. 하위 Task가 있는 Task는 진행률 규칙과 같이 세지 않는다 | `findStalledTasks` |
| `NO_LINK` | 연결된 Issue/PR이 하나도 없으면 일수와 상관없이 정체 | 같음 |
| `NO_RECENT_UPDATE` | 연결이 있고, 마지막 활동 이후 **3일 이상**(`STALLED_AFTER_DAYS = 3`) 지남 | 같음 |
| 마지막 활동 | `max(Task.updatedAt, 각 연결 항목의 활동 시각)` | 같음 |
| 연결 항목의 활동 시각 | `max(GithubLink.createdAt, GithubLink.githubUpdatedAt)`. `githubUpdatedAt`이 없으면 `createdAt` | `linkActivityAt` |
| 일수 | `floor((지금 − 마지막 활동) / 24시간)` | 같음 |
| 정렬 | 오래 멈춘 것부터 | 같음 |

- 정확히 72시간이 지나면 정체이고, 1ms라도 모자라면 아니다(`stalled-tasks.spec.ts`).
- 연결한 시각도 활동으로 본다. 오래된 Issue를 오늘 연결한 Task가 곧바로 "30일째 업데이트 없음"으로 나오지 않게 하려는 것이며,
  `GithubLink.updatedAt`을 쓰던 기존 동작(연결하면 그 시각이 활동)과도 같다.
- 3일 임계값, `NO_LINK`의 즉시 판정, 판정 대상은 A의 임시 기준을 그대로 유지했다. 바꿀지는 아래 5절의 협의 항목이다.

## 2. 활동으로 보는 것과 보지 않는 것

| 데이터 | 활동으로 보는가 | 이유 |
|---|---|---|
| `Task.updatedAt` | 예 | 상태·제목·담당자·상위 변경. 동기화는 DONE이 되는 Task 외에는 바꾸지 않는다 |
| `GithubLink.createdAt` | 예 | 매핑 등록(수동·자동·Issue 생성·레포 초안 저장) |
| `GithubLink.githubUpdatedAt` | 예 | GitHub Issue/PR의 `updated_at`. 댓글·커밋 push·리뷰·라벨·상태 변경 등 |
| `GithubLink.updatedAt` | **아니오** | 동기화가 `lastSyncedAt`을 쓸 때마다 Prisma `@updatedAt`으로 바뀐다(F1) |
| `GithubLink.lastSyncedAt` | 아니오 | 동기화한 시각일 뿐 활동이 아니다 |

## 3. F1: 동기화만 해도 정체에서 빠지던 문제 (11회차 수정)

**원인.** 동기화(`syncs.service.ts`)는 상태를 확인한 모든 매핑에 `updateMany({ state, lastSyncedAt })`를 쓴다. Prisma Client는
`updateMany`에도 `@updatedAt` 컬럼을 넣는다. 그래서 GitHub 상태가 그대로여도 `GithubLink.updatedAt`이 동기화 시각으로 바뀌었고,
이 값을 활동으로 쓰던 판정에서 Task가 정체 목록에서 빠졌다. 3일 안에 한 번이라도 동기화하는 팀에서는 연결된 Task가
`NO_RECENT_UPDATE`로 잡히지 않았다.

**재현 (일회용 PostgreSQL 16, Prisma 5.22.0, 수정 전).** 진행 중 리프 Task 2개에 OPEN Issue를 하나씩 연결하고, Task·매핑을 5일 전으로
맞춘 뒤 실제 `SyncsService.sync()`를 GitHub만 가짜로 바꿔 실행했다.

```sql
-- Prisma가 보낸 SQL
UPDATE "public"."GithubLink" SET "state" = $1, "lastSyncedAt" = $2, "updatedAt" = $3 WHERE "id" IN ($4)
```

| | GitHub 상태 그대로인 #1 | 대조군 #2 (조회 불가 → 동기화가 쓰지 않음) |
|---|---|---|
| 동기화 후 `updatedAt` | 동기화 시각으로 바뀜 | 그대로 |
| 동기화 후 판정 | 정체 목록에서 빠짐 | `NO_RECENT_UPDATE` 5일 유지 |

**수정.**
1. `GithubLink.githubUpdatedAt DateTime?` 컬럼 추가(마이그레이션 `20261115041426_add_github_link_github_updated_at`, 기존 행은 NULL).
2. 동기화가 이미 받던 단건 조회 응답(`GithubService.getRepositoryItemStatus`)과 자동 매핑용 PR 목록 응답에서 `updated_at`을
   읽어 저장한다. GitHub 호출은 늘지 않는다.
   - 저장값과 다를 때만 쓴다. GitHub 활동이 없으면 갱신 쿼리는 기존처럼 상태별 한 번이다.
   - GitHub가 값을 주지 않으면(null) 저장값을 지우지 않는다. 조회할 수 없는 항목(GITHUB_ITEM_NOT_FOUND)은 기존처럼 건드리지 않는다.
3. Discord 요약(`discord.service.ts`)이 `updatedAt` 대신 `linkActivityAt(createdAt, githubUpdatedAt)`을 넘긴다.
   `findStalledTasks()`의 입력·반환 형식과 Discord 메시지 형식은 그대로다.
4. `lastSyncedAt`(동기화 시각)과 `updatedAt`(행 변경 시각)의 역할은 바꾸지 않았다.

**수정 후 재검증.** 같은 시나리오에서 동기화를 반복해도 #1이 `NO_RECENT_UPDATE`로 남고, GitHub `updated_at`이 최근으로 바뀐 뒤
동기화하면 정체에서 빠지는 것을 일회용 DB에서 확인했다(검증 절차는 6절).

## 4. 알려진 한계

1. **GitHub 활동은 마지막 수동 동기화 시점까지만 반영된다.** 일일 작업(Discord 자동 전송)은 동기화를 하지 않는다. 요청한 사용자의
   GitHub 토큰이 없기 때문이다. 동기화하지 않은 동안의 GitHub 활동은 보이지 않으므로, 그 사이에는 정체를 실제보다 **많이** 보고할 수 있다
   (안전한 쪽). 정확한 요약을 원하면 요약 전에 동기화 버튼을 누른다.
2. **배포 직후 기존 매핑은 `githubUpdatedAt`이 NULL**이고, 다음 동기화 전까지 연결 시각(`createdAt`)으로 판정한다. 오래전에 연결한
   매핑은 실제 GitHub 활동이 있어도 정체로 나올 수 있으므로, 배포 후 프로젝트마다 한 번 동기화한다. 배포 후 첫 동기화는 모든 매핑의
   값을 처음 채우므로 갱신 쿼리가 매핑 수만큼 나간다(이후에는 값이 바뀐 매핑만).
3. **GitHub `updated_at`은 사람의 작업만 뜻하지 않는다.** 라벨·봇 댓글·다른 Issue에서의 참조도 바꾼다. 이 경우 정체를 실제보다 적게 본다.
4. **`Task.updatedAt`은 제목·담당자 수정에도 바뀐다.** "진행 중이 된 시각"은 따로 저장하지 않는다(F2, 이번 범위 밖).
5. **`NO_LINK`에는 유예 기간이 없다.** 방금 진행 중으로 바꾼 Task도 다음 요약에 나온다(F3, 기존 기준 유지).
6. **연결 항목의 상태·유형을 구분하지 않는다.** 이미 닫힌 Issue의 활동도 활동으로 센다. 연결이 모두 끝나면 동기화가 Task를 DONE으로
   올려 대상에서 빠지므로, 일부만 끝난 경우에만 해당한다(F4).
7. Dashboard에는 아직 정체 Task 표시가 없다(9회차 C). 같은 기준을 쓰려면 서버가 `findStalledTasks()` 결과를 내려주는 방식이 필요하며,
   응답 형식은 팀원 C와 정한다.

## 5. 협의가 필요한 것

- N(3일) 값, `NO_LINK` 유예 기간, 닫힌 연결을 셀지(F3·F4): 팀 결정. 화면에 보이는 결과라 C·D 의견도 받는다.
- Discord 자동 전송 전에 동기화를 돌릴지(한계 1): 일일 작업에는 사용자 토큰이 없어 별도 설계가 필요하다(A).
- Dashboard용 정체 Task 응답(한계 7): C와 협의.

## 6. 테스트와 검증 방법

| 파일 | 확인하는 것 |
|---|---|
| `src/discord/stalled-tasks.spec.ts` | 3일 경계(정확히 72시간·1ms 모자람), 가장 늦은 시각 사용, NO_LINK, 대상 제외, `linkActivityAt` 규칙, F1 회귀(동기화만 하면 정체 유지, GitHub 활동이 생기면 해제, NULL이면 `createdAt`) |
| `src/discord/discord.spec.ts` | 기존 판정·메시지 테스트 + `buildContent`가 `createdAt`·`githubUpdatedAt`만 조회하고 요약에 반영하는지 |
| `src/syncs/syncs.service.spec.ts` | `githubUpdatedAt` 저장, 반복 동기화 시 값·쿼리 수 유지, 바뀐 매핑만 따로 갱신, null이면 보존, 자동 매핑 PR 저장, 기존 완료 규칙 |
| `src/github/github.service.spec.ts` | Issue·PR 단건 응답의 `updated_at` 추출, 없거나 잘못된 값은 null, `getRepositoryItemState` 반환값 호환 |

**DB 검증(개발 DB가 아니라 일회용 컨테이너).**

```bash
docker run -d --rm --name f1-verify-db -e POSTGRES_PASSWORD=verify -e POSTGRES_DB=f1verify \
  -p 127.0.0.1:55432:5432 postgres:16-alpine
export DATABASE_URL="postgresql://postgres:verify@127.0.0.1:55432/f1verify?schema=public"
npx prisma migrate status   # 대상이 127.0.0.1:55432 / f1verify인지 먼저 확인
npx prisma migrate deploy
# 실제 SyncsService에 가짜 GitHub(상태·updated_at 고정)를 넣어 동기화를 반복하고 findStalledTasks 결과를 비교한다
docker stop f1-verify-db    # --rm이라 컨테이너와 데이터가 함께 지워진다
```
