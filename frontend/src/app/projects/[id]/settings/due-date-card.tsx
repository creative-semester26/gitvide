"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeApiError } from "@/lib/api-error-messages";
import { formatDueLabel } from "@/lib/due-date";
import type { Project } from "@/lib/domains/project";
import { projectApi, type ProjectFields } from "@/lib/services/project";

/**
 * 프로젝트 마감일(11회차 D). 서버는 `YYYY-MM-DD`만 저장하고, null로 해제한다.
 * Discord 일일 요약의 "마감까지 남은 날"과 완료 예측(11회차 C)이 이 값을 쓴다.
 */
export function DueDateCard({
  project,
  canEdit,
  onSaved,
}: {
  project: Project;
  canEdit: boolean;
  onSaved: (fields: ProjectFields) => void;
}) {
  const saved = project.dueDate ?? "";
  const [value, setValue] = useState(saved);
  const [pending, setPending] = useState(false);

  async function save(dueDate: string | null) {
    if (pending) return;
    setPending(true);
    try {
      const fields = await projectApi.update(project.id, { dueDate });
      onSaved(fields);
      setValue(fields.dueDate ?? "");
      toast.success(dueDate ? "마감일을 저장했어요" : "마감일을 지웠어요");
    } catch (err) {
      toast.error(describeApiError(err, "마감일을 저장하지 못했어요"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mt-6 border-border bg-card">
      <CardHeader>
        <h2 className="text-heading-card font-medium text-muted-foreground">일정</h2>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="project-due-date">마감일</Label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              id="project-due-date"
              type="date"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={!canEdit || pending}
              aria-describedby="project-due-date-hint"
              className="sm:w-48"
            />
            {project.dueDate && (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                <CalendarClock aria-hidden className="h-4 w-4 text-muted-foreground" />
                {formatDueLabel(project.dueDate)}
              </span>
            )}
          </div>
          <p id="project-due-date-hint" className="text-xs text-muted-foreground">
            발표일처럼 프로젝트를 끝낼 날이에요. Discord 일일 요약에 남은 날로 표시돼요.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => save(value || null)}
            disabled={!canEdit || pending || !value || value === saved}
            className="gap-2"
          >
            {pending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
            마감일 저장
          </Button>
          {project.dueDate && (
            <Button
              variant="outline"
              onClick={() => save(null)}
              disabled={!canEdit || pending}
              className="border-border"
            >
              마감일 지우기
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
