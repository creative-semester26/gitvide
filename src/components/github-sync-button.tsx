"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { describeApiError } from "@/lib/api-error-messages";
import { formatRelativeTime } from "@/lib/format-time";
import { githubApi } from "@/lib/services/github";

export function GithubSyncButton({
  projectId,
  onSynced,
}: {
  projectId: string;
  /** 동기화로 Task 상태가 바뀌므로 화면 데이터를 다시 불러올 기회를 준다. */
  onSynced?: () => void | Promise<void>;
}) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);

  async function handleSync() {
    setIsSyncing(true);
    try {
      // 응답의 syncedAt·updatedTaskCount는 팀원 B의 명세(⑤)에 포함된 값이다.
      const result = await githubApi.sync(projectId);
      setSyncedAt(result.syncedAt);
      toast.success(
        result.updatedTaskCount > 0
          ? `동기화 완료 — Task ${result.updatedTaskCount}건이 갱신됐어요`
          : "동기화 완료 — 변경된 Task는 없어요"
      );
      await onSynced?.();
    } catch (err) {
      toast.error(describeApiError(err, "동기화에 실패했어요"));
    } finally {
      setIsSyncing(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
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
      {syncedAt && (
        <span className="text-xs text-muted-foreground">
          마지막 동기화 {formatRelativeTime(syncedAt)}
        </span>
      )}
    </div>
  );
}
