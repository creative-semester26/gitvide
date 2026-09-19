"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiPost, ApiError } from "@/lib/api";

export function GithubSyncButton({ projectId }: { projectId: string }) {
  const [isSyncing, setIsSyncing] = useState(false);

  async function handleSync() {
    setIsSyncing(true);
    try {
      await apiPost<null>(`/api/projects/${projectId}/github/sync`);
      toast.success("GitHub 활동을 최신 상태로 동기화했어요");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "동기화에 실패했어요");
    } finally {
      setIsSyncing(false);
    }
  }

  return (
    <Button
      variant="outline"
      onClick={handleSync}
      disabled={isSyncing}
      className="gap-2 border-primary/40 text-primary hover:bg-accent hover:text-accent-foreground"
    >
      {isSyncing ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <RefreshCw className="h-4 w-4" />
      )}
      {isSyncing ? "동기화 중..." : "GitHub 동기화"}
    </Button>
  );
}
