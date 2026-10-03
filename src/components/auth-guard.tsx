"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { session } from "@/lib/session";

/**
 * 로그인하지 않은 상태로 보호된 화면에 들어오면 /login으로 돌려보낸다.
 * 실제 인증(토큰 검증)은 팀원 A 담당이며, 지금은 세션 스토리지에 로그인
 * 사용자 정보가 있는지만 클라이언트에서 확인하는 목업 수준의 가드다.
 *
 * 로그인 여부는 렌더링 중에 한 번만 읽어 초기 상태로 쓴다(세션은 이 컴포넌트가
 * 바꾸지 않는 외부 값이라 effect로 동기화할 대상이 아니다). 리다이렉트는
 * 렌더 이후 effect에서 수행하고, 그동안은 자식을 렌더링하지 않아 로그인 안 된
 * 화면이 잠깐이라도 깜빡여 보이지 않게 한다.
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [isLoggedIn] = useState(() => !!session.get());

  useEffect(() => {
    if (!isLoggedIn) router.replace("/login");
  }, [isLoggedIn, router]);

  if (!isLoggedIn) return null;

  return <>{children}</>;
}
