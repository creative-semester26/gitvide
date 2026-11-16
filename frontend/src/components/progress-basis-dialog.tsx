"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TaskStatusBadge } from "@/components/status-badge";
import type { Task, TaskStatus } from "@/lib/domains/task";
import { collectProgressBasis } from "@/lib/task-tree";

/**
 * 진행률 근거 보기(9회차 C). "왜 이 숫자인지"를 Task 단위로 보여준다.
 * 전체 진행률·개수는 서버 진행률 API 값(projectProgress, leafCounts)을 그대로 쓰고,
 * 기능별 목록은 같은 규칙(리프만, DONE만 완료)으로 트리에서 만든다.
 */
export function ProgressBasisDialog({
  tree,
  projectProgress,
  statusCounts,
}: {
  tree: Task[];
  projectProgress: number;
  statusCounts: Record<TaskStatus, number>;
}) {
  const [open, setOpen] = useState(false);
  const features = collectProgressBasis(tree);
  const total = statusCounts.NOT_STARTED + statusCounts.IN_PROGRESS + statusCounts.DONE;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
      >
        <Info className="h-3.5 w-3.5" />
        근거 보기
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>진행률 {projectProgress}%는 이렇게 계산했어요</DialogTitle>
            <DialogDescription>
              하위 Task가 없는 Task(리프)만 세고, 완료 상태인 것만 완료로 봐요. 상위 Task는 하위의
              묶음이라 함께 세지 않고, 진행 중은 절반으로 치지 않아요.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-md border border-border bg-secondary/40 p-3 text-sm text-foreground">
            완료 <strong>{statusCounts.DONE}</strong>개 ÷ 전체 <strong>{total}</strong>개 ={" "}
            <strong>{projectProgress}%</strong>
            <span className="ml-2 text-xs text-muted-foreground">
              (진행 중 {statusCounts.IN_PROGRESS} · 미시작 {statusCounts.NOT_STARTED})
            </span>
          </div>

          {features.length === 0 ? (
            <p className="text-sm text-muted-foreground">아직 Task가 없어 0%예요.</p>
          ) : (
            <ul className="space-y-4" aria-label="기능별 근거">
              {features.map((feature) => (
                <li key={feature.id} className="space-y-1.5">
                  <p className="flex items-baseline justify-between gap-3 text-sm font-medium text-foreground">
                    <span className="truncate">{feature.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {feature.done} / {feature.total} 완료
                    </span>
                  </p>
                  <ul className="space-y-1 border-l border-border pl-3">
                    {feature.leaves.map((leaf) => (
                      <li key={leaf.id} className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate text-foreground">
                          {leaf.path.length > 0 && (
                            <span className="text-muted-foreground">{leaf.path.join(" › ")} › </span>
                          )}
                          {leaf.title}
                        </span>
                        <TaskStatusBadge status={leaf.status} />
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Issue/PR이 닫혀도 바로 완료가 되지 않아요. GitHub 동기화가 Task를 완료로 바꾸면 진행률에 반영돼요.
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
