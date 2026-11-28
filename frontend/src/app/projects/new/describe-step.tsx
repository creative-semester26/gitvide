"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, FileText, Loader2, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { GeneratedTaskList } from "@/components/ai-decompose-dialog";
import { describeApiError, isRetryable } from "@/lib/api-error-messages";
import type { RepositoryDocumentList } from "@/lib/domains/github";
import type { Project } from "@/lib/domains/project";
import type { GeneratedTaskNode } from "@/lib/domains/task";
import { githubApi } from "@/lib/services/github";
import { projectApi, type ProjectDescriptionDraft } from "@/lib/services/project";
import { countTaskNodes } from "@/lib/task-tree";

/** 서버 검증(ProjectsService)과 같은 한도 */
export const PROJECT_NAME_MAX = 100;
export const PROJECT_DESCRIPTION_MAX = 5000;
/** 서버의 문서 선택 한도(Task Tree 초안과 같은 parseDocumentPaths) */
const DOCUMENT_PICK_MAX = 3;

const SKIP_REASON_LABEL: Record<string, string> = {
  NOT_FOUND: "찾을 수 없음",
  NOT_FILE: "파일이 아님",
  TOO_LARGE: "너무 큼",
  NOT_TEXT: "텍스트가 아님",
  EMPTY: "내용 없음",
  DUPLICATE_README: "README와 같음",
  TOTAL_LIMIT: "분량 초과",
};

