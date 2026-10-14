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
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import type { GithubItem } from "@/lib/domains/github";
import { MEMBER_ROLE_LABEL, type MemberProgress } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";
import type { TaskStatus } from "@/lib/domains/task";
import { calcMemberStats } from "@/lib/member-stats";
import {
  calcFeatureProgress,
  calcProgress,
  countLeafStatuses,
  flattenTaskTree,
} from "@/lib/task-tree";

type DashboardData = {
  project: Project;
  members: MemberProgress[];
  /** Issue·PR을 합친 최근 활동. Repository 미연결이거나 불러오지 못했으면 빈 배열이다. */
  activity: GithubItem[];
  repoLinked: boolean;
  activityFailed: boolean;
  /** 전체 진행률(0~100 정수). 서버 값이 없으면 Task 상태로 산출한 값이다. */
  projectProgress: number;
  featureProgress: ReturnType<typeof calcFeatureProgress>;
  statusCounts: Record<TaskStatus, number>;
};

/**
 * 연결 여부는 프로젝트 응답의 repositoryFullName으로 판단하고, 연결된 경우에만 Issue/PR을 부른다.
 * 미연결 프로젝트를 조회하면 실제 서버는 404 NOT_FOUND를 주는데, 이 코드는 "없는 경로" 등과
 * 같아 구분할 수 없다(목업 시절의 REPO_NOT_LINKED는 실제 서버에 없다 — 6주차 실서버 확인).
 */
async function loadActivity(
  projectId: string,
  repoLinked: boolean
): Promise<{ activity: GithubItem[]; activityFailed: boolean }> {
  if (!repoLinked) return { activity: [], activityFailed: false };
  try {
    return { activity: await githubApi.listRecentActivity(projectId), activityFailed: false };
  } catch {
    // 활동 목록은 보조 정보다. GitHub 토큰 만료·저장소 권한 변경 등으로 실패해도
    // 진행률·팀원 현황은 보여야 하므로, 이 영역만 실패 상태로 둔다.
    return { activity: [], activityFailed: true };
  }
}

async function loadDashboard(projectId: string): Promise<DashboardData> {
  const projectRequest = projectApi.get(projectId);
  const [project, members, tree, progress, activityResult] = await Promise.all([
    projectRequest,
    projectApi.members(projectId),
    projectApi.tasks(projectId),
    // 진행률 API(팀원 B, 7주차 예정)가 아직 없는 서버에서는 null로 받아 아래에서 대체한다.
    projectApi.progress(projectId).catch(() => null),
    projectRequest.then((p) => loadActivity(projectId, !!p.repositoryFullName)),
  ]);

  return {
    project,
    // 멤버 응답에는 진행 지표가 없다(팀원 A). 담당자(assignee.id)로 Task에서 산출한다.
    members: calcMemberStats(members, flattenTaskTree(tree)),
    activity: activityResult.activity,
    repoLinked: !!project.repositoryFullName,
    activityFailed: activityResult.activityFailed,
    // 전체 진행률은 서버(팀원 B의 진행률 API)가 계산한 정수를 쓰고, 없으면 같은 규칙
    // (완료 리프 비율)으로 Task에서 산출한다.
    projectProgress: progress?.projectProgress ?? calcProgress(tree),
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
    activityFailed,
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
              <AvatarFallbackCircle
                label={member.user.name.slice(0, 1)}
                className="h-12 w-12"
              />
              <div>
                <p className="text-sm font-medium text-foreground">
                  {member.user.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {MEMBER_ROLE_LABEL[member.role]}
                </p>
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
            (activityFailed ? (
              <EmptyState
                icon={Activity}
                size="compact"
                title="GitHub 활동을 불러오지 못했어요"
                description="잠시 후 다시 열거나 GitHub 연동 상태를 확인해주세요"
              />
            ) : repoLinked ? (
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
                <a
                  href={item.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate text-sm text-foreground hover:underline"
                >
                  {item.itemType === "pr" ? "PR" : "Issue"} · {item.title}
                </a>
                <p className="text-xs text-muted-foreground">
                  #{item.number}
                  {item.assignees.length > 0 &&
                    ` · ${item.assignees.map((a) => a.githubLogin).join(", ")}`}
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
