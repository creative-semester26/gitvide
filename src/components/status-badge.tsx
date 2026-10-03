import { Circle, CircleCheck, CircleDot } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { TASK_STATUS_LABEL, type TaskStatus } from "@/lib/domains/task";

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

type GithubStatus = "open" | "closed" | "merged";

const githubStatusStyles: Record<GithubStatus, string> = {
  merged: "bg-accent text-accent-foreground border-primary/30",
  open: "bg-warning/10 text-warning border-warning/30",
  closed: "bg-muted text-muted-foreground border-border",
};

const githubStatusLabel: Record<GithubStatus, string> = {
  merged: "merged",
  open: "open",
  closed: "closed",
};

export function GithubStatusBadge({ status }: { status: GithubStatus }) {
  return (
    <Badge variant="outline" className={cn("font-normal uppercase", githubStatusStyles[status])}>
      {githubStatusLabel[status]}
    </Badge>
  );
}