/** 기획안 md의 첫 `# 제목` 줄. 제목 칸이 비어 있을 때만 채운다 */
function firstHeading(text: string): string | null {
  const match = text.match(/^\s*#\s+(.+?)\s*#*\s*$/m);
  return match ? match[1].trim() : null;
}

/**
 * 2단계 · 프로젝트 설명. 1단계에서 만든, 레포가 연결된 프로젝트를 받는다.
 * - 들어오자마자 README로 제목·설명을 추천받아 채운다(POST /projects/:id/description-drafts).
 *   문서를 더 골라 다시 추천받을 수 있다.
 * - 막 만든 빈 레포처럼 README가 없으면 추천이 400으로 끝나므로, 직접 쓰거나 기획안 md를 올려 채운다.
 * 끝으로 설명으로 AI Task를 만들거나(task-generations), README·Issue 기반 Task Tree 확인 화면으로 가거나,
 * Task 없이 다음 단계로 넘어간다. 어느 쪽이든 고친 제목·설명을 먼저 저장한다.
 */
export function DescribeStep({
  project,
  onProjectSaved,
  onNext,
}: {
  project: Project;
  onProjectSaved: (project: Project) => void;
  onNext: () => void;
}) {
  const router = useRouter();
  const repositoryFullName = project.repositoryFullName;

  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [uploadNote, setUploadNote] = useState<string | null>(null);

  const [draft, setDraft] = useState<ProjectDescriptionDraft | null>(null);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<unknown>(null);
  const [documents, setDocuments] = useState<RepositoryDocumentList | null>(null);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [generated, setGenerated] = useState<GeneratedTaskNode[] | null>(null);
  const [generateError, setGenerateError] = useState<unknown>(null);

  const fileInput = useRef<HTMLInputElement>(null);
  const autoSuggested = useRef(false);

  async function suggest(documentPaths: string[] = []) {
    if (isSuggesting) return;
    setIsSuggesting(true);
    setSuggestError(null);
    try {
      const result = await projectApi.createDescriptionDraft(project.id, documentPaths);
      setDraft(result);
      setName(result.name);
      setDescription(result.description);
    } catch (err) {
      setSuggestError(err);
    } finally {
      setIsSuggesting(false);
    }
  }

  // 레포로 시작했으면 들어오자마자 README로 한 번 추천받는다. StrictMode의 두 번 실행에도 한 번만 부른다.
  useEffect(() => {
    if (!repositoryFullName || autoSuggested.current) return;
    autoSuggested.current = true;
    void suggest();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 단계에 들어올 때 한 번만
  }, [repositoryFullName]);

  async function loadDocuments() {
    if (isLoadingDocuments) return;
    setIsLoadingDocuments(true);
    try {
      setDocuments(await githubApi.listRepositoryDocuments(project.id));
    } catch (err) {
      toast.error(describeApiError(err, "레포 문서 목록을 불러오지 못했어요"));
    } finally {
      setIsLoadingDocuments(false);
    }
  }

  function togglePick(path: string) {
    setPicked((prev) =>
      prev.includes(path)
        ? prev.filter((p) => p !== path)
        : prev.length >= DOCUMENT_PICK_MAX
          ? prev
          : [...prev, path]
    );
  }

  async function handleFile(file: File) {
    let text: string;
    try {
      text = (await file.text()).replace(/^﻿/, "").trim();
    } catch {
      toast.error("파일을 읽지 못했어요");
      return;
    }
    if (!text) {
      toast.error("파일 내용이 비어 있어요");
      return;
    }
    const truncated = text.length > PROJECT_DESCRIPTION_MAX;
    setDescription(truncated ? text.slice(0, PROJECT_DESCRIPTION_MAX) : text);
    setGenerateError(null);
    const heading = firstHeading(text);
    if (!name.trim() && heading) setName(heading.slice(0, PROJECT_NAME_MAX));
    setUploadNote(
      truncated
        ? `${file.name}이(가) ${PROJECT_DESCRIPTION_MAX.toLocaleString()}자를 넘어 앞부분만 넣었어요. 핵심 내용이 빠지지 않았는지 확인해 주세요.`
        : `${file.name} 내용을 설명에 넣었어요.`
    );
  }

  /** 고친 제목·설명을 저장한다(바뀐 게 없으면 요청하지 않는다). 실패하면 null */
  async function saveProject(): Promise<Project | null> {
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    try {
      if (trimmedName === project.name && trimmedDescription === (project.description ?? "")) {
        return project;
      }
      const fields = await projectApi.update(project.id, {
        name: trimmedName,
        description: trimmedDescription,
      });
      const saved = { ...project, ...fields };
      onProjectSaved(saved);
      return saved;
    } catch (err) {
      toast.error(describeApiError(err, "프로젝트 정보를 저장하지 못했어요"));
      return null;
    }
  }

  async function handleGenerate() {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setGenerateError(null);
    const target = await saveProject();
    if (!target) {
      setIsSubmitting(false);
      return;
    }
    try {
      const result = await projectApi.generateTasks(target.id, description.trim());
      setGenerated(result.tasks);
      toast.success(`Task ${countTaskNodes(result.tasks)}개를 만들었어요`);
    } catch (err) {
      setGenerateError(err);
      toast.error(describeApiError(err, "AI Task 생성에 실패했어요"));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSkipTasks() {
    if (isSubmitting) return;
    setIsSubmitting(true);
    const target = await saveProject();
    setIsSubmitting(false);
    if (target) onNext();
  }

  async function handleRepositoryDraft() {
    if (isSubmitting) return;
    setIsSubmitting(true);
    const target = await saveProject();
    setIsSubmitting(false);
    if (target) router.push(`/projects/${target.id}/tasks/from-repository`);
  }

  const canRetry = generateError === null || isRetryable(generateError);
  const busy = isSubmitting || isSuggesting;
  const ready = name.trim().length > 0 && description.trim().length > 0;

  if (generated) {
    return (
      <Card className="border-border bg-card">
        <CardHeader>
          <h2 className="text-heading-card font-medium text-muted-foreground">2단계 · AI가 만든 Task 확인</h2>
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
          <div className="flex justify-end">
            <Button onClick={onNext} className="bg-primary text-primary-foreground hover:bg-primary/90">
              다음: 초기 설정
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <h2 className="text-heading-card font-medium text-muted-foreground">2단계 · 프로젝트 설명</h2>
        <p className="text-sm text-muted-foreground">
          {repositoryFullName}의 README와 문서를 읽고 제목과 설명을 추천해 드려요. 확인하고 고쳐 주세요. README가
          없는 새 레포라면 직접 적거나 기획안(.md)을 불러오세요.
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        {repositoryFullName && (
          <section aria-label="AI 추천" className="space-y-3 rounded-md border border-border bg-secondary/30 p-3">
            {isSuggesting ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" />
                AI가 레포 문서를 읽고 있어요...
              </p>
            ) : suggestError !== null ? (
              <div role="alert" className="flex items-start gap-2 text-sm text-muted-foreground">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <span>
                  {describeApiError(suggestError, "추천을 받지 못했어요")} 직접 적거나 다시 시도할 수 있어요.
                </span>
              </div>
            ) : draft ? (
              <div className="space-y-1 text-sm text-muted-foreground">
                <p className="flex items-center gap-2 text-foreground">
                  <Sparkles className="h-4 w-4 text-primary" />
                  AI 추천을 채웠어요. 읽은 자료:{" "}
                  {[draft.readme?.path, ...draft.documents.map((d) => d.path)].filter(Boolean).join(", ")}
                </p>
                {draft.skippedDocuments.length > 0 && (
                  <p>
                    읽지 못한 문서:{" "}
                    {draft.skippedDocuments
                      .map((d) => `${d.path}(${SKIP_REASON_LABEL[d.reason] ?? d.reason})`)
                      .join(", ")}
                  </p>
                )}
              </div>
            ) : null}

            {documents === null ? (
              <Button
                variant="outline"
                size="sm"
                className="gap-2 border-border"
                onClick={loadDocuments}
                disabled={isLoadingDocuments || busy}
              >
                {isLoadingDocuments ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                문서를 더 골라 다시 추천받기
              </Button>
            ) : documents.files.length === 0 ? (
              <p className="text-sm text-muted-foreground">README 말고 고를 수 있는 .md·.txt 문서가 없어요.</p>
            ) : (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-foreground">
                  함께 읽을 문서 (최대 {DOCUMENT_PICK_MAX}개, {picked.length}개 선택)
                </legend>
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {documents.files.map((file) => {
                    const checked = picked.includes(file.path);
                    return (
                      <label key={file.path} className="flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy || (!checked && picked.length >= DOCUMENT_PICK_MAX)}
                          onChange={() => togglePick(file.path)}
                          className="h-4 w-4 accent-primary"
                        />
                        <span className="truncate">{file.path}</span>
                      </label>
                    );
                  })}
                </div>
                <Button
                  size="sm"
                  className="gap-2 bg-gradient-to-r from-primary to-ai-gradient-end text-primary-foreground hover:opacity-90"
                  onClick={() => suggest(picked)}
                  disabled={busy}
                >
                  <Sparkles className="h-4 w-4" />
                  고른 문서로 다시 추천받기
                </Button>
              </fieldset>
            )}
            {documents === null && suggestError !== null && (
              <Button variant="ghost" size="sm" onClick={() => suggest(picked)} disabled={busy}>
                다시 시도
              </Button>
            )}
          </section>
        )}

        <div className="space-y-2">
          <Label htmlFor="project-name">프로젝트 이름</Label>
          <Input
            id="project-name"
            placeholder="예: GitVide"
            maxLength={PROJECT_NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy || generated !== null}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-end justify-between gap-2">
            <Label htmlFor="project-description">프로젝트 설명</Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2 border-border"
              onClick={() => fileInput.current?.click()}
              disabled={busy}
            >
              <Upload className="h-4 w-4" />
              기획안 .md 불러오기
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              aria-label="기획안 파일"
              className="sr-only"
              tabIndex={-1}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void handleFile(file);
              }}
            />
          </div>
          <Textarea
            id="project-description"
            rows={8}
            maxLength={PROJECT_DESCRIPTION_MAX}
            placeholder="어떤 서비스를 만들고 싶은지, 누가 쓰는지, 주요 기능은 무엇인지 적어 주세요."
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setGenerateError(null);
            }}
            disabled={busy}
          />
          <div className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span aria-live="polite">{uploadNote}</span>
            <span>
              {description.length.toLocaleString()} / {PROJECT_DESCRIPTION_MAX.toLocaleString()}자
            </span>
          </div>
        </div>

        {generateError !== null && (
          <div className="flex items-start gap-2 rounded-md border border-border bg-secondary/40 p-3 text-sm text-muted-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <span>
              프로젝트는 저장됐지만 AI Task 생성에 실패했어요.
              {canRetry ? " 설명을 확인하고 다시 시도하거나," : ""} Task 없이 다음 단계로 넘어갈 수 있어요.
            </span>
          </div>
        )}

        <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center">
          <Button
            variant="outline"
            onClick={handleSkipTasks}
            disabled={!name.trim() || busy}
            className="border-border sm:ml-auto"
          >
            Task 없이 다음
          </Button>
          {repositoryFullName && (
            <Button variant="outline" onClick={handleRepositoryDraft} disabled={!name.trim() || busy} className="border-border">
              README·Issue로 Task 만들기
            </Button>
          )}
          <Button
            onClick={handleGenerate}
            disabled={!ready || busy || !canRetry}
            className="gap-2 bg-gradient-to-r from-primary to-ai-gradient-end text-primary-foreground hover:opacity-90"
          >
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {isSubmitting ? "처리하는 중..." : generateError !== null ? "AI Task 생성 다시 시도" : "설명으로 AI Task 만들기"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
