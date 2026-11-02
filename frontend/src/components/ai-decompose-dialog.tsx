"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError, isRetryable } from "@/lib/api-error-messages";
import { projectApi } from "@/lib/services/project";
import type { GeneratedTaskNode } from "@/lib/domains/task";
import { countTaskNodes } from "@/lib/task-tree";

/** AI가 생성해 이미 저장된 트리를 읽기 전용으로 보여준다. 수정은 Task Tree에서 한다. */
export function GeneratedTaskList({ nodes }: { nodes: GeneratedTaskNode[] }) {
  return (
    <ul className="space-y-1">
      {nodes.map((node, index) => (
        <li key={`${index}-${node.title}`}>
          <span className="text-sm text-foreground">{node.title}</span>
          {node.children.length > 0 && (
            <div className="mt-1 border-l border-border pl-4">
              <GeneratedTaskList nodes={node.children} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * AI Task 생성 다이얼로그. 4주차에 확정된 계약(팀원 B 구현)은 서버가 호출 즉시 저장하는
 * 방식이라, 저장 전 초안을 고르는 단계 없이 "생성 → 저장된 결과 확인"으로 끝난다.
 * 생성이 끝나면 onGenerated로 알려 호출부가 Task 목록을 다시 불러오게 한다.
 */
export function AiDecomposeDialog({
  open,
  onOpenChange,
  projectId,
  onGenerated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  onGenerated: () => void | Promise<void>;
}) {
  const [description, setDescription] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generated, setGenerated] = useState<GeneratedTaskNode[] | null>(null);
  const [blocked, setBlocked] = useState(false);

  async function handleGenerate() {
    if (isGenerating) return;
    setIsGenerating(true);
    try {
      const result = await projectApi.generateTasks(projectId, description);
      setGenerated(result.tasks);
      toast.success(`AI가 Task ${countTaskNodes(result.tasks)}개를 만들어 저장했어요`);
      await onGenerated();
    } catch (err) {
      toast.error(describeApiError(err, "AI Task 생성에 실패했어요"));
      // 호출 한도 초과처럼 바로 다시 눌러도 같은 결과인 오류는 버튼을 잠근다.
      setBlocked(!isRetryable(err));
    } finally {
      setIsGenerating(false);
    }
  }

  function handleOpenChange(next: boolean) {
    // 생성 중에 닫으면 저장은 되는데 결과를 못 본 채 끝나므로 막는다.
    if (isGenerating && !next) return;
    if (!next) {
      setDescription("");
      setGenerated(null);
      setBlocked(false);
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>AI 기능 분해</DialogTitle>
          <DialogDescription>
            어떤 기능을 만들고 싶은지 설명하면 AI가 Task로 분해해 바로 저장해요.
          </DialogDescription>
        </DialogHeader>

        {generated ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-foreground">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              Task {countTaskNodes(generated)}개를 저장했어요
            </p>
            <div className="max-h-80 overflow-y-auto rounded-md border border-border bg-secondary/40 p-3">
              <GeneratedTaskList nodes={generated} />
            </div>
            <p className="text-xs text-muted-foreground">
              제목·담당자·상태는 Task Tree에서 바로 수정하거나 삭제할 수 있어요.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ai-decompose-description">기능 설명</Label>
              <Textarea
                id="ai-decompose-description"
                rows={4}
                placeholder="예: GitHub Repository를 연동하고 Issue/PR을 조회하는 기능이 필요해요"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  setBlocked(false);
                }}
                disabled={isGenerating}
              />
            </div>

            <Button
              onClick={handleGenerate}
              disabled={!description.trim() || isGenerating || blocked}
              className="w-full gap-2 bg-gradient-to-r from-primary to-ai-gradient-end text-primary-foreground hover:opacity-90"
            >
              {isGenerating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {isGenerating ? "AI가 Task를 만드는 중..." : "AI로 Task 생성하기"}
            </Button>
          </div>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isGenerating}
            className="border-border"
          >
            {generated ? "닫기" : "취소"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
