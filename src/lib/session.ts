/**
 * 로그인한 사용자 정보를 브라우저 세션에 저장한다. 실제 인증(토큰 발급·검증)은
 * 팀원 A 담당이며 아직 확정 전이라, 지금은 로그인 응답으로 받은 사용자 정보만
 * 화면 표시와 로그인 여부 판단에 쓴다.
 *
 * sessionStorage를 쓰는 이유: 목업 DB(src/mocks/db.ts)가 새로고침 시 리셋되는 것과
 * 성격을 맞춘다. 탭을 닫으면 사라지고, 새로고침해서는 유지된다.
 */

const STORAGE_KEY = "gitvide.session.user";

export type SessionUser = {
  name: string;
  avatarUrl: string | null;
};

function isBrowser() {
  return typeof window !== "undefined";
}

export const session = {
  get(): SessionUser | null {
    if (!isBrowser()) return null;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SessionUser) : null;
    } catch {
      // sessionStorage 접근 불가(프라이빗 모드 등)나 깨진 JSON. 로그인 안 한 것으로 취급.
      return null;
    }
  },

  set(user: SessionUser) {
    if (!isBrowser()) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    } catch {
      // 저장 실패해도 화면은 계속 동작해야 하므로 조용히 무시한다.
    }
  },

  clear() {
    if (!isBrowser()) return;
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // no-op
    }
  },
};
