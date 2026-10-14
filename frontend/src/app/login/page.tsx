"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { GitBranch, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { describeApiError } from "@/lib/api-error-messages";
import { authApi } from "@/lib/services/auth";
import { session } from "@/lib/session";

export default function LoginPage() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin() {
    setError(null);
    setIsLoading(true);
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

          {error && (
            <p className="w-full rounded-md border border-red-900/50 bg-red-950/30 px-3 py-2 text-xs text-red-400">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
