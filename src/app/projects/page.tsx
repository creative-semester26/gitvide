import Link from "next/link";
import { Plus, Users, FolderKanban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { mockProjects } from "@/lib/mock-data";

export default function ProjectsPage() {
  const hasProjects = mockProjects.length > 0;

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-foreground">내 프로젝트</h1>
        <Button
          render={<Link href="/projects/new" />}
          nativeButton={false}
          className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />새 프로젝트 만들기
        </Button>
      </div>

      {hasProjects ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {mockProjects.map((project) => (
            <Card key={project.id} className="flex flex-col border-border bg-card">
              <CardHeader>
                <h2 className="text-lg font-semibold text-foreground">
                  {project.name}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {project.description}
                </p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Users className="h-3.5 w-3.5" />
                  팀원 {project.memberCount}명
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">전체 진행률</span>
                    <span className="font-medium text-primary">
                      {project.progress}%
                    </span>
                  </div>
                  <Progress value={project.progress} />
                </div>

                <Button
                  render={<Link href={`/projects/${project.id}/dashboard`} />}
                  nativeButton={false}
                  variant="outline"
                  className="mt-auto w-full border-primary/40 text-primary hover:bg-accent hover:text-accent-foreground"
                >
                  입장
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border py-24 text-center">
          <FolderKanban className="h-10 w-10 text-muted-foreground" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">
              아직 프로젝트가 없어요
            </p>
            <p className="text-sm text-muted-foreground">
              새 프로젝트를 만들고 AI로 기능을 분해해보세요
            </p>
          </div>
          <Button
            render={<Link href="/projects/new" />}
            nativeButton={false}
            className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />새 프로젝트 만들기
          </Button>
        </div>
      )}
    </div>
  );
}
