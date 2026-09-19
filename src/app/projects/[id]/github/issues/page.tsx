"use client";

import { use, useEffect, useState } from "react";
import { toast } from "sonner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { GithubStatusBadge } from "@/components/status-badge";
import { apiGet, apiPatch, ApiError } from "@/lib/api";
import type { IssueOrPr } from "@/lib/domains/github";
import type { FlatTask } from "@/lib/domains/task";
import { buildTaskTree } from "@/lib/task-tree";

const filterTabs = ["전체", "open", "closed", "merged"] as const;

function initial(name: string) {
  return name.slice(0, 1);
}

export default function GithubIssuesPage({
  params,
}: PageProps<"/projects/[id]/github/issues">) {
  const { id } = use(params);
  const [filter, setFilter] = useState<(typeof filterTabs)[number]>("전체");
  const [issues, setIssues] = useState<IssueOrPr[] | null>(null);
  const [allTasks, setAllTasks] = useState<FlatTask[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiGet<IssueOrPr[]>(`/api/projects/${id}/github/issues`),
      apiGet<FlatTask[]>(`/api/projects/${id}/tasks`),
    ]).then(([issueData, taskData]) => {
      if (cancelled) return;
      setIssues(issueData);
      setAllTasks(taskData);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const taskOptions = buildTaskTree(allTasks).flatMap((task) => [
    task,
    ...(task.children ?? []),
  ]);

  const filtered = (issues ?? []).filter((item) =>
    filter === "전체" ? true : item.status === filter
  );

  async function handleMap(issue: IssueOrPr, taskTitle: string | null) {
    try {
      const updated = await apiPatch<IssueOrPr>(
        `/api/projects/${id}/github/issues/${issue.id}`,
        { mappedTask: taskTitle }
      );
      setIssues((prev) =>
        (prev ?? []).map((i) => (i.id === issue.id ? updated : i))
      );
      if (taskTitle) {
        toast.success(`#${issue.number}을(를) "${taskTitle}"에 매핑했어요`);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "매핑에 실패했어요");
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-6 text-2xl font-semibold text-foreground">
        Issue / PR 목록
      </h1>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)} className="mb-6">
        <TabsList className="bg-secondary">
          {filterTabs.map((tab) => (
            <TabsTrigger
              key={tab}
              value={tab}
              className="data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
            >
              {tab}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="space-y-3">
        {issues === null &&
          Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}

        {issues !== null &&
          filtered.map((item) => {
          const mappedTask = item.mappedTask;
          return (
            <Card key={item.id} className="border-border bg-card">
              <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      #{item.number}
                    </span>
                    <GithubStatusBadge status={item.status} />
                    {mappedTask && (
                      <Badge className="bg-accent text-accent-foreground border-primary/30">
                        연결됨
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-sm font-medium text-foreground">
                    {item.title}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <AvatarFallbackCircle label={initial(item.assignee)} className="h-5 w-5 text-xs" />
                    <span className="text-xs text-muted-foreground">
                      {item.assignee}
                    </span>
                    {item.labels.map((label) => (
                      <Badge
                        key={label}
                        variant="outline"
                        className="border-border text-xs text-muted-foreground"
                      >
                        {label}
                      </Badge>
                    ))}
                    <span className="text-xs text-muted-foreground">
                      {item.createdAt}
                    </span>
                  </div>
                </div>

                <Select
                  value={mappedTask ?? ""}
                  onValueChange={(value: string | null) =>
                    handleMap(item, value || null)
                  }
                >
                  <SelectTrigger className="w-full sm:w-48">
                    <SelectValue placeholder="Task 매핑" />
                  </SelectTrigger>
                  <SelectContent>
                    {taskOptions.map((task) => (
                      <SelectItem key={task.id} value={task.title}>
                        {task.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
