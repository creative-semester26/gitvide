import { useMemo, useSyncExternalStore } from "react";

/**
 * 로그인한 사용자 정보를 브라우저 세션에 저장한다. 목 API 모드에서는 이 값이 있는지로
 * 로그인 여부를 판단하고, 두 모드 모두 화면에 사용자 이름을 보여줄 때 쓴다.
 * 실제 API 모드의 로그인 여부는 Access 토큰으로 판단한다(authApi.ensureSignedIn).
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

function readRaw(): string | null {
  if (!isBrowser()) return null;
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    // sessionStorage 접근 불가(프라이빗 모드 등). 로그인 정보 없음으로 취급한다.
    return null;
  }
}

function parse(raw: string | null): SessionUser | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionUser;
  } catch {
    // 깨진 JSON. 로그인 정보 없음으로 취급한다.
    return null;
  }
}

export const session = {
  get(): SessionUser | null {
    return parse(readRaw());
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

// 같은 탭에서 sessionStorage를 바꿔도 storage 이벤트는 오지 않는다. 로그인은 다른 화면에서
// 저장한 뒤 이동해 오므로, 마운트 시점에 읽는 것으로 충분하다.
const subscribe = () => () => {};

/**
 * 화면 표시용 사용자 정보. 서버 렌더와 하이드레이션 첫 렌더에서는 null을 돌려주고,
 * 그다음 렌더에서 세션 값으로 바뀐다. 첫 렌더에서 바로 sessionStorage를 읽으면
 * 서버(값 없음)와 브라우저(값 있음)의 결과가 달라 하이드레이션 오류가 난다.
 * 스냅샷은 저장된 문자열이라 값이 같으면 다시 렌더링하지 않는다.
 */
export function useSessionUser(): SessionUser | null {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  return useMemo(() => parse(raw), [raw]);
}
