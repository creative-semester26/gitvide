import { Circle, CircleCheck, CircleDot } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { TASK_STATUS_LABEL, type TaskStatus } from "@/lib/domains/task";
import { GITHUB_ITEM_STATE_LABEL, type GithubItemState } from "@/lib/domains/github";

const taskStatusStyles: Record<TaskStatus, string> = {
  NOT_STARTED: "bg-muted text-muted-foreground border-border",
  IN_PROGRESS: "bg-warning/10 text-warning border-warning/30",
  DONE: "bg-accent text-accent-foreground border-primary/30",
};

// WCAG 2.2 Use of Color: 상태를 색상만으로 구분하지 않도록 아이콘을 함께 표시한다.
const taskStatusIcons: Record<TaskStatus, React.ComponentType<{ className?: string }>> = {
  NOT_STARTED: Circle,
  IN_PROGRESS: CircleDot,
  DONE: CircleCheck,
};

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const Icon = taskStatusIcons[status];

  return (
    <Badge
      variant="outline"
      className={cn("gap-1 font-normal", taskStatusStyles[status])}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {TASK_STATUS_LABEL[status]}
    </Badge>
  );
}

const githubStatusStyles: Record<GithubItemState, string> = {
  MERGED: "bg-accent text-accent-foreground border-primary/30",
  OPEN: "bg-warning/10 text-warning border-warning/30",
  CLOSED: "bg-muted text-muted-foreground border-border",
};

export function GithubStatusBadge({ status }: { status: GithubItemState }) {
  return (
    <Badge variant="outline" className={cn("font-normal uppercase", githubStatusStyles[status])}>
      {GITHUB_ITEM_STATE_LABEL[status]}
    </Badge>
  );
}
