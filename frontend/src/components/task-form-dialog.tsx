"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { projectApi } from "@/lib/services/project";
import type { Task } from "@/lib/domains/task";
import type { Member } from "@/lib/domains/member";

/** Select는 null 값을 고를 수 없어 "담당자 없음"을 이 값으로 표현한다. */
const NO_ASSIGNEE = "__none__";

/**
 * 제목과 담당자만 받는다. 상태는 서버가 생성 시 항상 NOT_STARTED로 두고, 바꿀 때는 전용
 * 상태 API를 써야 해서(팀원 A docs/api/api-tasks.md) Task Tree 상세 패널에서 따로 바꾼다.
 * Issue/PR 연결도 Task API의 필드가 아니라 매핑 API라 GitHub Issue/PR 화면에서 한다.
 */
export type TaskFormValues = {
  title: string;
  /** 담당자 사용자 id(Member.user.id). null이면 담당자 없음 */
  assigneeId: string | null;
};

function taskToValues(task: Task): TaskFormValues {
  return { title: task.title, assigneeId: task.assignee?.id ?? null };
}

export function TaskFormDialog({
  projectId,
  open,
  mode,
  task,
  onOpenChange,
  onSubmit,
}: {
  projectId: string;
  open: boolean;
  mode: "create" | "edit";
  task: Task | null;
  onOpenChange: (open: boolean) => void;
  /** 저장이 끝날 때까지 기다린다. 실패해 예외가 올라오면 다이얼로그를 닫지 않는다. */
  onSubmit: (values: TaskFormValues) => void | Promise<void>;
}) {
  // 초기값은 마운트 시 한 번만 계산한다. 호출부가 다이얼로그가 열릴 때마다
  // key를 바꿔 이 컴포넌트를 다시 마운트시키므로, 대상(mode·task)이 바뀌면
  // 새 인스턴스가 새 초기값으로 시작한다 — effect로 열림을 감지해 setValues를
  // 호출하지 않아도 된다(react-hooks/set-state-in-effect 회피).
  const [values, setValues] = useState<TaskFormValues>(() =>
    mode === "edit" && task ? taskToValues(task) : { title: "", assigneeId: null }
  );
  const [members, setMembers] = useState<Member[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // 담당자는 이 프로젝트의 멤버만 지정할 수 있다(아니면 400 TASK_ASSIGNEE_NOT_MEMBER).
    projectApi
      .members(projectId)
      .then((data) => {
        if (!cancelled) setMembers(data);
      })
      .catch(() => {
        // 목록을 못 받아도 "담당자 없음"으로 저장할 수 있게 둔다.
      });
    return () => {
      cancelled = true;
    };
  }, [open, projectId]);

  function memberName(userId: string) {
    return (
      members.find((member) => member.user.id === userId)?.user.name ??
      // 목록이 오기 전이거나 이미 프로젝트를 나간 담당자면 Task에 들어 있는 이름을 쓴다.
      (task?.assignee?.id === userId ? task.assignee.name : "담당자")
    );
  }

  async function handleSubmit() {
    if (!values.title.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      // 서버 응답을 기다리는 동안 버튼을 잠가 중복 저장을 막는다.
      await onSubmit({ ...values, title: values.title.trim() });
      onOpenChange(false);
    } catch {
      // 실패 안내는 호출부가 토스트로 처리한다. 입력값을 잃지 않도록 다이얼로그는 열어 둔다.
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // 저장 중에는 바깥 클릭·ESC로 닫히지 않게 한다.
        if (isSubmitting && !next) return;
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === "edit" ? "Task 수정" : "Task 추가"}</DialogTitle>
          <DialogDescription>
            {mode === "edit"
              ? "Task 정보를 수정합니다."
              : "새로운 Task를 추가합니다."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="task-title">제목</Label>
            <Input
              id="task-title"
              value={values.title}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, title: e.target.value }))
              }
              placeholder="예: Task Tree UI 렌더링"
            />
          </div>

          <div className="space-y-2">
            <Label>담당자</Label>
            <Select
              value={values.assigneeId ?? NO_ASSIGNEE}
              onValueChange={(value: string | null) =>
                setValues((prev) => ({
                  ...prev,
                  assigneeId: !value || value === NO_ASSIGNEE ? null : value,
                }))
              }
            >
              <SelectTrigger className="w-full">
                {/* 값은 사용자 id라 그대로 보이면 안 된다 — 이름으로 바꿔 보여준다. */}
                <SelectValue>
                  {(value: string | null) =>
                    !value || value === NO_ASSIGNEE ? "담당자 없음" : memberName(value)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ASSIGNEE}>담당자 없음</SelectItem>
                {members.map((member) => (
                  <SelectItem key={member.id} value={member.user.id}>
                    {member.user.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
            className="border-border"
          >
            취소
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!values.title.trim() || isSubmitting}
            className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSubmitting
              ? "저장 중..."
              : mode === "edit"
                ? "저장"
                : "추가"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
