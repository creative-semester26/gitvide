"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, Loader2, RotateCw } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api-error-messages";
import { projectApi, type ProjectFields } from "@/lib/services/project";
import { MEMBER_ROLE_LABEL } from "@/lib/domains/member";
import type { Project } from "@/lib/domains/project";
import { permissions } from "@/lib/permissions";
import { DiscordSummaryCard } from "./discord-summary-card";
import { DueDateCard } from "./due-date-card";

export default function ProjectSettingsPage({
  params,
}: PageProps<"/projects/[id]/settings">) {
  const { id } = use(params);
  const router = useRouter();

  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 다시 시도를 누르면 값이 바뀌어 조회를 다시 한다.
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    projectApi
      .get(id)
      .then((data) => {
        if (cancelled) return;
        setProject(data);
        setName(data.name);
        setDescription(data.description ?? "");
      })
      .catch((err: unknown) => {
        // 실패 처리가 없으면 서버 오류·네트워크 끊김 때 스켈레톤만 계속 돈다(프로젝트 목록과 같은 문제).
        if (!cancelled) setLoadError(describeApiError(err, "잠시 후 다시 시도해 주세요"));
      });
    return () => {
      cancelled = true;
    };
  }, [id, loadAttempt]);

  function retryLoad() {
    setLoadError(null);
    setLoadAttempt((n) => n + 1);
  }

  /** 수정 응답에는 myRole·memberCount가 없어 기존 값 위에 덮어쓴다. */
  function applySaved(fields: ProjectFields) {
    setProject((prev) => (prev ? { ...prev, ...fields } : prev));
  }

  async function handleSave() {
    if (!name.trim() || isSaving) return;
    setIsSaving(true);
    try {
      const updated = await projectApi.update(id, {
        name: name.trim(),
        description: description.trim(),
      });
      applySaved(updated);
      toast.success("프로젝트 정보를 저장했어요");
    } catch (err) {
      toast.error(describeApiError(err, "저장에 실패했어요"));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    setIsDeleting(true);
    try {
      await projectApi.remove(id);
      toast.success("프로젝트를 삭제했어요");
      router.push("/projects");
    } catch (err) {
      toast.error(describeApiError(err, "삭제에 실패했어요"));
      setIsDeleting(false);
    }
  }

  if (!project && loadError) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-10">
        <EmptyState
          icon={AlertCircle}
          title="프로젝트 정보를 불러오지 못했어요"
          description={loadError}
          action={
            <Button variant="outline" onClick={retryLoad} className="gap-2 border-border">
              <RotateCw aria-hidden className="h-4 w-4" />
              다시 시도
            </Button>
          }
        />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const isDirty =
    name !== project.name || description !== (project.description ?? "");
  // 서버 권한 표(팀원 A): 수정은 OWNER·ADMIN, 삭제는 OWNER만. 거부될 조작은 미리 막는다.
  const canEdit = permissions.canEditProject(project.myRole);
  const canDelete = permissions.canDeleteProject(project.myRole);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-2 text-heading-page font-semibold text-foreground">
        프로젝트 설정
      </h1>
      <p className="mb-6 text-sm text-muted-foreground">
        내 역할: {MEMBER_ROLE_LABEL[project.myRole]}
        {!canEdit && " · 프로젝트 정보는 소유자와 관리자만 수정할 수 있어요"}
      </p>

      <Card className="border-border bg-card">
        <CardHeader>
          <h2 className="text-heading-card font-medium text-muted-foreground">
            프로젝트 정보
          </h2>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="project-name">프로젝트 이름</Label>
            <Input
              id="project-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: GitVide"
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="project-description">프로젝트 설명</Label>
            <Input
              id="project-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="어떤 서비스를 만들고 싶은지 자유롭게 설명해주세요"
              disabled={!canEdit}
            />
          </div>
          <Button
            onClick={handleSave}
            disabled={!canEdit || !name.trim() || !isDirty || isSaving}
            className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSaving ? "저장 중..." : "저장"}
          </Button>
        </CardContent>
      </Card>

      <DueDateCard project={project} canEdit={canEdit} onSaved={applySaved} />
      <DiscordSummaryCard project={project} canEdit={canEdit} onSaved={applySaved} />

      <Card className="mt-6 border-destructive/40 bg-card">
        <CardHeader>
          <h2 className="text-heading-card font-medium text-destructive">
            위험 구역
          </h2>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-muted-foreground">
            프로젝트를 삭제하면 모든 Task와 GitHub 연동 정보가 함께 사라지며
            되돌릴 수 없어요.
          </p>
          {canDelete ? (
            <Button variant="destructive" onClick={() => setIsDeleteOpen(true)}>
              프로젝트 삭제
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              프로젝트 삭제는 소유자만 할 수 있어요.
            </p>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={isDeleteOpen}
        onOpenChange={(open) => {
          if (isDeleting) return;
          setIsDeleteOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>&quot;{project.name}&quot;을(를) 삭제할까요?</DialogTitle>
            <DialogDescription>
              Task, GitHub 연동, 매핑 정보가 모두 삭제되며 되돌릴 수 없어요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDeleteOpen(false)}
              disabled={isDeleting}
              className="border-border"
            >
              취소
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={isDeleting}
              className="gap-2"
            >
              {isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isDeleting ? "삭제 중..." : "삭제"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
