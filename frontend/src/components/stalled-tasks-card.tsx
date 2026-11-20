import Link from "next/link";
import { CircleCheck, Clock, Link2Off } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { StalledTasks } from "@/lib/services/project";
import type { FlatTask } from "@/lib/domains/task";

/**
 * 정체 Task 표시(9회차 C). 서버 판정(GET /projects/:id/stalled-tasks)은 Discord 일일 요약과 같다.
 * 이유는 아이콘과 글자로 함께 보여준다(색만으로 구분하지 않음). 누르면 Task Tree에서 그 Task를 연다.
 */
export function StalledTasksCard({
  projectId,
  stalled,
  tasks,
}: {
  projectId: string;
  stalled: StalledTasks;
  /** 담당자 이름을 찾는 데 쓴다(정체 응답에는 담당자가 없다). */
  tasks: FlatTask[];
}) {
  const byId = new Map(tasks.map((t) => [t.id, t]));

  return (
    <Card data-slot="stalled-tasks" className="border-border bg-card">
      <CardHeader className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
        <h2 className="shrink-0 text-heading-card font-medium text-muted-foreground">
          멈춘 Task {stalled.tasks.length > 0 && <span className="text-warning">{stalled.tasks.length}건</span>}
        </h2>
        <p className="text-xs text-muted-foreground">
          진행 중인데 연결된 Issue/PR이 없거나 {stalled.stalledAfterDays}일 넘게 활동이 없는 Task
        </p>
      </CardHeader>
      <CardContent>
        {stalled.tasks.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CircleCheck className="h-4 w-4 text-primary" />
            멈춘 Task가 없어요
          </p>
        ) : (
          <ul className="space-y-2">
            {stalled.tasks.map((task) => {
              const assignee = byId.get(task.id)?.assignee?.name ?? "담당자 없음";
              return (
                <li
                  key={task.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-warning/30 bg-warning/5 px-3 py-2"
                >
                  <Link
                    href={`/projects/${projectId}/tasks?task=${task.id}`}
                    className="min-h-6 min-w-0 truncate text-sm leading-6 text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {task.title}
                  </Link>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-warning">
                    {task.reason === "NO_LINK" ? (
                      <>
                        <Link2Off className="h-3.5 w-3.5" aria-hidden />
                        연결된 Issue/PR 없음
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5" aria-hidden />
                        {task.idleDays}일째 활동 없음
                      </>
                    )}
                    <span className="text-muted-foreground">· {assignee}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
