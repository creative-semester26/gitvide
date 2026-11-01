/**
 * 배포용 동일 출처 프록시 설정. next.config.ts가 빌드할 때 읽는다.
 *
 * 프론트와 백엔드를 서로 다른 onrender.com 주소에 올리면 두 주소가 다른 사이트라서,
 * 백엔드가 심은 Refresh 쿠키(SameSite=Lax)가 교차 사이트 fetch(/auth/refresh)에 실리지 않는다.
 * 그래서 브라우저는 프론트 주소의 /api/*로만 요청하고, Next 서버가 이를 백엔드로 전달한다.
 *   - 프론트: NEXT_PUBLIC_API_BASE_URL=/api, BACKEND_ORIGIN=https://<백엔드>.onrender.com
 *   - 백엔드: AUTH_COOKIE_PATH=/api/auth, GITHUB_CALLBACK_URL=https://<프론트>/api/auth/github/callback
 *
 * next.config.ts에서 불러 쓰므로 @/ 별칭이나 브라우저 전용 코드를 넣지 않는다.
 */

/**
 * 프록시가 백엔드 응답을 기다리는 최대 시간. Next 기본값(30초)이면 Render Free 백엔드가
 * 잠에서 깨는 시간(수십 초)이나 AI Task 분해 응답 시간을 넘겨 500(Failed to proxy)이 난다.
 */
export const API_PROXY_TIMEOUT_MS = 120_000;

/** 프론트에서 백엔드로 넘길 경로. 서비스 계층이 쓰는 목 API 기준 경로(/api/...)와 같다. */
export const API_PROXY_PREFIX = "/api";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * BACKEND_ORIGIN을 검증해 출처(scheme://host[:port])만 돌려준다.
 * 백엔드는 전역 prefix가 없으므로 경로가 붙은 값(예: .../api)은 실수로 보고 막는다.
 * Access 토큰·Refresh 쿠키가 Next 서버→백엔드 구간을 지나므로 로컬이 아니면 https만 허용한다.
 */
export function normalizeBackendOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`BACKEND_ORIGIN이 올바른 URL이 아닙니다: "${value}"`);
  }

  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new Error(
      `BACKEND_ORIGIN에는 경로·쿼리 없이 출처만 넣습니다(예: https://gitvide-api.onrender.com): "${value}"`
    );
  }
  const isLocal = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) {
    throw new Error(`BACKEND_ORIGIN은 https여야 합니다(localhost만 http 허용): "${value}"`);
  }
  return url.origin;
}

/** BACKEND_ORIGIN이 있을 때만 /api/*를 백엔드 /*로 전달한다. 없으면 지금처럼 프록시를 쓰지 않는다. */
export function apiProxyRewrites(backendOrigin: string | undefined) {
  if (!backendOrigin) return [];
  const origin = normalizeBackendOrigin(backendOrigin);
  return [{ source: `${API_PROXY_PREFIX}/:path*`, destination: `${origin}/:path*` }];
}

/**
 * NEXT_PUBLIC_API_BASE_URL은 비우거나(MSW), /api(프록시), http(s) 주소(백엔드 직접 연결) 중 하나여야 한다.
 * Windows Git Bash에서 `NEXT_PUBLIC_API_BASE_URL=/api npm run build`처럼 넘기면 값이
 * `C:/Program Files/Git/api`로 바뀌어 모든 요청 주소가 깨지므로, 그 밖의 값은 빌드 단계에서 막는다.
 * /api면 프록시가 반드시 있어야 한다. 없으면 모든 API 요청이 Next 서버의 없는 경로로 가서 404가 난다.
 */
export function assertApiProxyConfig(apiBaseUrl: string | undefined, backendOrigin: string | undefined) {
  if (!apiBaseUrl || /^https?:\/\//.test(apiBaseUrl)) return;
  if (!apiBaseUrl.startsWith("/")) {
    throw new Error(
      `NEXT_PUBLIC_API_BASE_URL은 비우거나 ${API_PROXY_PREFIX} 또는 http(s) 주소여야 합니다: "${apiBaseUrl}" ` +
        "(Windows Git Bash에서 /api를 직접 넘기면 경로로 바뀝니다. MSYS_NO_PATHCONV=1을 붙이거나 .env.local에 적으세요)"
    );
  }
  if (apiBaseUrl.replace(/\/$/, "") !== API_PROXY_PREFIX) {
    throw new Error(
      `NEXT_PUBLIC_API_BASE_URL을 상대 경로로 쓸 때는 "${API_PROXY_PREFIX}"만 지원합니다: "${apiBaseUrl}"`
    );
  }
  if (!backendOrigin) {
    throw new Error(
      `NEXT_PUBLIC_API_BASE_URL=${API_PROXY_PREFIX}이면 BACKEND_ORIGIN(백엔드 주소)도 설정해야 합니다.`
    );
  }
}
