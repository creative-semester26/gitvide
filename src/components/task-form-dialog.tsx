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
import { memberApi } from "@/lib/services/member";
import type { Task, TaskStatus } from "@/lib/domains/task";
import type { Member } from "@/lib/domains/member";

const statusOptions: TaskStatus[] = ["미시작", "진행 중", "완료"];

export type TaskFormValues = {
  title: string;
  assignee: string;
  status: TaskStatus;
  linkedIssue: string;
};

function emptyValues(firstMemberName: string): TaskFormValues {
  return {
    title: "",
    assignee: firstMemberName,
    status: "미시작",
    linkedIssue: "",
  };
}

function taskToValues(task: Task): TaskFormValues {
  return {
    title: task.title,
    assignee: task.assignee,
    status: task.status,
    linkedIssue: task.linkedIssue ?? "",
  };
}

export function TaskFormDialog({
  open,
  mode,
  task,
  onOpenChange,
  onSubmit,
}: {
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
    mode === "edit" && task ? taskToValues(task) : emptyValues("")
  );
  const [members, setMembers] = useState<Member[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    memberApi.list().then((data) => {
      if (cancelled) return;
      setMembers(data);
      // 담당자 목록이 도착하기 전에 마운트되면 assignee가 비어 있을 수 있다.
      // 아직 사용자가 값을 만지지 않은 "새 Task" 케이스에 한해 첫 멤버로 채운다.
      setValues((prev) =>
        mode === "create" && !prev.assignee && !prev.title
          ? { ...prev, assignee: data[0]?.name ?? "" }
          : prev
      );
    });
    return () => {
      cancelled = true;
    };
  }, [open, mode]);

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

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>담당자</Label>
              <Select
                value={values.assignee}
                onValueChange={(value: string | null) =>
                  setValues((prev) => ({ ...prev, assignee: value ?? "" }))
                }
              >
                <SelectTrigger className="w-full">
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
            </div>

            <div className="space-y-2">
              <Label>상태</Label>
              <Select
                value={values.status}
                onValueChange={(value: string | null) =>
                  setValues((prev) => ({
                    ...prev,
                    status: (value ?? "미시작") as TaskStatus,
                  }))
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="상태" />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((status) => (
                    <SelectItem key={status} value={status}>
                      {status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="task-issue">연결된 Issue/PR (선택)</Label>
            <Input
              id="task-issue"
              value={values.linkedIssue}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, linkedIssue: e.target.value }))
              }
              placeholder="예: #24"
            />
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
