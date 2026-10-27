"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { GeneratedTaskList } from "@/components/ai-decompose-dialog";
import { describeApiError, isRetryable } from "@/lib/api-error-messages";
import { projectApi } from "@/lib/services/project";
import type { GeneratedTaskNode } from "@/lib/domains/task";
import type { Project } from "@/lib/domains/project";
import { countTaskNodes } from "@/lib/task-tree";

/**
 * 프로젝트 생성 → AI Task 생성 → Task Tree 이동.
 * AI Task 생성은 서버가 즉시 저장하는 계약(4주차 확정)이라 프로젝트 id가 먼저 있어야 한다.
 * 프로젝트 생성과 AI 생성은 별개의 요청이므로, AI 생성만 실패하면 이미 만든 프로젝트를
 * 유지한 채 재시도하게 한다(다시 누를 때 프로젝트가 중복 생성되지 않도록 project를 기억한다).
 */
export default function NewProjectPage() {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [project, setProject] = useState<Project | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [generated, setGenerated] = useState<GeneratedTaskNode[] | null>(null);
  const [generateError, setGenerateError] = useState<unknown>(null);

  async function handleSubmit() {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setGenerateError(null);

    let target = project;
    if (!target) {
      try {
        target = await projectApi.create({ name, description });
        setProject(target);
      } catch (err) {
        toast.error(describeApiError(err, "프로젝트 생성에 실패했어요"));
        setIsSubmitting(false);
        return;
      }
    }

    try {
      const result = await projectApi.generateTasks(target.id, description);
      setGenerated(result.tasks);
      toast.success(`"${target.name}" 프로젝트와 Task ${countTaskNodes(result.tasks)}개를 만들었어요`);
    } catch (err) {
      setGenerateError(err);
      toast.error(describeApiError(err, "AI Task 생성에 실패했어요"));
    } finally {
      setIsSubmitting(false);
    }
  }

  const canRetry = generateError === null || isRetryable(generateError);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-1 text-heading-page font-semibold text-foreground">
        새 프로젝트 만들기
      </h1>
      <p className="mb-8 text-sm text-muted-foreground">
        프로젝트 설명을 입력하면 AI가 기능을 Task로 분해해 바로 저장해드려요
      </p>

      <Card className="border-border bg-card">
        <CardHeader>
          <h2 className="text-heading-card font-medium text-muted-foreground">
            1단계 · 프로젝트 정보
          </h2>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="project-name">프로젝트 이름</Label>
            <Input
              id="project-name"
              placeholder="예: GitVide"
              value={name}
              onChange={(e) => setName(e.target.value)}
              // 프로젝트가 이미 만들어진 뒤에는 입력과 저장값이 어긋나지 않도록 잠근다.
              disabled={project !== null}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="project-description">프로젝트 설명</Label>
            <Textarea
              id="project-description"
              rows={5}
              placeholder="어떤 서비스를 만들고 싶은지 자유롭게 설명해주세요. AI가 기능 목록으로 분해해드립니다."
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setGenerateError(null);
              }}
              disabled={isSubmitting || generated !== null}
            />
          </div>

          {project && generateError !== null && (
            <div className="flex items-start gap-2 rounded-md border border-border bg-secondary/40 p-3 text-sm text-muted-foreground">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <span>
                프로젝트는 만들어졌지만 AI Task 생성에 실패했어요.
                {canRetry ? " 설명을 확인하고 다시 시도하거나," : ""} Task 없이 프로젝트로
                이동할 수 있어요.
              </span>
            </div>
          )}

          {generated === null && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                onClick={handleSubmit}
                disabled={!name.trim() || !description.trim() || isSubmitting || !canRetry}
                className="flex-1 gap-2 bg-gradient-to-r from-primary to-ai-gradient-end text-primary-foreground hover:opacity-90"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {isSubmitting
                  ? "AI가 Task를 만드는 중..."
                  : project
                    ? "AI Task 생성 다시 시도"
                    : "프로젝트 만들고 AI로 Task 생성"}
              </Button>
              {project && generateError !== null && (
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={<Link href={`/projects/${project.id}/tasks`} />}
                  className="border-border"
                >
                  Task 없이 이동
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {project && generated && (
        <Card className="mt-6 border-border bg-card">
          <CardHeader>
            <h2 className="text-heading-card font-medium text-muted-foreground">
              2단계 · AI가 생성한 Task 확인
            </h2>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="flex items-center gap-2 text-sm text-foreground">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              Task {countTaskNodes(generated)}개가 저장되었어요
            </p>
            <div className="max-h-96 overflow-y-auto rounded-md border border-border bg-secondary/40 p-3">
              <GeneratedTaskList nodes={generated} />
            </div>
            <p className="text-xs text-muted-foreground">
              제목·담당자·상태 수정과 삭제는 Task Tree에서 할 수 있어요.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href={`/projects/${project.id}/dashboard`} />}
                className="border-border"
              >
                Dashboard로 이동
              </Button>
              <Button
                nativeButton={false}
                render={<Link href={`/projects/${project.id}/tasks`} />}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                Task Tree에서 편집하기
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
