"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Users, FolderKanban, CloudOff, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { describeApiError } from "@/lib/api-error-messages";
import { projectApi } from "@/lib/services/project";
import { MEMBER_ROLE_LABEL } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  // 목록을 못 불러오면 스켈레톤을 계속 돌리지 않고 안내와 다시 시도 버튼을 보여준다.
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    projectApi
      .list()
      .then((data) => {
        if (!cancelled) setProjects(data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  function retry() {
    setLoadError(null);
    setProjects(null);
    setReloadKey((key) => key + 1);
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-heading-page font-semibold text-foreground">내 프로젝트</h1>
        <Button
          render={<Link href="/projects/new" />}
          nativeButton={false}
          className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />새 프로젝트 만들기
        </Button>
      </div>

      {loadError !== null ? (
        <EmptyState
          icon={CloudOff}
          title="프로젝트 목록을 불러오지 못했어요"
          description={describeApiError(loadError, "잠시 후 다시 시도해 주세요")}
          action={
            <Button variant="outline" onClick={retry} className="gap-2 border-border">
              <RotateCw className="h-4 w-4" />
              다시 시도
            </Button>
          }
        />
      ) : projects === null ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="border-border bg-card">
              <CardHeader>
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-full" />
              </CardHeader>
              <CardContent className="space-y-4">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-8 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : projects.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <Card key={project.id} className="flex flex-col border-border bg-card">
              <CardHeader>
                <h2 className="text-heading-section font-semibold text-foreground">
                  {project.name}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {project.description}
                </p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Users className="h-3.5 w-3.5" />
                  팀원 {project.memberCount}명 · 내 역할{" "}
                  {MEMBER_ROLE_LABEL[project.myRole]}
                </div>

                {/* 실제 프로젝트 응답에는 진행률이 없다. 팀원 B의 진행률 API 연동 전까지는 값이 있을 때만 그린다. */}
                {project.progress !== undefined && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">전체 진행률</span>
                      <span className="font-medium text-primary">
                        {project.progress}%
                      </span>
                    </div>
                    <Progress value={project.progress} />
                  </div>
                )}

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
        <EmptyState
          icon={FolderKanban}
          title="아직 프로젝트가 없어요"
          description="새 프로젝트를 만들고 AI로 기능을 분해해보세요"
          action={
            <Button
              render={<Link href="/projects/new" />}
              nativeButton={false}
              className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Plus className="h-4 w-4" />새 프로젝트 만들기
            </Button>
          }
        />
      )}
    </div>
  );
}
