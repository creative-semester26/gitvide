"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { describeApiError } from "@/lib/api-error-messages";
import { formatRelativeTime } from "@/lib/format-time";
import { githubApi, type SyncResult } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";

/** 다른 팀원의 동기화가 끝났는지 확인하는 간격과 최대 횟수(약 30초). */
export const SYNC_WAIT_INTERVAL_MS = 2000;
export const SYNC_WAIT_MAX_TRIES = 15;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function syncedMessage(result: SyncResult) {
  const parts = [
    result.updatedTaskCount > 0
      ? `Task ${result.updatedTaskCount}건이 완료로 바뀌었어요`
      : "변경된 Task는 없어요",
  ];
  // 추천은 수락해야 매핑이 된다(11회차 팀원 A). 어디서 확인하는지 함께 알린다.
  if (result.suggestedCount) {
    parts.push(`새 매핑 추천 ${result.suggestedCount}건은 Issue/PR 화면에서 확인해 주세요`);
  }
  return `동기화 완료 — ${parts.join(" · ")}`;
}

export function GithubSyncButton({
  projectId,
  lastSyncedAt,
  onSynced,
}: {
  projectId: string;
  /** 프로젝트 응답의 마지막 동기화 시각. 누가 언제 했든 같은 값이 보인다. 한 번도 안 했으면 null */
  lastSyncedAt: string | null | undefined;
  /** 동기화로 Task 상태가 바뀌므로 화면 데이터를 다시 불러올 기회를 준다. */
  onSynced?: () => void | Promise<void>;
}) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [waitingOther, setWaitingOther] = useState(false);
  // 동기화 직후에는 프로젝트를 다시 불러오기 전에도 새 시각을 보여준다.
  const [justSyncedAt, setJustSyncedAt] = useState<string | null>(null);
  const shownAt = [justSyncedAt, lastSyncedAt]
    .filter((v): v is string => !!v)
    .sort()
    .at(-1);

  /**
   * 409 SYNC_IN_PROGRESS: 같은 프로젝트를 다른 팀원이 동기화하는 중이다. 실패로 띄우지 않고,
   * 프로젝트의 lastSyncedAt이 바뀔 때까지 기다렸다가 결과를 다시 불러온다(docs/api/error-codes.md).
   */
  async function waitForOtherSync(before: string | null | undefined) {
    setWaitingOther(true);
    for (let i = 0; i < SYNC_WAIT_MAX_TRIES; i++) {
      await wait(SYNC_WAIT_INTERVAL_MS);
      const project = await projectApi.get(projectId).catch(() => null);
      if (project?.lastSyncedAt && project.lastSyncedAt !== before) {
        setJustSyncedAt(project.lastSyncedAt);
        toast.success("다른 팀원의 동기화가 끝나 최신 결과를 불러왔어요");
        await onSynced?.();
        return;
      }
    }
    toast.info("동기화가 오래 걸리고 있어요. 잠시 후 다시 눌러 주세요");
  }

  async function handleSync() {
    setIsSyncing(true);
    try {
      const result = await githubApi.sync(projectId);
      setJustSyncedAt(result.syncedAt);
      toast.success(syncedMessage(result));
      await onSynced?.();
    } catch (err) {
      if (err instanceof ApiError && err.is("SYNC_IN_PROGRESS")) {
        await waitForOtherSync(shownAt);
      } else {
        toast.error(describeApiError(err, "동기화에 실패했어요"));
      }
    } finally {
      setIsSyncing(false);
      setWaitingOther(false);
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
        {waitingOther
          ? "다른 팀원이 동기화 중..."
          : isSyncing
            ? "동기화 중..."
            : "GitHub 동기화"}
      </Button>
      {/* 화면 낭독기에는 갱신된 시각을 조용히 알린다. */}
      <span className="text-xs text-muted-foreground" aria-live="polite">
        {shownAt ? (
          <>
            마지막 동기화{" "}
            <time dateTime={shownAt} title={new Date(shownAt).toLocaleString("ko-KR")}>
              {formatRelativeTime(shownAt)}
            </time>
          </>
        ) : (
          "아직 동기화하지 않았어요"
        )}
      </span>
    </div>
  );
}
