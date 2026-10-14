"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import { authApi } from "@/lib/services/auth";
import { session } from "@/lib/session";

/**
 * 백엔드 OAuth 콜백(GET /auth/github/callback)이 Refresh 쿠키를 심은 뒤 돌려보내는 화면.
 * Access 토큰은 URL에 싣지 않는 설계(팀원 A)라, 여기서 /auth/refresh로 처음 받아 온다.
 * 이어서 /users/me로 사용자 정보를 받아 세션에 저장한다. 세션이 없으면 /projects의 로그인 가드가
 * 다시 /login으로 돌려보내므로(5주차 실서버 확인에서 발견), 이 단계까지 끝나야 이동한다.
 * 실패하면 백엔드가 리다이렉트할 때와 같은 형식(/login?error=코드)으로 로그인 화면에 넘긴다.
 */
export default function AuthCallbackPage() {
  const router = useRouter();

  useEffect(() => {
    // 개발 모드에서는 effect가 두 번 실행되지만, 재발급은 진행 중인 Promise를 공유하므로
    // 한 번만 나간다(두 번 나가면 회전된 Refresh 토큰 때문에 두 번째가 실패한다).
    authApi
      .refresh()
      .then(() => authApi.me())
      .then((user) => {
        session.set({ name: user.name, avatarUrl: user.profileUrl });
        router.replace("/projects");
      })
      .catch((err) => {
        const code = err instanceof ApiError && err.code ? err.code : "UNAUTHORIZED";
        router.replace(`/login?error=${encodeURIComponent(code)}`);
      });
  }, [router]);

  return (
    <div className="flex min-h-screen flex-1 items-center justify-center gap-2 bg-background text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      로그인 정보를 확인하는 중...
    </div>
  );
}
