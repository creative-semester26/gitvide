"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MemberInviteCard } from "@/components/member-invite-card";
import { DiscordSummaryCard } from "@/app/projects/[id]/settings/discord-summary-card";
import { DueDateCard } from "@/app/projects/[id]/settings/due-date-card";
import { describeApiError } from "@/lib/api-error-messages";
import type { Project } from "@/lib/domains/project";
import { permissions } from "@/lib/permissions";
import { projectApi, type ProjectFields } from "@/lib/services/project";

/**
 * 3단계 · 초기 설정. 프로젝트를 시작할 때 한 번 해 두면 좋은 설정을 모았다(모두 선택).
 * - 마감일·Discord 일일 요약: 설정 화면(/projects/:id/settings)의 카드를 그대로 쓴다
 * - 팀원 초대: GitHub 아이디로 초대(POST /projects/:id/members)
 * 생성 직후의 프로젝트 응답에는 dueDate 등이 없을 수 있어, 상세를 다시 받아 카드에 넘긴다.
 */
export function SetupStep({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    projectApi.get(projectId).then(
      (p) => {
        if (cancelled) return;
        setProject(p);
        setLoadError(null);
      },
      (err: unknown) => {
        if (!cancelled) setLoadError(err);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, attempt]);

  function applySaved(fields: ProjectFields) {
    setProject((prev) => (prev ? { ...prev, ...fields } : prev));
  }

  return (
    <div>
      <Card className="border-border bg-card">
        <CardHeader>
          <h2 className="text-heading-card font-medium text-muted-foreground">3단계 · 초기 설정</h2>
          <p className="text-sm text-muted-foreground">
            처음에 해 두면 좋은 설정이에요. 모두 선택이고, 나중에 프로젝트 설정에서 언제든 바꿀 수 있어요.
          </p>
        </CardHeader>
        {loadError !== null && (
          <CardContent>
            <div role="alert" className="space-y-3 text-sm">
              <p className="text-foreground">{describeApiError(loadError, "프로젝트 정보를 불러오지 못했어요")}</p>
              <Button
                variant="outline"
                className="border-border"
                onClick={() => {
                  setLoadError(null);
                  setAttempt((n) => n + 1);
                }}
              >
                다시 시도
              </Button>
            </div>
          </CardContent>
        )}
      </Card>

      {project === null ? (
        loadError === null && (
          <div className="mt-6 space-y-4" aria-label="설정 불러오는 중">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        )
      ) : (
        // 설정 화면의 카드들이 위 간격(mt-6)을 스스로 가지므로 여기서는 space-y를 쓰지 않는다
        <>
          <DueDateCard
            project={project}
            canEdit={permissions.canEditProject(project.myRole)}
            onSaved={applySaved}
          />
          <MemberInviteCard
            projectId={project.id}
            canInviteAdmin={project.myRole === "OWNER"}
            className="mt-6"
          />
          <DiscordSummaryCard
            project={project}
            canEdit={permissions.canEditProject(project.myRole)}
            onSaved={applySaved}
          />
        </>
      )}

      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link href={`/projects/${projectId}/tasks`} />}
          className="border-border"
        >
          Task Tree로 이동
        </Button>
        <Button
          nativeButton={false}
          render={<Link href={`/projects/${projectId}/dashboard`} />}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
        >
          완료하고 Dashboard로
        </Button>
      </div>
    </div>
  );
}
