# [3주차] 인증(GitHub 로그인) 연동 안내 — 팀원 B/C/D 전달용

작성: 팀원 A (구가영) · 대상: 팀원 B, C, D

GitHub OAuth 로그인 + JWT 발급/갱신까지 백엔드 구현이 끝났습니다. 각자 작업에 필요한 부분만
아래에서 확인하시면 됩니다.

- **팀원 D** → "로그인 화면 연동" + "에러 표시"
- **팀원 C** → "API 호출 규칙" (모든 Dashboard API에 공통 적용)
- **팀원 B** → "GitHub 토큰 사용" + "백엔드에서 로그인 사용자 꺼내기"

---

## 1. 공통 — API 응답 형식

모든 응답은 아래 두 형태 중 하나입니다. 실제 데이터는 항상 `data` 안에 들어갑니다.

```jsonc
// 성공
{ "success": true, "data": { ... }, "message": "요청 성공" }

// 실패
{ "success": false, "errorCode": "TOKEN_EXPIRED", "message": "토큰이 만료되었습니다." }
```

화면에 띄우는 문구는 `message`를 쓰고, 분기 처리는 **`errorCode`로** 해주세요. `message`는 문구가
다듬어지면서 바뀔 수 있습니다.

### 인증 관련 errorCode

| errorCode | 상황 | 프론트 처리 |
|---|---|---|
| `TOKEN_MISSING` | Authorization 헤더 없음 | 로그인 화면으로 |
| `TOKEN_EXPIRED` | Access 토큰 만료 또는 로그아웃된 세션 (6주차) | **`/auth/refresh` 호출 후 재시도** |
| `TOKEN_INVALID` | 토큰 위조/손상 | 로그인 화면으로 |
| `REFRESH_TOKEN_INVALID` | Refresh 쿠키 없음/무효 | 로그인 화면으로 |
| `OAUTH_STATE_MISMATCH` | 비정상 로그인 요청 | "다시 시도해 주세요" 안내 |
| `OAUTH_EXCHANGE_FAILED` | GitHub 인증 실패, 사용자가 동의 취소 | "로그인이 취소되었습니다" 안내 |

전체 에러 코드 목록은 [error-codes.md](error-codes.md)에 있습니다.

---

## 2. 로그인 흐름

```
[로그인 버튼] → GET {API}/auth/github
                  ↓ (백엔드가 GitHub으로 리다이렉트)
               GitHub 동의 화면
                  ↓
               GET {API}/auth/github/callback   ← 백엔드가 알아서 처리
                  ↓ Refresh 토큰을 httpOnly 쿠키로 심음
     성공 → {프론트}/auth/callback
     실패 → {프론트}/login?error={errorCode}
```

Access 토큰은 **URL에 실어 보내지 않습니다**(브라우저 히스토리에 남기 때문). 프론트가
`/auth/refresh`를 호출해 받아갑니다.

### 팀원 D — 로그인 화면에서 할 일

1. **"GitHub으로 로그인" 버튼**은 axios/fetch가 아니라 **페이지 이동**이어야 합니다.
   (GitHub 화면으로 리다이렉트되는 흐름이라 XHR로는 동작하지 않습니다)

   ```js
   window.location.href = `${API_BASE_URL}/auth/github`;
   ```

2. **`/login` 화면**에서 `?error=` 쿼리를 읽어 위 표의 문구를 띄워주세요.

3. **`/auth/callback` 라우트가 새로 필요합니다.** 로그인 성공 후 여기로 돌아옵니다.
   화면은 로딩 스피너면 충분하고, 아래 3번 처리만 해주면 됩니다.

### 팀원 C/D — `/auth/callback`에서 할 일

```js
// 로그인 직후 1회: 쿠키로 Access 토큰을 받아온다
const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
  method: 'POST',
  credentials: 'include', // ★ 이게 없으면 쿠키가 안 실려서 401
});
const { data } = await res.json();
setAccessToken(data.accessToken); // 메모리(전역 상태)에 보관
navigate('/dashboard');
```

---

## 3. API 호출 규칙 (팀원 C 주로 해당)

### 인증이 필요한 요청

```js
headers: { Authorization: `Bearer ${accessToken}` }
```

### Access 토큰은 30분짜리입니다

만료되면 `401` + `errorCode: "TOKEN_EXPIRED"`가 옵니다. 이때 `/auth/refresh`로 새 토큰을 받고
원래 요청을 재시도하면 됩니다. 매 요청마다 짜지 말고 **공통 인터셉터 한 곳**에 넣어주세요.

