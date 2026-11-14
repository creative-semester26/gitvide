"use client";

import { useState } from "react";
import { FilePlus2 } from "lucide-react";
import { CreateIssueDialog } from "@/components/create-issue-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TaskGithubLink } from "@/lib/domains/github";
import type { FlatTask } from "@/lib/domains/task";
import type { CreatedIssue } from "@/lib/services/github";
import { cn } from "@/lib/utils";

/** Task에 연결된 Issue/PR 수. 삭제된 Task의 매핑(taskId: null)은 세지 않는다. */
export function countLinksByTask(links: TaskGithubLink[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const link of links) {
    if (link.taskId) counts.set(link.taskId, (counts.get(link.taskId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Issue/PR 화면의 "Task로 Issue 만들기"(11회차 D). Task를 고른 뒤 CreateIssueDialog를 연다.
 * 이미 Issue/PR이 연결된 Task는 "연결 n건"을 보여 주고, 대화 상자가 만들기 직전에 한 번 더 묻는다.
 */
export function CreateIssueEntry({
  tasks,
  links,
  onCreated,
}: {
  tasks: FlatTask[];
  links: TaskGithubLink[];
  onCreated: (result: CreatedIssue) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const counts = countLinksByTask(links);
  const selected = tasks.find((task) => task.id === selectedId) ?? null;

  function openPicker() {
    setSelectedId(null);
    setPickerOpen(true);
  }

  function next() {
    if (!selected) return;
    setPickerOpen(false);
    setDialogOpen(true);
  }

  return (
    <>
      <Button
        variant="outline"
        onClick={openPicker}
        disabled={tasks.length === 0}
        title={tasks.length === 0 ? "Task를 먼저 만들어 주세요" : undefined}
        className="gap-2 border-border"
      >
        <FilePlus2 aria-hidden className="h-4 w-4" />
        Task로 Issue 만들기
      </Button>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>어떤 Task로 만들까요?</DialogTitle>
            <DialogDescription>
              고른 Task의 내용으로 Issue 초안을 만들어요. 만든 Issue는 그 Task에 연결돼요.
            </DialogDescription>
          </DialogHeader>
          {/* 네이티브 라디오라 화살표 키 이동·선택 상태 읽기를 브라우저가 맡는다. */}
          <fieldset className="-mx-1 max-h-80 space-y-1 overflow-y-auto px-1">
            <legend className="sr-only">Task</legend>
            {tasks.map((task) => {
              const count = counts.get(task.id) ?? 0;
              const checked = task.id === selectedId;
              return (
                <label
                  key={task.id}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                    checked
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-border hover:bg-secondary"
                  )}
                >
                  <input
                    type="radio"
                    name="issue-task"
                    value={task.id}
                    checked={checked}
                    onChange={() => setSelectedId(task.id)}
                    className="h-4 w-4 shrink-0 accent-primary focus:outline-none"
                  />
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  {count > 0 && (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      연결 {count}건
                    </span>
                  )}
                </label>
              );
            })}
          </fieldset>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPickerOpen(false)}
              className="border-border"
            >
              취소
            </Button>
            <Button onClick={next} disabled={!selected}>
              다음
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CreateIssueDialog
        task={selected}
        linkedCount={selected ? (counts.get(selected.id) ?? 0) : 0}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onCreated={onCreated}
      />
    </>
  );
}
