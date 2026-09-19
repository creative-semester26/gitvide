import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { GithubStatusBadge } from "@/components/status-badge";
import { GithubSyncButton } from "@/components/github-sync-button";
import { FeatureProgressChart } from "@/components/charts/feature-progress-chart";
import { TaskStatusChart } from "@/components/charts/task-status-chart";
import { mockGithubActivity } from "@/lib/domains/github";
import { mockMembers } from "@/lib/domains/member";
import { mockProjects } from "@/lib/domains/project";
import { mockTaskTree } from "@/lib/domains/task";
import { calcFeatureProgress, countLeafStatuses } from "@/lib/task-tree";

export default async function DashboardPage({
  params,
}: PageProps<"/projects/[id]/dashboard">) {
  const { id } = await params;
  const project = mockProjects.find((p) => p.id === id) ?? mockProjects[0];

  // 집계는 서버에서 끝내고, 차트 컴포넌트에는 계산된 값만 넘긴다.
  const featureProgress = calcFeatureProgress(mockTaskTree);
  const statusCounts = countLeafStatuses(mockTaskTree);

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
        <GithubSyncButton />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {mockMembers.map((member) => (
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
          {mockGithubActivity.map((activity) => (
            <div
              key={activity.id}
              className="flex items-center justify-between gap-3 rounded-md border border-border bg-secondary/40 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-foreground">
                  {activity.type === "pr" ? "PR" : "Issue"} · {activity.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {activity.timestamp}
                </p>
              </div>
              <GithubStatusBadge status={activity.status} />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