```js
// axios 예시
api.interceptors.response.use(null, async (error) => {
  const { status, data } = error.response ?? {};

  if (status === 401 && data?.errorCode === 'TOKEN_EXPIRED') {
    const res = await api.post('/auth/refresh'); // withCredentials: true 필요
    setAccessToken(res.data.data.accessToken);
    error.config.headers.Authorization = `Bearer ${res.data.data.accessToken}`;
    return api.request(error.config); // 재시도
  }

  if (status === 401) location.href = '/login'; // 그 외 401은 재로그인
  throw error;
});
```

> `axios.create({ baseURL, withCredentials: true })`로 만들어 주세요. Refresh 쿠키가 httpOnly라
> JS로 읽을 수 없고, `withCredentials` 없이는 전송되지 않습니다.

**Access 토큰을 localStorage에 저장하지 말아주세요.** 메모리(전역 상태)에 두고, 새로고침하면
`/auth/refresh`로 다시 받는 방식입니다. 쿠키가 14일 유효해서 재로그인은 필요 없습니다.

---

## 4. API 명세

| 메서드 | 경로 | 인증 | 설명 |
|---|---|---|---|
| GET | `/auth/github` | - | GitHub 인가 페이지로 리다이렉트 (302) |
| GET | `/auth/github/callback` | - | GitHub 콜백 전용. 프론트가 직접 부를 일 없음 |
| POST | `/auth/refresh` | 쿠키 | Access 토큰 재발급 |
| POST | `/auth/logout` | 쿠키 | 로그아웃 (세션 무효화, 6주차) |
| GET | `/users/me` | Bearer | 내 프로필 + GitHub 연동 상태 |

### POST /auth/refresh

- 요청 본문 없음. Refresh 쿠키만 필요 (`credentials: 'include'`)
- 성공 `200`

  ```json
  { "success": true, "data": { "accessToken": "eyJhbGci..." }, "message": "요청 성공" }
  ```

- 실패 `401` — `REFRESH_TOKEN_INVALID` 또는 `TOKEN_EXPIRED` → 로그인 화면으로

### POST /auth/logout (6주차)

- 요청 본문 없음. Refresh 쿠키만 필요 (`credentials: 'include'`). Access 토큰이 만료됐어도 호출할 수 있도록 인증 헤더는 요구하지 않습니다.
- 서버는 Refresh 토큰을 DB에서 지우고 세션 버전(`User.tokenVersion`)을 올립니다.
  - 이미 발급된 Access 토큰도 **만료 전에** `401 TOKEN_EXPIRED`로 거부됩니다. 재발급을 시도해도 Refresh 토큰이 지워졌으므로 `REFRESH_TOKEN_INVALID`가 나와 로그인 화면으로 가게 됩니다.
  - 한 사용자의 세션은 하나이므로, 다른 기기의 세션도 함께 끊깁니다.
- 쿠키가 없거나 이미 무효여도 실패로 보지 않습니다. 항상 `200`이고 Refresh 쿠키를 지웁니다.

  ```json
  { "success": true, "data": null, "message": "요청 성공" }
  ```

### GET /users/me

로그인한 사용자 정보입니다. 헤더에 이름·아바타를 띄우거나, 진입 시 세션이 살아있는지 확인하는 용도로
쓰시면 됩니다.

- 요청: `Authorization: Bearer {accessToken}`
- 성공 `200`

  ```json
  {
    "success": true,
    "data": {
      "id": "clxxxx...",
      "githubId": "12345",
      "githubLogin": "9ga0",
      "name": "구가영",
      "profileUrl": "https://avatars.githubusercontent.com/u/12345",
      "githubConnected": true,
      "createdAt": "2026-09-17T12:00:00.000Z"
    },
    "message": "요청 성공"
  }
  ```

- 실패 `401` `TOKEN_EXPIRED` → 재발급 후 재시도 / `404` `USER_NOT_FOUND` → 로그인 화면으로

> `profileUrl`은 아바타 이미지 주소, `githubConnected`는 GitHub 연동 여부입니다.
> GitHub 토큰 값 자체는 보안상 응답에 포함하지 않습니다.

---

## 5. 팀원 B — GitHub 토큰 사용법

로그인할 때 받은 **GitHub access token을 `User.accessToken` 컬럼에 저장**해 뒀습니다.
Repository/Issue/PR 조회할 때 이 값을 쓰시면 됩니다.

