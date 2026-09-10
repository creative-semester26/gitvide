import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { TaskStatus } from "@/lib/mock-data";

const taskStatusStyles: Record<TaskStatus, string> = {
  미시작: "bg-muted text-muted-foreground border-border",
  "진행 중": "bg-yellow-500/10 text-yellow-400 border-yellow-500/30",
  완료: "bg-accent text-accent-foreground border-primary/30",
};

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return (
    <Badge variant="outline" className={cn("font-normal", taskStatusStyles[status])}>
      {status}
    </Badge>
  );
}

type GithubStatus = "open" | "closed" | "merged";

const githubStatusStyles: Record<GithubStatus, string> = {
  merged: "bg-accent text-accent-foreground border-primary/30",
  open: "bg-yellow-500/10 text-yellow-400 border-yellow-500/30",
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
