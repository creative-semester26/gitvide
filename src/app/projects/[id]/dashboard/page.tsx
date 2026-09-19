"use client";

import { use, useEffect, useState } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { GithubStatusBadge } from "@/components/status-badge";
import { GithubSyncButton } from "@/components/github-sync-button";
import { FeatureProgressChart } from "@/components/charts/feature-progress-chart";
import { TaskStatusChart } from "@/components/charts/task-status-chart";
import { apiGet } from "@/lib/api";
import type { GithubActivity } from "@/lib/domains/github";
import type { Member } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";
import type { FlatTask, TaskStatus } from "@/lib/domains/task";
import { buildTaskTree, calcFeatureProgress, countLeafStatuses } from "@/lib/task-tree";

type DashboardData = {
  project: Project;
  members: Member[];
  activity: GithubActivity[];
  featureProgress: ReturnType<typeof calcFeatureProgress>;
  statusCounts: Record<TaskStatus, number>;
};

async function loadDashboard(projectId: string): Promise<DashboardData> {
  const [project, members, activity, flatTasks] = await Promise.all([
    apiGet<Project>(`/api/projects/${projectId}`),
    apiGet<Member[]>(`/api/projects/${projectId}/members`),
    apiGet<GithubActivity[]>(`/api/projects/${projectId}/github/activity`),
    apiGet<FlatTask[]>(`/api/projects/${projectId}/tasks`),
  ]);

  const tree = buildTaskTree(flatTasks);

  return {
    project,
    members,
    activity,
    // 집계는 서버에서 끝내는 것이 이상적이지만(문서 2-4 참고), 확정 전까지는
    // 프론트에서 Task 목록을 받아 동일 규칙으로 계산한다.
    featureProgress: calcFeatureProgress(tree),
    statusCounts: countLeafStatuses(tree),
  };
}

export default function DashboardPage({
  params,
}: PageProps<"/projects/[id]/dashboard">) {
  const { id } = use(params);
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadDashboard(id).then((result) => {
      if (!cancelled) setData(result);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (!data) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const { project, members, activity, featureProgress, statusCounts } = data;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="w-full space-y-3 sm:w-auto">
          <h1 className="text-2xl font-semibold text-foreground">
            {project.name}
          </h1>
          <div className="flex items-center gap-3">
            <Progress value={project.progress} className="w-full max-w-64" />
            <span className="shrink-0 text-sm font-medium text-primary">
              {project.progress}%
            </span>
          </div>
        </div>
        <GithubSyncButton projectId={id} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {members.map((member) => (
          <Card key={member.id} className="border-border bg-card">
            <CardContent className="flex flex-col items-center gap-3 pt-6 text-center">
              <AvatarFallbackCircle label={member.avatarFallback} className="h-12 w-12" />
              <div>
                <p className="text-sm font-medium text-foreground">
                  {member.name}
                </p>
                <p className="text-xs text-muted-foreground">{member.role}</p>
              </div>
              <div className="w-full space-y-1 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>담당 Task</span>
                  <span>{member.assignedCount}개</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>완료율</span>
                  <span className="font-medium text-primary">
                    {member.completionRate}%
                  </span>
                </div>
                <Progress value={member.completionRate} />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="border-border bg-card lg:col-span-2">
          <CardHeader>
            <h2 className="text-sm font-medium text-muted-foreground">
              기능별 진행도
            </h2>
          </CardHeader>
          <CardContent>
            <FeatureProgressChart features={featureProgress} />
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <h2 className="text-sm font-medium text-muted-foreground">
              Task 상태 분포
            </h2>
          </CardHeader>
          <CardContent>
            <TaskStatusChart counts={statusCounts} />
          </CardContent>
        </Card>
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <h2 className="text-sm font-medium text-muted-foreground">
            최근 GitHub 활동
          </h2>
        </CardHeader>
        <CardContent className="space-y-3">
          {activity.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-md border border-border bg-secondary/40 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-foreground">
                  {item.type === "pr" ? "PR" : "Issue"} · {item.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {item.timestamp}
                </p>
              </div>
              <GithubStatusBadge status={item.status} />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