> ⚠️ **컬럼을 직접 읽으면 안 됩니다.** ERD의 TODO였던 암호화를 적용해서 `User.accessToken`에는
> 암호문이 들어 있습니다(AES-256-GCM). 평문은 아래 메서드로 꺼내주세요.
>
> ```ts
> const githubToken = await this.usersService.getGithubAccessToken(userId);
> ```
>
> `UsersModule`을 import하면 `UsersService`를 주입받을 수 있습니다. 이전에 "인터페이스는 안
> 바꾸겠다"고 말씀드렸는데, 복호화 지점을 한 곳으로 모으는 편이 안전해서 메서드를 하나
> 두는 쪽으로 바꿨습니다. 호출부는 이 한 줄이면 됩니다.

- **scope**: `read:user repo` — 비공개 저장소의 Issue/PR까지 조회 가능합니다. 더 필요한 권한이
  있으면 알려주세요 (`auth.service.ts`의 `GITHUB_SCOPE` 한 줄입니다). scope를 바꾸면 기존
  사용자는 다시 로그인해야 반영됩니다.
- **갱신 시점**: 재로그인할 때마다 최신 토큰으로 덮어씁니다.
- **암호화 키**(`TOKEN_ENCRYPTION_KEY`)는 각자 `.env`에 넣습니다. 키가 바뀌면 기존에 저장된
  토큰은 복호화되지 않으므로 다시 로그인하면 됩니다.

### 백엔드에서 로그인한 사용자 꺼내기

```ts
@Controller('repositories')
export class RepositoriesController {
  @Get()
  @UseGuards(JwtAuthGuard)                       // 토큰 검증
  findAll(@CurrentUser() user: AuthenticatedUser) {
    // user.userId, user.githubId
  }
}
```

- 해당 모듈에 `imports: [TokenModule]` 추가해주세요 (`src/auth/token.module.ts`에서 `JwtAuthGuard`를
  export합니다. `AuthModule`이 아니라 `TokenModule`인 이유는 순환 참조를 피하기 위해서입니다)
- `@CurrentUser()`는 `src/common/decorators/current-user.decorator.ts`
- 토큰에서 바로 복원하므로 DB 조회가 없습니다. User 레코드 전체가 필요하면
  `UsersService.findById(user.userId)`를 쓰세요

---

## 6. 로컬 실행

```bash
cd backend
npm install
docker compose up -d     # PostgreSQL 기동 (따로 설치할 필요 없습니다)
cp .env.example .env     # 값 채우기 (GitHub OAuth 정보는 따로 공유드립니다)
npx prisma migrate dev   # 마이그레이션 적용
npm run start:dev        # http://localhost:3000
```

`.env`의 `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`는 각자 아래 명령으로 만들어 넣으시면 됩니다.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

- 프론트엔드 주소는 `.env`의 `FRONTEND_URL` 기준 **`http://localhost:5173`** 으로 잡아뒀습니다.
  다른 포트 쓰시면 알려주세요 (CORS와 리다이렉트 주소가 이 값을 따릅니다).
- GitHub OAuth App의 callback URL은 `http://localhost:3000/auth/github/callback` 입니다.

---

## 7. 확인 부탁드릴 것

1. **팀원 C/D** — 프론트 개발 서버 포트가 5173이 맞나요? 다르면 맞추겠습니다.
2. **팀원 C/D** — `User.profileUrl`에 GitHub **프로필 이미지 주소**(`avatar_url`)를 넣어뒀습니다.
   팀원 카드에 아바타를 띄우는 용도로 이해했는데, 프로필 **페이지 링크**가 필요하면 말씀해주세요.
3. **팀원 D** — `/auth/callback`, `/login` 라우트 이름을 이대로 쓰면 될까요? 바꾸려면 백엔드
   리다이렉트 주소만 고치면 됩니다.
4. **팀원 B** — `read:user repo` 외에 필요한 GitHub 권한이 있는지 확인 부탁드립니다.

---

## 8. 아직 안 된 것

- ~~로그아웃 / 세션 무효화~~ — 6주차에 `POST /auth/logout`으로 구현 (4절 참고)
- 프로필 수정 API — 필요하면 말씀해주세요. GitHub 정보를 그대로 쓰는 구조라 당장은 안 넣었습니다
- 배포 환경 쿠키 설정 — 지금은 로컬(localhost) 기준입니다. 프론트/백엔드 도메인이 달라지면
  쿠키를 `SameSite=None; Secure`로 바꿔야 합니다
