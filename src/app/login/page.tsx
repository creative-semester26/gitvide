import { GitBranch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm border-border bg-card">
        <CardContent className="flex flex-col items-center gap-6 pt-6 text-center">
          <div className="flex flex-col items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-lg font-bold text-primary-foreground">
              A
            </span>
            <h1 className="text-xl font-semibold text-foreground">
              AI Task Dashboard
            </h1>
            <p className="text-sm text-muted-foreground">
              GitHub 활동을 기반으로 Task를 자동 분해하고 진행률을 추적하세요
            </p>
          </div>

          <Button className="w-full gap-2 bg-primary text-primary-foreground hover:bg-primary/90">
            <GitBranch className="h-4 w-4" />
            GitHub로 로그인
          </Button>

          {/* 에러 상태 예시 (조건부 렌더링 시 노출) */}
          <p className="hidden w-full rounded-md border border-red-900/50 bg-red-950/30 px-3 py-2 text-xs text-red-400">
            로그인에 실패했습니다. 다시 시도해주세요.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
