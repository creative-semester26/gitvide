"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { authApi } from "@/lib/services/auth";

/**
 * 로그인하지 않은 상태로 보호된 화면에 들어오면 /login으로 돌려보낸다.
 * 로그인 여부의 기준은 모드마다 다르다(authApi.ensureSignedIn 참고).
 *
 * 서버 렌더와 하이드레이션 첫 렌더는 항상 "확인 중"(아무것도 그리지 않음)으로 시작한다.
 * 첫 렌더에서 sessionStorage나 메모리 토큰을 바로 읽으면 서버와 브라우저의 결과가 달라
 * 하이드레이션 오류가 난다. 확인이 끝나면 화면을 보여주거나 /login으로 보낸다.
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    authApi.ensureSignedIn().then((ok) => {
      if (cancelled) return;
      if (ok) setSignedIn(true);
      else router.replace("/login");
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (!signedIn) return null;

  return <>{children}</>;
}
