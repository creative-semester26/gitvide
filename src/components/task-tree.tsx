"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Pencil, Trash2, Link2 } from "lucide-react";
import { TaskStatusBadge } from "@/components/status-badge";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Task } from "@/lib/mock-data";
import { collectParentIds } from "@/lib/task-tree";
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
}: {
  task: Task;
  depth: number;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
  selectedId: string | null;
  onSelect: (task: Task) => void;
  onRequestDelete: (task: Task) => void;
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
          <button type="button" className="text-muted-foreground hover:text-foreground" aria-label="수정">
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
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function TaskTree({ tasks: initialTasks }: { tasks: Task[] }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [selected, setSelected] = useState<Task | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  // 접기/펼치기는 서버가 보유한 Task 데이터가 아니라 화면 전용 상태이므로
  // 열린 노드의 id만 Set으로 분리해 관리한다. 초기 상태는 전체 펼침.
  const [expandedIds, setExpandedIds] = useState(
    () => new Set(collectParentIds(initialTasks))
  );

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function removeTaskById(list: Task[], id: string): Task[] {
    return list
      .filter((task) => task.id !== id)
      .map((task) =>
        task.children
          ? { ...task, children: removeTaskById(task.children, id) }
          : task
      );
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    setTasks((prev) => removeTaskById(prev, deleteTarget.id));
    if (selected?.id === deleteTarget.id) setSelected(null);
    toast.success(`"${deleteTarget.title}" Task를 삭제했어요`);
    setDeleteTarget(null);
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6 lg:flex-row">
      <div className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-border bg-card p-2">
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
            />
          ))}
        </div>
      </div>

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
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
              className="border-border"
            >
              취소
            </Button>
            <Button variant="destructive" onClick={confirmDelete}>
              삭제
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
