"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { session } from "@/lib/session";

/**
 * 로그인하지 않은 상태로 보호된 화면에 들어오면 /login으로 돌려보낸다.
 * 실제 인증(토큰 검증)은 팀원 A 담당이며, 지금은 세션 스토리지에 로그인
 * 사용자 정보가 있는지만 클라이언트에서 확인하는 목업 수준의 가드다.
 *
 * 세션은 브라우저에만 있는 외부 값이라 useSyncExternalStore로 읽는다. 서버 렌더와
 * 하이드레이션 중에는 "아직 모름"(null)으로 두어 서버 HTML과 어긋나지 않게 하고
 * (useState 초기값으로 읽으면 서버는 null, 클라이언트는 화면을 그려 hydration 오류가 난다),
 * 하이드레이션 직후 실제 값으로 다시 그린다. 리다이렉트는 렌더 이후 effect에서 수행하고,
 * 그동안은 자식을 렌더링하지 않아 로그인 안 된 화면이 잠깐이라도 깜빡여 보이지 않게 한다.
 */
// 세션은 로그인·로그아웃 때 화면 이동과 함께 바뀌므로 변경을 구독할 필요가 없다.
const subscribe = () => () => {};
const readSession = () => !!session.get();
const readOnServer = () => null;

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const isLoggedIn = useSyncExternalStore(subscribe, readSession, readOnServer);

  useEffect(() => {
    if (isLoggedIn === false) router.replace("/login");
  }, [isLoggedIn, router]);

  if (!isLoggedIn) return null;

  return <>{children}</>;
}
