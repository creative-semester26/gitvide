"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { GitBranch, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usesMockApi } from "@/lib/api";
import { API_ERROR_MESSAGES, describeApiError } from "@/lib/api-error-messages";
import { authApi } from "@/lib/services/auth";
import { session } from "@/lib/session";

const noopSubscribe = () => () => {};

/**
 * 백엔드 OAuth 콜백이 실패하면 /login?error=<errorCode>로 돌려보낸다(팀원 A). 서버 렌더에는
 * 주소가 없으므로 하이드레이션 뒤에 읽는다(첫 렌더는 null).
 */
function useOAuthError(): string | null {
  const code = useSyncExternalStore(
    noopSubscribe,
    () => new URLSearchParams(window.location.search).get("error"),
    () => null
  );
  if (!code) return null;
  return API_ERROR_MESSAGES[code] ?? "GitHub 로그인에 실패했어요. 다시 시도해주세요";
}

export default function LoginPage() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const oauthError = useOAuthError();
  const shownError = error ?? (isLoading ? null : oauthError);

  async function handleLogin() {
    setError(null);
    setIsLoading(true);
    // 실제 API 모드는 백엔드 /auth/github로 페이지를 이동한다. 로그인이 끝나면 백엔드가
    // Refresh 쿠키를 심고 /auth/callback으로 돌려보낸다. 목업용 POST /auth/login은 서버에 없다
    // (8주차 실서버 확인에서 "Cannot POST /auth/login"으로 발견).
    if (!usesMockApi) {
      authApi.redirectToGithubLogin();
      return;
    }
    try {
      const { user } = await authApi.login();
      session.set(user);
      router.push("/projects");
    } catch (err) {
      setError(describeApiError(err, "로그인에 실패했습니다. 다시 시도해주세요."));
      setIsLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm border-border bg-card">
        <CardContent className="flex flex-col items-center gap-6 pt-6 text-center">
          <div className="flex flex-col items-center gap-3">
            <Image
              src="/logo.png"
              alt="GitVide"
              width={56}
              height={56}
              className="rounded-xl"
            />
            <h1 className="text-heading-page font-semibold text-foreground">
              GitVide
            </h1>
            <p className="text-sm text-muted-foreground">
              GitHub 활동을 기반으로 Task를 자동 분해하고 진행률을 추적하세요
            </p>
          </div>

          <Button
            onClick={handleLogin}
            disabled={isLoading}
            className="w-full gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <GitBranch className="h-4 w-4" />
            )}
            {isLoading ? "로그인 중..." : "GitHub로 로그인"}
          </Button>

          {shownError && (
            <p className="w-full rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {shownError}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
