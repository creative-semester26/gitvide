"use client";

import { useState } from "react";
import Link from "next/link";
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
  CircleDot,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TaskFormDialog,
  type TaskFormValues,
} from "@/components/task-form-dialog";
import { AiDecomposeDialog } from "@/components/ai-decompose-dialog";
import { CreateIssueDialog } from "@/components/create-issue-dialog";
import { describeApiError } from "@/lib/api-error-messages";
import { projectApi } from "@/lib/services/project";
import type { TaskGithubLink } from "@/lib/domains/github";
import type { MemberRole } from "@/lib/domains/member";
import {
  TASK_STATUS_LABEL,
  type FlatTask,
  type Task,
  type TaskAssignee,
  type TaskStatus,
} from "@/lib/domains/task";
import { permissions } from "@/lib/permissions";
import {
  applyStatusChanges,
  buildTaskTree,
  canAddChild,
  collectParentIds,
  flattenTaskTree,
  moveOptionsFor,
  statusOptionsFor,
} from "@/lib/task-tree";
import { cn } from "@/lib/utils";

function assigneeInitial(assignee: TaskAssignee | null) {
  return assignee ? assignee.name.slice(0, 1) : "-";
}

function linkLabel(link: TaskGithubLink) {
  return `${link.itemType === "pr" ? "PR " : ""}#${link.githubItemNumber}`;
}

const ROW_ACTION_CLASS =
  "flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

function findNode(tasks: Task[], id: string): Task | undefined {
  for (const task of tasks) {
    if (task.id === id) return task;
    const found = findNode(task.children, id);
    if (found) return found;
  }
  return undefined;
}

