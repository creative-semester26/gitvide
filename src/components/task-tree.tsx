"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Link2,
  Loader2,
  ListTree,
} from "lucide-react";
import { TaskStatusBadge } from "@/components/status-badge";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  TaskFormDialog,
  type TaskFormValues,
} from "@/components/task-form-dialog";
import { AiDecomposeDialog } from "@/components/ai-decompose-dialog";
import { describeApiError } from "@/lib/api-error-messages";
import { projectApi } from "@/lib/services/project";
import type { FlatTask, Task } from "@/lib/domains/task";
import { buildTaskTree, collectParentIds } from "@/lib/task-tree";
import { cn } from "@/lib/utils";

function initial(name: string) {
  return name.slice(0, 1);
}

function TaskNode({
  task,
  depth,
  expandedIds,
  onToggle,
  selectedId,
  onSelect,
  onRequestDelete,
  onRequestEdit,
  onRequestAddChild,
}: {
  task: Task;
  depth: number;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
  selectedId: string | null;
  onSelect: (task: Task) => void;
  onRequestDelete: (task: Task) => void;
  onRequestEdit: (task: Task) => void;
  onRequestAddChild: (task: Task) => void;
}) {
  const hasChildren = !!task.children?.length;
  const expanded = expandedIds.has(task.id);

  return (
    <div>
      <div
        className={cn(
          "group flex items-center gap-2 rounded-md px-2 py-2 hover:bg-secondary/60",
          selectedId === task.id && "bg-accent"
        )}
        style={{ paddingLeft: `${depth * 20 + 8}px` }}
      >
        <button
          type="button"
          onClick={() => onToggle(task.id)}
          aria-expanded={hasChildren ? expanded : undefined}
          className={cn(
            "flex h-5 w-5 items-center justify-center text-muted-foreground",
            !hasChildren && "invisible"
          )}
          aria-label="펼치기/접기"
        >
          {expanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelect(task)}
          className="flex flex-1 items-center gap-3 text-left"
        >
          <span className="text-sm text-foreground">{task.title}</span>
          <TaskStatusBadge status={task.status} />
          {task.linkedIssue && (
            <span className="flex items-center gap-1 rounded border border-border bg-secondary px-1.5 py-0.5 text-xs text-muted-foreground">
              <Link2 className="h-3 w-3" />
              {task.linkedIssue}
            </span>
          )}
        </button>

        <AvatarFallbackCircle label={initial(task.assignee)} className="h-6 w-6 text-xs" />

        <div className="hidden items-center gap-1 group-hover:flex">
          <button
            type="button"
            onClick={() => onRequestAddChild(task)}
            className="text-muted-foreground hover:text-foreground"
            aria-label="하위 Task 추가"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRequestEdit(task)}
            className="text-muted-foreground hover:text-foreground"
            aria-label="수정"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRequestDelete(task)}
            className="text-muted-foreground hover:text-red-400"
            aria-label="삭제"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {hasChildren && expanded && (
        <div>
          {task.children!.map((child) => (
            <TaskNode
              key={child.id}
              task={child}
              depth={depth + 1}
              expandedIds={expandedIds}
              onToggle={onToggle}
              selectedId={selectedId}
              onSelect={onSelect}
              onRequestDelete={onRequestDelete}
              onRequestEdit={onRequestEdit}
              onRequestAddChild={onRequestAddChild}
            />
          ))}
        </div>
      )}
    </div>
  );
}

type FormTarget =
  | { mode: "create-root" }
  | { mode: "create-child"; parent: Task }
  | { mode: "edit"; task: Task };

