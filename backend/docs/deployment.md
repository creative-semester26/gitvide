# 백엔드 배포 안내 (11회차 팀원 A)

팀원 B가 만든 Render 배포 구성(프론트 `/api/*` 같은 출처 프록시, lockfile 정리)에 이어, 백엔드 쪽 설정과
배포 DB 선택(Supabase 검토), 일일 작업용 크론을 정리한다. 프록시 자체 설명은 `frontend/.env.example`과
`docs/architecture.md`의 토큰 정책 절에 있다.

## 1. Render 웹 서비스 (backend)

| 항목 | 값 |
|---|---|
| Root Directory | `backend` |
| Build Command | `npm ci && npx prisma generate && npm run build` |
| Pre-Deploy Command | `npx prisma migrate deploy` (유료 플랜. 무료 플랜이면 Build Command 끝에 `&& npx prisma migrate deploy`) |
| Start Command | `npm run start:prod` |
| Health Check Path | `/` (`AppController`) |

`prisma migrate deploy`는 아직 적용하지 않은 마이그레이션만 순서대로 적용하고 스키마를 초기화하지 않는다.
`migrate dev`·`migrate reset`은 배포 DB에 쓰지 않는다.

### 환경변수

`.env.example`의 항목을 모두 넣는다. 배포에서 로컬과 달라지는 값만 적는다.

| 변수 | 배포 값 |
|---|---|
| `DATABASE_URL` | 아래 2절. Supabase면 Session pooler 주소 |
| `NODE_ENV` | `production` (쿠키 `Secure` 설정) |
| `FRONTEND_URL` | `https://<프론트>.onrender.com` (CORS·로그인 후 이동·Discord 요약의 대시보드 링크) |
| `AUTH_COOKIE_PATH` | `/api/auth` (프론트 프록시 배포) |
| `GITHUB_CALLBACK_URL` | `https://<프론트>.onrender.com/api/auth/github/callback` (OAuth App에도 같은 값) |
| `TOKEN_ENCRYPTION_KEY` | 로컬과 **다른** 새 키. 바꾸면 저장된 GitHub 토큰·Discord 웹훅을 복호화할 수 없어 재로그인·웹훅 재입력이 필요하다 |
| `CRON_SECRET` | 긴 임의 문자열 (`node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`) |
| `DAILY_JOB_HOUR` | 비워 두면 서울 9시 |

`PORT`는 Render가 넣어 주므로 설정하지 않는다.

## 2. 배포 DB: Supabase(PostgreSQL) 검토

**결론: 사용할 수 있다. 코드 변경 없이 `DATABASE_URL`만 바꾸면 된다.** 백엔드(NestJS · Prisma 5)는 그대로 둔다.

| 비교 | Render PostgreSQL (무료) | Supabase (무료) |
|---|---|---|
| 보관 기간 | 생성 후 30일이 지나면 만료 → 발표(12회차) 전에 DB가 사라질 위험 | 만료 없음. 1주일 동안 요청이 없으면 일시 정지(대시보드에서 재개) |
| 용량 | 1GB | 500MB (이 서비스 규모에 충분) |
| 관리 화면 | 없음(psql) | 테이블 편집기·SQL 편집기 — 시연 데이터 준비(B)에 편하다 |
| 백업 | 없음 | 무료 플랜은 자동 백업 없음 → 시연 전 `pg_dump` 한 번 |

학기 일정(12회차 발표)을 생각하면 **30일 만료가 없는 Supabase를 권장**한다.

### 연결 방법

1. Supabase 프로젝트 생성(리전 Northeast Asia (Seoul)) → Project Settings → Database → Connection string.
2. **Session pooler**(포트 5432) 주소를 `DATABASE_URL`에 넣는다. Render는 IPv4만 쓰는데 Direct connection은
   IPv6 전용이라 연결되지 않는다.
   ```
   postgresql://postgres.<ref>:<비밀번호>@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres?schema=public
   ```
3. Transaction pooler(6543)는 쓰지 않는다. Prisma 마이그레이션과 prepared statement가 깨진다
   (쓰려면 `?pgbouncer=true`와 마이그레이션용 `directUrl`을 따로 둬야 해 스키마를 바꿔야 한다).
4. 처음 한 번 `npx prisma migrate deploy`로 마이그레이션 7개를 적용한다.

로컬 확인: 2026-11-08 로컬 PostgreSQL 16에 빈 DB를 만들어 마이그레이션 7개를 `migrate deploy`로 적용했고,
`prisma migrate diff`로 스키마와 차이가 없음을 확인했다. Supabase도 PostgreSQL 15+라 같은 SQL이 그대로 돈다.

## 3. 일일 작업 크론

진행률 스냅샷과 Discord 일일 요약은 하루 한 번 돈다. 서버 안 타이머가 있지만 Render 무료 플랜은 15분 동안
요청이 없으면 서버를 재우므로, 밖에서 한 번 깨워 줘야 한다.

- 저장소의 `.github/workflows/daily-jobs.yml`이 매일 서울 9시 5분에 `POST /internal/daily-jobs`를 부른다.
- GitHub 저장소 Settings → Secrets and variables → Actions에 두 값을 넣으면 켜진다. 넣지 않으면 아무것도 하지 않는다.
  - `BACKEND_URL`: `https://<백엔드>.onrender.com`
  - `CRON_SECRET`: 백엔드 환경변수와 같은 값
- 잠든 서버가 깨어나는 데 시간이 걸리므로 워크플로는 최대 3번, 30초 간격으로 다시 시도한다.
- 같은 날 여러 번 불려도 스냅샷은 덮어쓰고 Discord 요약은 하루 한 번만 보낸다.

## 4. 시연 전 점검 (12회차용)

- [ ] `GET /` 응답, 로그인 → `/auth/callback` → `/users/me`
- [ ] 저장소 연결 → Issue/PR 조회 → 매핑 → 동기화 → 진행률 변화
- [ ] PR 본문에 `Task: <id>`를 넣은 PR로 동기화 → `GET /projects/:id/link-suggestions`에 추천이 생기고(매핑은 아직 없음), 수락하면 매핑이 만들어지는지
- [ ] 마이그레이션 `20261115120000_add_link_suggestions`가 배포 DB에 적용됐는지(`prisma migrate deploy`)
- [ ] Task에서 Issue 만들기 → GitHub에 생성·매핑 확인
- [ ] Discord "테스트 전송", 다음 날 아침 자동 요약
- [ ] `pg_dump`로 시연 데이터 백업
