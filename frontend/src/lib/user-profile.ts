import { useEffect, useState } from "react";
import { authApi, type UserProfile } from "@/lib/services/auth";

/**
 * 로그인한 사용자의 프로필(GET /users/me)을 화면에서 쓰기 위한 훅.
 * GNB 계정 메뉴와 GitHub 연결 화면이 함께 쓰므로, 한 번 받은 응답을 모듈에 보관해 다시 요청하지 않는다.
 * 로그아웃하면 resetUserProfile()로 비워 다음 사용자의 값이 섞이지 않게 한다.
 */
let cached: Promise<UserProfile> | null = null;

function loadUserProfile() {
  cached ??= authApi.me().catch((err: unknown) => {
    // 실패한 응답은 보관하지 않는다. 다음에 화면을 열 때 다시 시도한다.
    cached = null;
    throw err;
  });
  return cached;
}

export function resetUserProfile() {
  cached = null;
}

/**
 * GitHub 계정 연동 여부. 받아오는 중이면 undefined, 받아오지 못하면 null이다.
 * 첫 렌더는 항상 undefined라 서버 렌더 결과와 같다.
 */
export type GithubConnection = boolean | null | undefined;

export function useGithubConnected(): GithubConnection {
  const [connected, setConnected] = useState<GithubConnection>(undefined);

  useEffect(() => {
    let cancelled = false;
    loadUserProfile()
      .then((profile) => {
        if (!cancelled) setConnected(profile.githubConnected);
      })
      .catch(() => {
        // 표시용 정보라 실패해도 화면은 그대로 두고 문구만 바꾼다.
        if (!cancelled) setConnected(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return connected;
}

/** 연동 여부를 사용자에게 보여줄 문구. */
export function githubConnectionLabel(connected: GithubConnection): string {
  if (connected === undefined) return "GitHub 연동 상태 확인 중";
  if (connected === null) return "GitHub 연동 상태를 확인하지 못했어요";
  return connected ? "GitHub 계정 연동됨" : "GitHub 연동이 끊겼어요 · 다시 로그인해 주세요";
}