export function TaskTree({
  projectId,
  initialFlatTasks,
}: {
  projectId: string;
  initialFlatTasks: FlatTask[];
}) {
  const [flatTasks, setFlatTasks] = useState(initialFlatTasks);
  const tasks = buildTaskTree(flatTasks);
  const [selected, setSelected] = useState<Task | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [formTarget, setFormTarget] = useState<FormTarget | null>(null);
  const [isAiDialogOpen, setIsAiDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  // 접기/펼치기는 서버가 보유한 Task 데이터가 아니라 화면 전용 상태이므로
  // 열린 노드의 id만 Set으로 분리해 관리한다. 초기 상태는 전체 펼침.
  const [expandedIds, setExpandedIds] = useState(
    () => new Set(collectParentIds(buildTaskTree(initialFlatTasks)))
  );

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function confirmDelete() {
    if (!deleteTarget || isDeleting) return;
    const target = deleteTarget;
    // 서버 응답을 받기 전에 닫으면 실패했을 때 사용자가 무엇이 남았는지 알 수 없다.
    setIsDeleting(true);
    try {
      await projectApi.deleteTask(projectId, target.id);
      // 삭제된 Task와 그 하위를 모두 화면에서도 제거한다.
      const idsToRemove = new Set([target.id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const t of flatTasks) {
          if (t.parentId && idsToRemove.has(t.parentId) && !idsToRemove.has(t.id)) {
            idsToRemove.add(t.id);
            changed = true;
          }
        }
      }
      setFlatTasks((prev) => prev.filter((t) => !idsToRemove.has(t.id)));
      if (selected && idsToRemove.has(selected.id)) setSelected(null);
      toast.success(`"${target.title}" Task를 삭제했어요`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(describeApiError(err, "삭제에 실패했어요"));
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleFormSubmit(values: TaskFormValues) {
    if (!formTarget) return;

    if (formTarget.mode === "edit") {
      const patch = {
        title: values.title,
        assignee: values.assignee,
        status: values.status,
        linkedIssue: values.linkedIssue || undefined,
      };
      try {
        await projectApi.updateTask(projectId, formTarget.task.id, patch);
        setFlatTasks((prev) =>
          prev.map((t) => (t.id === formTarget.task.id ? { ...t, ...patch } : t))
        );
        setSelected((prev) =>
          prev?.id === formTarget.task.id ? { ...prev, ...patch } : prev
        );
        toast.success(`"${values.title}" Task를 수정했어요`);
      } catch (err) {
        toast.error(describeApiError(err, "수정에 실패했어요"));
        throw err; // 입력값을 남겨 두기 위해 다이얼로그를 닫지 않는다.
      }
      return;
    }

    const parentId =
      formTarget.mode === "create-child" ? formTarget.parent.id : null;

    try {
      const created = await projectApi.createTask(projectId, {
        title: values.title,
        assignee: values.assignee,
        status: values.status,
        parentId,
        linkedIssue: values.linkedIssue || undefined,
      });
      setFlatTasks((prev) => [...prev, created]);
      if (parentId) {
        setExpandedIds((prev) => new Set(prev).add(parentId));
      }
      toast.success(`"${values.title}" Task를 추가했어요`);
    } catch (err) {
      toast.error(describeApiError(err, "추가에 실패했어요"));
      throw err; // 입력값을 남겨 두기 위해 다이얼로그를 닫지 않는다.
    }
  }

  async function handleAiGenerated() {
    // 생성 응답에는 id가 없으므로 저장된 Task를 다시 불러와 트리를 갱신한다.
    try {
      const latest = await projectApi.tasks(projectId);
      setFlatTasks(latest);
      setExpandedIds(new Set(collectParentIds(buildTaskTree(latest))));
    } catch (err) {
      toast.error(describeApiError(err, "Task 목록을 새로 불러오지 못했어요"));
    }
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6 lg:flex-row">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {/* 빈 상태에서는 안내 안의 버튼이 같은 역할을 하므로 중복으로 보여주지 않는다. */}
        {tasks.length > 0 && (
          <div className="flex justify-end">
            <Button
              onClick={() => setIsAiDialogOpen(true)}
              className="gap-2 bg-gradient-to-r from-primary to-emerald-400 text-primary-foreground hover:opacity-90"
            >
              <Sparkles className="h-4 w-4" />
              AI 기능 분해
            </Button>
          </div>
        )}

        {tasks.length === 0 ? (
          <EmptyState
            icon={ListTree}
            title="아직 Task가 없어요"
            description="프로젝트 설명으로 AI가 Task를 나눠주거나, 직접 하나씩 추가할 수 있어요"
            action={
              <>
                <Button
                  onClick={() => setIsAiDialogOpen(true)}
                  className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  <Sparkles className="h-4 w-4" />
                  AI로 Task 만들기
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setFormTarget({ mode: "create-root" })}
                  className="gap-2 border-border text-foreground"
                >
                  <Plus className="h-4 w-4" />
                  직접 추가
                </Button>
              </>
            }
          />
        ) : (
          <>
            <div className="min-w-0 overflow-x-auto rounded-lg border border-border bg-card p-2">
              <div className="min-w-max space-y-0.5">
                {tasks.map((task) => (
                  <TaskNode
                    key={task.id}
                    task={task}
                    depth={0}
                    expandedIds={expandedIds}
                    onToggle={toggleExpanded}
                    selectedId={selected?.id ?? null}
                    onSelect={setSelected}
                    onRequestDelete={setDeleteTarget}
                    onRequestEdit={(t) => setFormTarget({ mode: "edit", task: t })}
                    onRequestAddChild={(t) =>
                      setFormTarget({ mode: "create-child", parent: t })
                    }
                  />
                ))}
              </div>
            </div>

            <Button
              variant="outline"
              onClick={() => setFormTarget({ mode: "create-root" })}
              className="w-full gap-2 border-dashed border-border text-muted-foreground hover:text-foreground"
            >
              <Plus className="h-4 w-4" />
              Task 추가
            </Button>
          </>
        )}
      </div>

      <AiDecomposeDialog
        open={isAiDialogOpen}
        onOpenChange={setIsAiDialogOpen}
        projectId={projectId}
        onGenerated={handleAiGenerated}
      />

      <TaskFormDialog
        // 대상(수정할 Task, 또는 새로 만들 위치)이 바뀔 때마다 새로 마운트되도록
        // key를 준다. 다이얼로그 내부가 열림을 감지해 값을 다시 계산하는 대신,
        // 매번 새 인스턴스가 올바른 초기값으로 시작한다.
        key={
          formTarget
            ? formTarget.mode === "edit"
              ? `edit-${formTarget.task.id}`
              : formTarget.mode === "create-child"
                ? `create-child-${formTarget.parent.id}`
                : "create-root"
            : "closed"
        }
        open={!!formTarget}
        mode={formTarget?.mode === "edit" ? "edit" : "create"}
        task={formTarget?.mode === "edit" ? formTarget.task : null}
        onOpenChange={(open) => !open && setFormTarget(null)}
        onSubmit={handleFormSubmit}
      />

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (isDeleting) return;
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Task를 삭제할까요?</DialogTitle>
            <DialogDescription>
              {deleteTarget && `"${deleteTarget.title}"`} 및 하위 Task가 모두
              삭제되며 되돌릴 수 없어요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
              className="border-border"
            >
              취소
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={isDeleting}
              className="gap-2"
            >
              {isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isDeleting ? "삭제 중..." : "삭제"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <aside
        className={cn(
          "w-full shrink-0 rounded-lg border border-border bg-card p-4 lg:block lg:w-72",
          selected ? "block" : "hidden lg:block"
        )}
      >
        {selected ? (
          <div className="space-y-4">
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Task 이름</p>
              <p className="text-sm font-medium text-foreground">
                {selected.title}
              </p>
            </div>
            <div>
              <p className="mb-1 text-xs text-muted-foreground">설명</p>
              <p className="text-sm text-muted-foreground">
                AI가 분해한 세부 작업입니다. 필요에 따라 설명을 추가하세요.
              </p>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">담당자</p>
              <div className="flex items-center gap-2">
                <AvatarFallbackCircle label={initial(selected.assignee)} className="h-5 w-5 text-xs" />
                <span className="text-sm text-foreground">{selected.assignee}</span>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">상태</p>
              <TaskStatusBadge status={selected.status} />
            </div>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">연결된 Issue/PR</p>
              <span className="text-sm text-foreground">
                {selected.linkedIssue ?? "없음"}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            왼쪽에서 Task를 선택하면 상세 정보가 표시됩니다.
          </p>
        )}
      </aside>
    </div>
  );
}
