"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ListTree } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { GithubStatusBadge } from "@/components/status-badge";
import { GithubSyncButton } from "@/components/github-sync-button";
import { EmptyState } from "@/components/empty-state";
import { RepoNotLinkedState } from "@/components/repo-not-linked-state";
import { FeatureProgressChart } from "@/components/charts/feature-progress-chart";
import { TaskStatusChart } from "@/components/charts/task-status-chart";
import { ApiError } from "@/lib/api";
import { formatRelativeTime } from "@/lib/format-time";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import type { GithubItem } from "@/lib/domains/github";
import type { MemberProgress } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";
import type { TaskStatus } from "@/lib/domains/task";
import { buildTaskTree, calcFeatureProgress, countLeafStatuses } from "@/lib/task-tree";

type DashboardData = {
  project: Project;
  members: MemberProgress[];
  /** Issue·PR을 합친 최근 활동. Repository 미연결이면 빈 배열이다. */
  activity: GithubItem[];
  repoLinked: boolean;
  /** 서버가 계산한 전체 진행률(0~100 정수). */
  projectProgress: number;
  featureProgress: ReturnType<typeof calcFeatureProgress>;
  statusCounts: Record<TaskStatus, number>;
};

/**
 * Repository가 연결되지 않은 프로젝트에서는 활동 조회가 REPO_NOT_LINKED로 실패한다.
 * 이는 오류 상황이 아니라 아직 연동하지 않은 상태이므로 빈 목록으로 처리한다.
 */
async function loadActivity(
  projectId: string
): Promise<{ activity: GithubItem[]; repoLinked: boolean }> {
  try {
    const activity = await githubApi.listRecentActivity(projectId);
    return { activity, repoLinked: true };
  } catch (err) {
    if (err instanceof ApiError && err.is("REPO_NOT_LINKED")) {
      return { activity: [], repoLinked: false };
    }
    throw err;
  }
}

async function loadDashboard(projectId: string): Promise<DashboardData> {
  const [project, members, flatTasks, progress, activityResult] = await Promise.all([
    projectApi.get(projectId),
    projectApi.members(projectId),
    projectApi.tasks(projectId),
    projectApi.progress(projectId),
    loadActivity(projectId),
  ]);

  const tree = buildTaskTree(flatTasks);

  return {
    project,
    members,
    activity: activityResult.activity,
    repoLinked: activityResult.repoLinked,
    // 전체 진행률은 서버(팀원 B의 진행률 API)가 계산한 정수를 그대로 쓴다.
    projectProgress: progress.projectProgress,
    // 기능별 진행도는 '기능'의 단위가 아직 확정되지 않아 최상위 Task 기준으로 프론트가 집계한다.
    featureProgress: calcFeatureProgress(tree),
    statusCounts: countLeafStatuses(tree),
  };
}

export default function DashboardPage({
  params,
}: PageProps<"/projects/[id]/dashboard">) {
  const { id } = use(params);
  const [data, setData] = useState<DashboardData | null>(null);

  const reload = useCallback(() => {
    return loadDashboard(id).then(setData);
  }, [id]);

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

  const {
    project,
    members,
    activity,
    repoLinked,
    projectProgress,
    featureProgress,
    statusCounts,
  } = data;

  // 차트 두 개가 모두 Task가 없을 때 같은 곳(Task Tree)으로 안내한다.
  const goToTasks = (
    <Button
      render={<Link href={`/projects/${id}/tasks`} />}
      nativeButton={false}
      variant="outline"
      className="gap-2 border-border text-foreground"
    >
      <ListTree className="h-4 w-4" />
      Task 추가하러 가기
    </Button>
  );

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="w-full space-y-3 sm:w-auto">
          <h1 className="text-heading-page font-semibold text-foreground">
            {project.name}
          </h1>
          <div className="flex items-center gap-3">
            <Progress value={projectProgress} className="w-full max-w-64" />
            <span className="shrink-0 text-sm font-medium text-primary">
              {projectProgress}%
            </span>
          </div>
        </div>
        <GithubSyncButton projectId={id} onSynced={reload} />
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
            <h2 className="text-heading-card font-medium text-muted-foreground">
              기능별 진행도
            </h2>
          </CardHeader>
          <CardContent>
            <FeatureProgressChart features={featureProgress} emptyAction={goToTasks} />
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardHeader>
            <h2 className="text-heading-card font-medium text-muted-foreground">
              Task 상태 분포
            </h2>
          </CardHeader>
          <CardContent>
            <TaskStatusChart counts={statusCounts} emptyAction={goToTasks} />
          </CardContent>
        </Card>
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <h2 className="text-heading-card font-medium text-muted-foreground">
            최근 GitHub 활동
          </h2>
        </CardHeader>
        <CardContent className="space-y-3">
          {activity.length === 0 &&
            (repoLinked ? (
              <EmptyState
                icon={Activity}
                size="compact"
                title="아직 표시할 GitHub 활동이 없어요"
                description="Issue나 PR이 생기면 동기화 후 여기에 표시돼요"
              />
            ) : (
              <RepoNotLinkedState projectId={id} size="compact" />
            ))}
          {activity.map((item) => (
            <div
              key={`${item.itemType}-${item.number}`}
              className="flex items-center justify-between gap-3 rounded-md border border-border bg-secondary/40 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-foreground">
                  {item.itemType === "pr" ? "PR" : "Issue"} · {item.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatRelativeTime(item.mergedAt ?? item.updatedAt)}
                </p>
              </div>
              <GithubStatusBadge status={item.state} />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