function TaskNode({
  task,
  depth,
  expandedIds,
  onToggle,
  selectedId,
  onSelect,
  canDelete,
  linksByTask,
  onRequestDelete,
  onRequestEdit,
  onRequestAddChild,
}: {
  task: Task;
  depth: number;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  canDelete: boolean;
  linksByTask: Map<string, TaskGithubLink[]>;
  onRequestDelete: (task: Task) => void;
  onRequestEdit: (task: Task) => void;
  onRequestAddChild: (task: Task) => void;
}) {
  const hasChildren = task.children.length > 0;
  const expanded = expandedIds.has(task.id);
  const links = linksByTask.get(task.id) ?? [];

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
            "flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground",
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
          onClick={() => onSelect(task.id)}
          className="flex min-h-6 flex-1 items-center gap-3 text-left"
        >
          <span className="text-sm text-foreground">{task.title}</span>
          <TaskStatusBadge status={task.status} />
          {links.map((link) => (
            <span
              key={link.id}
              className="flex items-center gap-1 rounded border border-border bg-secondary px-1.5 py-0.5 text-xs text-muted-foreground"
            >
              <Link2 className="h-3 w-3" />
              {linkLabel(link)}
            </span>
          ))}
        </button>

        <span title={task.assignee?.name ?? "담당자 없음"}>
          <AvatarFallbackCircle
            label={assigneeInitial(task.assignee)}
            className="h-6 w-6 text-xs"
          />
        </span>

        {/*
          마우스를 올리거나 키보드 초점이 행 안에 있을 때 보인다. 숨김을 display:none이 아니라 투명도로 해서
          Tab으로 버튼에 닿을 수 있게 한다(팀원 D 점검표). 누르는 영역은 24px이다.
        */}
        <div className="flex items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          {/* 5단계 Task 밑에는 서버가 TASK_TREE_TOO_DEEP으로 거부하므로 추가 버튼을 숨긴다. */}
          {canAddChild(depth + 1) && (
            <button
              type="button"
              onClick={() => onRequestAddChild(task)}
              className={ROW_ACTION_CLASS}
              aria-label={`"${task.title}" 하위 Task 추가`}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onRequestEdit(task)}
            className={ROW_ACTION_CLASS}
            aria-label={`"${task.title}" 수정`}
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          {/* 삭제는 OWNER·ADMIN만 가능하다(서버 403). 눌러도 거부될 버튼은 보여주지 않는다. */}
          {canDelete && (
            <button
              type="button"
              onClick={() => onRequestDelete(task)}
              className={cn(ROW_ACTION_CLASS, "hover:text-destructive")}
              aria-label={`"${task.title}" 삭제`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {hasChildren && expanded && (
        <div>
          {task.children.map((child) => (
            <TaskNode
              key={child.id}
              task={child}
              depth={depth + 1}
              expandedIds={expandedIds}
              onToggle={onToggle}
              selectedId={selectedId}
              onSelect={onSelect}
              canDelete={canDelete}
              linksByTask={linksByTask}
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

/**
 * 상세 패널의 상태 선택. 서버 전이 표에 있는 상태만 보여주고, 하위가 남아 DONE이 거부될
 * 상황은 이유를 붙여 비활성화한다. 그래도 서버가 거부하면(다른 사람이 먼저 바꾼 경우 등)
 * 호출부가 토스트로 알린다.
 */
function StatusSelect({
  task,
  disabled,
  onChange,
}: {
  task: Task;
  disabled: boolean;
  onChange: (status: TaskStatus) => void;
}) {
  const options = statusOptionsFor(task);
  const blocked = options.find((option) => option.disabledReason);

  return (
    <div className="space-y-1.5">
      <Select
        value={task.status}
        disabled={disabled}
        onValueChange={(value: string | null) => {
          if (value && value !== task.status) onChange(value as TaskStatus);
        }}
      >
        <SelectTrigger className="w-full" aria-label="상태 변경">
          <SelectValue>
            {(value: TaskStatus) => (
              <span className="flex items-center gap-2">
                {disabled && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <TaskStatusBadge status={value} />
              </span>
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={task.status}>
            {TASK_STATUS_LABEL[task.status]} (현재)
          </SelectItem>
          {options.map((option) => (
            <SelectItem
              key={option.status}
              value={option.status}
              disabled={!!option.disabledReason}
            >
              {TASK_STATUS_LABEL[option.status]}
              {option.disabledReason && (
                <span className="text-xs text-muted-foreground">
                  · {option.disabledReason}
                </span>
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {task.status === "DONE" && (
        <p className="text-xs text-muted-foreground">
          완료된 Task는 미시작으로 되돌릴 수 없고, 진행 중으로 다시 열 수 있어요.
        </p>
      )}
      {blocked && (
        <p className="text-xs text-muted-foreground">
          하위 Task를 모두 완료해야 완료로 바꿀 수 있어요.
        </p>
      )}
    </div>
  );
}

/** Select는 null 값을 고를 수 없어 "최상위"를 이 값으로 표현한다. */
const ROOT_PARENT = "__root__";

/**
 * 상세 패널의 상위 Task 변경(이동). 순환이 되는 위치는 선택지에서 빼고, 5단계를 넘는 위치는
 * 이유를 붙여 막는다(moveOptionsFor). 들여쓰기로 트리 안의 위치를 보여준다.
 */
function ParentSelect({
  task,
  tree,
  disabled,
  onChange,
}: {
  task: Task;
  tree: Task[];
  disabled: boolean;
  onChange: (parentId: string | null) => void;
}) {
  const options = moveOptionsFor(tree, task);
  const titleOf = (value: string) =>
    options.find((option) => (option.parentId ?? ROOT_PARENT) === value)?.title ?? "";

  return (
    <Select
      value={task.parentId ?? ROOT_PARENT}
      disabled={disabled}
      onValueChange={(value: string | null) => {
        if (!value) return;
        const parentId = value === ROOT_PARENT ? null : value;
        if (parentId !== task.parentId) onChange(parentId);
      }}
    >
      <SelectTrigger className="w-full" aria-label="상위 Task 변경">
        <SelectValue>
          {(value: string) => (
            <span className="flex min-w-0 items-center gap-2">
              {disabled && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />}
              <span className="truncate">{titleOf(value)}</span>
            </span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem
            key={option.parentId ?? ROOT_PARENT}
            value={option.parentId ?? ROOT_PARENT}
            disabled={!!option.disabledReason}
          >
            {/* 이유는 다음 줄에 둔다. 같은 줄이면 깊은 Task에서 선택 창 너비를 넘어 잘린다. */}
            <span
              className="flex min-w-0 flex-col"
              style={{ paddingLeft: `${Math.max(0, option.depth - 1) * 12}px` }}
            >
              <span className="truncate">
                {option.title}
                {option.current && " (현재)"}
              </span>
              {option.disabledReason && (
                <span className="text-xs text-muted-foreground">{option.disabledReason}</span>
              )}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type FormTarget =
  | { mode: "create-root" }
  | { mode: "create-child"; parent: Task }
  | { mode: "edit"; task: Task };

export function TaskTree({
  projectId,
  myRole,
  initialTasks,
  links: initialLinks,
  repoLinked,
  initialSelectedId = null,
}: {
  projectId: string;
  /** 내 역할. 삭제 버튼 노출에 쓴다. */
  myRole: MemberRole;
  /** GET /projects/:projectId/tasks 트리 응답 */
  initialTasks: Task[];
  /** Task별 연결된 Issue/PR 뱃지. 매핑 등록·해제는 GitHub Issue/PR 화면에서 한다. */
  links: TaskGithubLink[];
  /** 저장소가 연결돼 있는지. 연결 전에는 "Issue 만들기" 대신 GitHub 연동 안내를 보여준다. */
  repoLinked: boolean;
  /** 처음 열 Task(Dashboard 정체 Task 등에서 ?task=로 들어올 때). */
  initialSelectedId?: string | null;
}) {
  // 화면 상태는 평탄 배열로 들고 있다. 수정·상태 변경 응답을 id 하나로 바로 반영할 수 있고,
  // 그릴 때마다 parentId로 트리를 다시 만든다.
  const [flatTasks, setFlatTasks] = useState(() => flattenTaskTree(initialTasks));
  const tasks = buildTaskTree(flatTasks);
  // 선택은 id로만 기억한다. Task 객체를 들고 있으면 상태가 바뀐 뒤에도 옛 값을 보여준다.
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  // Issue를 만들면 응답의 매핑을 바로 뱃지에 더한다(다시 불러오지 않음).
  const [links, setLinks] = useState(initialLinks);
  const [issueTarget, setIssueTarget] = useState<Task | null>(null);
  const selected = selectedId ? findNode(tasks, selectedId) : undefined;
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [formTarget, setFormTarget] = useState<FormTarget | null>(null);
  const [isAiDialogOpen, setIsAiDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [statusPendingId, setStatusPendingId] = useState<string | null>(null);
  const [movePendingId, setMovePendingId] = useState<string | null>(null);
  // 접기/펼치기는 서버가 보유한 Task 데이터가 아니라 화면 전용 상태이므로
  // 열린 노드의 id만 Set으로 분리해 관리한다. 초기 상태는 전체 펼침.
  const [expandedIds, setExpandedIds] = useState(
    () => new Set(collectParentIds(initialTasks))
  );

  const canDelete = permissions.canDeleteTask(myRole);
  const linksByTask = new Map<string, TaskGithubLink[]>();
  for (const link of links) {
    // 삭제된 Task의 매핑(taskId: null)은 트리에 붙일 곳이 없다.
    if (!link.taskId) continue;
    linksByTask.set(link.taskId, [...(linksByTask.get(link.taskId) ?? []), link]);
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function replaceTask(updated: FlatTask) {
    setFlatTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
  }

  /** 서버가 응답에 담지 않은 변화(상위 Task 자동 재오픈 등)를 반영하려고 트리를 다시 받는다. */
  async function reloadTasks() {
    const latest = flattenTaskTree(await projectApi.tasks(projectId));
    setFlatTasks(latest);
    return latest;
  }

  async function handleStatusChange(task: Task, status: TaskStatus) {
    setStatusPendingId(task.id);
    try {
      const { task: updated, changedAncestors } = await projectApi.updateTaskStatus(
        projectId,
        task.id,
        status
      );
      // 바뀐 Task와, 서버가 함께 바꾼 상위 Task들(changedAncestors)만 다시 그린다.
      setFlatTasks((prev) =>
        applyStatusChanges(
          prev.map((t) => (t.id === updated.id ? updated : t)),
          changedAncestors
        )
      );
      toast.success(
        changedAncestors.length > 0
          ? `"${task.title}"을(를) ${TASK_STATUS_LABEL[status]}(으)로 바꿨어요. 상위 Task ${changedAncestors.length}개도 진행 중이 되었어요`
          : `"${task.title}"을(를) ${TASK_STATUS_LABEL[status]}(으)로 바꿨어요`
      );
    } catch (err) {
      toast.error(describeApiError(err, "상태를 바꾸지 못했어요"));
    } finally {
      setStatusPendingId(null);
    }
  }

  async function handleMove(task: Task, parentId: string | null) {
    setMovePendingId(task.id);
    try {
      const updated = await projectApi.updateTask(projectId, task.id, { parentId });
      // 새 상위 Task 쪽은 서버가 상태를 맞추지만(시작된 하위가 오면 진행 중, 완료된 상위는 재오픈)
      // 이동 응답에는 옮긴 Task 한 건만 있다. 생성과 같은 이유로 트리를 다시 받는다.
      const latest = await reloadTasks().catch(() => {
        replaceTask(updated);
        return null;
      });
      // 옮긴 위치가 접혀 있으면 이동 결과가 안 보이므로 새 상위 Task까지의 경로를 펼친다.
      setExpandedIds((prev) => {
        const next = new Set(prev);
        const byId = new Map((latest ?? flatTasks).map((t) => [t.id, t]));
        for (let id = parentId; id; id = byId.get(id)?.parentId ?? null) next.add(id);
        return next;
      });
      const parentTitle = parentId ? findNode(tasks, parentId)?.title : null;
      toast.success(
        parentTitle
          ? `"${task.title}"을(를) "${parentTitle}" 아래로 옮겼어요`
          : `"${task.title}"을(를) 최상위로 옮겼어요`
      );
    } catch (err) {
      toast.error(describeApiError(err, "Task를 옮기지 못했어요"));
    } finally {
      setMovePendingId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || isDeleting) return;
    const target = deleteTarget;
    // 서버 응답을 받기 전에 닫으면 실패했을 때 사용자가 무엇이 남았는지 알 수 없다.
    setIsDeleting(true);
    try {
      const { deletedCount } = await projectApi.deleteTask(projectId, target.id);
      // 서버가 하위 Task까지 지웠으므로 화면에서도 서브트리 전체를 뺀다.
      const removedIds = new Set(
        flattenTaskTree([findNode(tasks, target.id) ?? target]).map((t) => t.id)
      );
      setFlatTasks((prev) => prev.filter((t) => !removedIds.has(t.id)));
      if (selectedId && removedIds.has(selectedId)) setSelectedId(null);
      toast.success(
        deletedCount > 1
          ? `"${target.title}" 및 하위 Task ${deletedCount - 1}개를 삭제했어요`
          : `"${target.title}" Task를 삭제했어요`
      );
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
      try {
        const updated = await projectApi.updateTask(projectId, formTarget.task.id, {
          title: values.title,
          assigneeId: values.assigneeId,
        });
        replaceTask(updated);
        toast.success(`"${values.title}" Task를 수정했어요`);
      } catch (err) {
        toast.error(describeApiError(err, "수정에 실패했어요"));
        throw err; // 입력값을 남겨 두기 위해 다이얼로그를 닫지 않는다.
      }
      return;
    }

    const parent = formTarget.mode === "create-child" ? formTarget.parent : null;

    try {
      const created = await projectApi.createTask(projectId, {
        title: values.title,
        parentId: parent?.id ?? null,
        assigneeId: values.assigneeId,
      });
      if (parent) {
        // 완료된 Task 밑에 추가하면 서버가 상위 Task를 다시 진행 중으로 연다. 생성 응답에는
        // 바뀐 상위 목록이 없으므로(상태 변경 API와 다름) 트리를 다시 받아 맞춘다.
        await reloadTasks().catch(() =>
          setFlatTasks((prev) => [...prev, created])
        );
        setExpandedIds((prev) => new Set(prev).add(parent.id));
      } else {
        setFlatTasks((prev) => [...prev, created]);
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
      const latest = await reloadTasks();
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
              className="gap-2 bg-gradient-to-r from-primary to-ai-gradient-end text-primary-foreground hover:opacity-90"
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
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                    canDelete={canDelete}
                    linksByTask={linksByTask}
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
        projectId={projectId}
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
              삭제되며 되돌릴 수 없어요. 연결된 Issue/PR 매핑은 프로젝트에 남아요.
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

      <CreateIssueDialog
        task={issueTarget ? { id: issueTarget.id, title: issueTarget.title } : null}
        linkedCount={issueTarget ? (linksByTask.get(issueTarget.id) ?? []).length : 0}
        open={!!issueTarget}
        onOpenChange={(open) => !open && setIssueTarget(null)}
        onCreated={(result) => setLinks((prev) => [...prev, result.link])}
      />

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
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">담당자</p>
              <div className="flex items-center gap-2">
                <AvatarFallbackCircle
                  label={assigneeInitial(selected.assignee)}
                  className="h-5 w-5 text-xs"
                />
                <span className="text-sm text-foreground">
                  {selected.assignee?.name ?? "담당자 없음"}
                </span>
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">상태</p>
              <StatusSelect
                // 다른 Task를 고르면 선택 UI를 새로 시작한다.
                key={selected.id}
                task={selected}
                disabled={statusPendingId === selected.id}
                onChange={(status) => handleStatusChange(selected, status)}
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">상위 Task</p>
              <ParentSelect
                key={selected.id}
                task={selected}
                tree={tasks}
                disabled={movePendingId === selected.id}
                onChange={(parentId) => handleMove(selected, parentId)}
              />
            </div>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">하위 Task</p>
              <span className="text-sm text-foreground">
                {selected.children.length > 0
                  ? `${selected.children.filter((c) => c.status === "DONE").length} / ${selected.children.length} 완료`
                  : "없음"}
              </span>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">연결된 Issue/PR</p>
                <span className="text-sm text-foreground">
                  {(linksByTask.get(selected.id) ?? []).map(linkLabel).join(", ") ||
                    "없음"}
                </span>
              </div>
              {repoLinked ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIssueTarget(selected)}
                  className="w-full gap-2 border-border text-foreground"
                >
                  <CircleDot className="h-4 w-4" />
                  이 Task로 GitHub Issue 만들기
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  저장소를 연결하면 이 Task로 GitHub Issue를 만들 수 있어요.{" "}
                  <Link
                    href={`/projects/${projectId}/github`}
                    className="text-primary underline-offset-2 hover:underline"
                  >
                    GitHub 연동으로 이동
                  </Link>
                </p>
              )}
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
