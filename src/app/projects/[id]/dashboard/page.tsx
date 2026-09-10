import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { GithubStatusBadge } from "@/components/status-badge";
import {
  mockFeatureProgress,
  mockGithubActivity,
  mockMembers,
  mockProjects,
} from "@/lib/mock-data";

export default async function DashboardPage({
  params,
}: PageProps<"/projects/[id]/dashboard">) {
  const { id } = await params;
  const project = mockProjects.find((p) => p.id === id) ?? mockProjects[0];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 px-6 py-10">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-3">
          <h1 className="text-2xl font-semibold text-foreground">
            {project.name}
          </h1>
          <div className="flex items-center gap-3">
            <Progress value={project.progress} className="w-64" />
            <span className="text-sm font-medium text-primary">
              {project.progress}%
            </span>
          </div>
        </div>
        <Button
          variant="outline"
          className="gap-2 border-primary/40 text-primary hover:bg-accent hover:text-accent-foreground"
        >
          <RefreshCw className="h-4 w-4" />
          GitHub 동기화
        </Button>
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

      <Card className="border-border bg-card">
        <CardHeader>
          <h2 className="text-sm font-medium text-muted-foreground">
            기능별 진행도
          </h2>
        </CardHeader>
        <CardContent className="space-y-4">
          {mockFeatureProgress.map((feature) => (
            <div key={feature.id} className="space-y-1.5">
              <div className="flex items-center justify-between text-sm">
                <span className="text-foreground">{feature.label}</span>
                <span className="text-muted-foreground">
                  {feature.percentage}%
                </span>
              </div>
              <Progress value={feature.percentage} />
            </div>
          ))}
        </CardContent>
      </Card>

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
