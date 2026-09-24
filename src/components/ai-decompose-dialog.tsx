"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TaskStatusBadge } from "@/components/status-badge";
import { apiPost } from "@/lib/api";
import { describeApiError } from "@/lib/api-error-messages";
import { memberApi } from "@/lib/services/member";
import type { TaskStatus } from "@/lib/domains/task";
import type { Member } from "@/lib/domains/member";

export type DraftTask = {
  id: string;
  title: string;
  assignee: string;
  status: TaskStatus;
  checked: boolean;
};

function createDraftId() {
  return `d-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function AiDecomposeDialog({
  open,
  onOpenChange,
  onConfirm,
  confirmLabel = "Task 추가",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 저장이 끝날 때까지 기다린다. 예외가 올라오면 다이얼로그를 닫지 않는다. */
  onConfirm: (tasks: DraftTask[]) => void | Promise<void>;
  confirmLabel?: string;
}) {
  const [description, setDescription] = useState("");
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [tasks, setTasks] = useState<DraftTask[]>([]);
  const [members, setMembers] = useState<Member[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    memberApi.list().then((data) => {
      if (!cancelled) setMembers(data);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function handleDecompose() {
    setIsDecomposing(true);
    try {
      const drafts = await apiPost<
        Array<{ id: string; title: string; assignee: string; status: TaskStatus }>
      >("/api/tasks/decompose", { description });
      setTasks(
        drafts.map((task) => ({ ...task, id: createDraftId(), checked: true }))
      );
    } catch (err) {
      toast.error(describeApiError(err, "기능 분해에 실패했어요"));
    } finally {
      setIsDecomposing(false);
    }
  }

  function updateTask(id: string, patch: Partial<DraftTask>) {
    setTasks((prev) =>
      prev.map((task) => (task.id === id ? { ...task, ...patch } : task))
    );
  }

  function removeTask(id: string) {
    setTasks((prev) => prev.filter((task) => task.id !== id));
  }

  function addTask() {
    setTasks((prev) => [
      ...prev,
      {
        id: createDraftId(),
        title: "새 Task",
        assignee: members[0]?.name ?? "",
        status: "미시작",
        checked: true,
      },
    ]);
  }

  function handleOpenChange(next: boolean) {
    // 저장 중에는 닫지 않는다. 분해 결과를 잃으면 다시 AI를 호출해야 한다.
    if (isSaving && !next) return;
    if (!next) {
      setDescription("");
      setTasks([]);
      setIsDecomposing(false);
    }
    onOpenChange(next);
  }

  async function handleConfirm() {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await onConfirm(tasks.filter((task) => task.checked));
      handleOpenChange(false);
    } catch {
      // 실패 안내는 호출부가 토스트로 처리한다. 분해 결과를 남겨 재시도할 수 있게 둔다.
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>AI 기능 분해</DialogTitle>
          <DialogDescription>
            어떤 기능을 만들고 싶은지 설명하면 AI가 Task 목록으로 분해해드려요.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ai-decompose-description">기능 설명</Label>
            <Textarea
              id="ai-decompose-description"
              rows={4}
              placeholder="예: GitHub Repository를 연동하고 Issue/PR을 조회하는 기능이 필요해요"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <Button
            onClick={handleDecompose}
            disabled={!description || isDecomposing}
            className="w-full gap-2 bg-gradient-to-r from-primary to-emerald-400 text-primary-foreground hover:opacity-90"
          >
            {isDecomposing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {isDecomposing ? "AI가 기능을 분해하는 중..." : "AI로 기능 분해하기"}
          </Button>

          {tasks.length > 0 && (
            <div className="max-h-80 space-y-3 overflow-y-auto">
              {tasks.map((task) => (
                <div
                  key={task.id}
                  className="flex flex-col gap-3 rounded-md border border-border bg-secondary/40 p-3 sm:flex-row sm:items-center"
                >
                  <input
                    type="checkbox"
                    checked={task.checked}
                    onChange={(e) =>
                      updateTask(task.id, { checked: e.target.checked })
                    }
                    className="h-4 w-4 accent-primary"
                  />
                  <Input
                    value={task.title}
                    onChange={(e) =>
                      updateTask(task.id, { title: e.target.value })
                    }
                    className="flex-1"
                  />
                  <Select
                    value={task.assignee}
                    onValueChange={(value: string | null) =>
                      updateTask(task.id, { assignee: value ?? "" })
                    }
                  >
                    <SelectTrigger className="w-full sm:w-32">
                      <SelectValue placeholder="담당자" />
                    </SelectTrigger>
                    <SelectContent>
                      {members.map((member) => (
                        <SelectItem key={member.id} value={member.name}>
                          {member.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <TaskStatusBadge status={task.status} />
                  <button
                    type="button"
                    onClick={() => removeTask(task.id)}
                    className="text-muted-foreground hover:text-red-400"
                    aria-label="Task 삭제"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}

              <Button
                variant="outline"
                onClick={addTask}
                className="w-full gap-2 border-dashed border-border text-muted-foreground hover:text-foreground"
              >
                <Plus className="h-4 w-4" />
                Task 추가
              </Button>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isSaving}
            className="border-border"
          >
            취소
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={tasks.filter((t) => t.checked).length === 0 || isSaving}
            className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSaving ? "저장 중..." : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
