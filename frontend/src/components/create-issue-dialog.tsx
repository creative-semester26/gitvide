"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Info,
  Loader2,
  RotateCw,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { MarkdownPreview } from "@/components/markdown-preview";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError } from "@/lib/api-error-messages";
import { githubApi, type CreatedIssue } from "@/lib/services/github";
import { cn } from "@/lib/utils";

const TITLE_MAX = 256;
const BODY_MAX = 60000;
/** 확인 단계가 나타난 뒤 이 시간 안의 "그래도 만들기" 클릭은 무시한다(더블클릭 방지). */
const CONFIRM_GUARD_MS = 400;

type Step = "edit" | "confirm" | "done";

/**
 * Task로 GitHub Issue를 만드는 대화 상자(11회차 D). 서버 초안을 받아 사용자가 고친 뒤 만든다.
 * "AI로 초안 쓰기"는 팀원 B의 AI 초안 API를 부른다(11회차 C 연결, 실패하면 기본 초안 유지).
 * Issue/PR 화면이 쓰고, Task Tree의 진입 버튼(11회차 C)도 같은 부품을 쓴다.
 *
 * - 서버는 같은 Task로 Issue를 또 만드는 것을 막지 않으므로, 이미 연결된 Issue/PR이 있으면
 *   (linkedCount > 0) 만들기 직전에 한 번 더 묻는다. 만든 Issue는 실제 저장소에 남는다.
 * - 본문 끝의 `Task: <id>` 줄은 이 Issue를 처리하는 PR을 동기화가 자동 매핑할 때 쓰인다.
 */
export function CreateIssueDialog({
  task,
  linkedCount,
  open,
  onOpenChange,
  onCreated,
}: {
  task: { id: string; title: string } | null;
  linkedCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (result: CreatedIssue) => void;
}) {
  const [busy, setBusy] = useState(false);

  function handleOpenChange(next: boolean) {
    // 만드는 중에 닫으면 결과를 볼 수 없으므로 막는다.
    if (busy) return;
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>GitHub Issue 만들기</DialogTitle>
          <DialogDescription>
            {task
              ? `"${task.title}" Task로 연결 저장소에 Issue를 만들고 이 Task에 연결해요.`
              : null}
          </DialogDescription>
        </DialogHeader>
        {/* 열 때마다(Task마다) 새로 마운트해 이전 입력·결과가 남지 않게 한다. */}
        {open && task && (
          <IssueForm
            key={task.id}
            taskId={task.id}
            linkedCount={linkedCount}
            onBusyChange={setBusy}
            onClose={() => handleOpenChange(false)}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function IssueForm({
  taskId,
  linkedCount,
  onBusyChange,
  onClose,
  onCreated,
}: {
  taskId: string;
  linkedCount: number;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
  onCreated?: (result: CreatedIssue) => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [draftState, setDraftState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [draftAttempt, setDraftAttempt] = useState(0);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [step, setStep] = useState<Step>("edit");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CreatedIssue | null>(null);
  // AI 초안(팀원 B 11회차, 11회차 C 연결). 기본 초안을 먼저 보여주고, 누를 때만 AI를 부른다(호출 한도).
  const [aiState, setAiState] = useState<"idle" | "loading" | "done">("idle");
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  // AI 초안이 덮어쓰기 전 내용. 사용자가 고친 글을 잃지 않게 한 번 되돌릴 수 있다. 다시 고치면 지운다.
  const [beforeAi, setBeforeAi] = useState<{
    title: string;
    body: string;
    aiState: "idle" | "done";
  } | null>(null);
  // 같은 이벤트 루프에서 두 번 눌러도 상태가 반영되기 전이라 막히지 않으므로 ref로 한 번 더 막는다.
  const inFlight = useRef(false);
  // AI 호출 한도를 쓰므로 초안 만들기(레포 분해 화면)와 같게 ref로도 연타를 막는다.
  const aiInFlight = useRef(false);
  const confirmShownAt = useRef(0);
  // 확인 단계에서는 확인 문구를 읽기 전에 Enter로 바로 만들지 않도록 "돌아가기"에 포커스를 둔다.
  const backButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (step === "confirm") backButtonRef.current?.focus();
  }, [step]);

  useEffect(() => {
    let cancelled = false;
    githubApi
      .getIssueDraft(taskId)
      .then((draft) => {
        if (cancelled) return;
        setTitle(draft.title);
        setBody(draft.body);
        setDraftState("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        setDraftError(describeApiError(err, "잠시 후 다시 시도해 주세요"));
        setDraftState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [taskId, draftAttempt]);

  async function fillWithAi() {
    if (aiState === "loading" || aiInFlight.current) return;
    aiInFlight.current = true;
    const previous = { title, body, aiState };
    setAiState("loading");
    setAiNotice(null);
    try {
      const draft = await githubApi.getIssueAiDraft(taskId);
      setTitle(draft.title);
      setBody(draft.body);
      setAiState("done");
      // 되돌리기는 늘 사용자가 마지막으로 직접 쓴 내용으로 간다. 다시 쓰기로 AI 초안끼리 바뀌어도 유지한다.
      setBeforeAi((kept) =>
        kept ?? (previous.title !== draft.title || previous.body !== draft.body ? previous : null)
      );
      setAiNotice(
        draft.source.readmeIncluded
          ? "AI가 Task와 저장소 README를 읽고 쓴 초안이에요. 만들기 전에 내용을 확인해 주세요."
          : "AI가 Task 내용으로 쓴 초안이에요(README는 읽지 못했어요). 만들기 전에 내용을 확인해 주세요."
      );
    } catch (err) {
      // 실패하면 기본 초안을 그대로 둔다(docs/api/api-github.md "AI로 Issue 초안 만들기" 화면 흐름 1).
      setAiState(previous.aiState);
      const kept = previous.aiState === "done" ? "지금 초안을" : "기본 초안을";
      setAiNotice(`AI 초안을 만들지 못해 ${kept} 그대로 둘게요. ${describeApiError(err, "")}`.trim());
    } finally {
      aiInFlight.current = false;
    }
  }

  function undoAi() {
    if (!beforeAi) return;
    setTitle(beforeAi.title);
    setBody(beforeAi.body);
    setAiState(beforeAi.aiState);
    setBeforeAi(null);
    setAiNotice("AI 초안 전 내용으로 되돌렸어요.");
  }

  function retryDraft() {
    setDraftState("loading");
    setDraftAttempt((n) => n + 1);
  }

  const taskLine = `Task: ${taskId}`;
  const missingTaskLine = draftState === "ready" && !body.includes(taskLine);
  const canSubmit =
    draftState === "ready" &&
    !submitting &&
    aiState !== "loading" &&
    title.trim().length > 0 &&
    title.length <= TITLE_MAX &&
    body.length <= BODY_MAX;

  async function create() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    onBusyChange(true);
    setError(null);
    try {
      const created = await githubApi.createIssueFromTask(taskId, {
        title: title.trim(),
        body,
      });
      setResult(created);
      setStep("done");
      onCreated?.(created);
    } catch (err) {
      setStep("edit");
      setError(describeApiError(err, "Issue를 만들지 못했어요"));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
      onBusyChange(false);
    }
  }

  function handleSubmit() {
    if (!canSubmit) return;
    if (linkedCount > 0 && step === "edit") {
      // 더블클릭의 두 번째 클릭이 같은 자리에 나타난 "그래도 만들기"를 누르지 않도록 잠시 막는다.
      confirmShownAt.current = Date.now();
      setStep("confirm");
      return;
    }
    void create();
  }

  function confirmCreate() {
    if (Date.now() - confirmShownAt.current < CONFIRM_GUARD_MS) return;
    void create();
  }

  return (
    <>
      {step === "done" && result ? (
        <div className="space-y-3">
          <p className="text-body font-medium text-foreground">
            #{result.issue.number} Issue를 만들었어요
          </p>
          <p className="text-sm text-muted-foreground">
            이 Task에 연결했어요. PR 본문에{" "}
            <code className="font-mono">{taskLine}</code>을 넣으면 동기화 때
            PR도 자동으로 연결돼요.
          </p>
          <a
            href={result.issue.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ExternalLink aria-hidden className="h-4 w-4" />
            GitHub에서 보기
          </a>
        </div>
      ) : draftState === "loading" ? (
        <div
          className="flex items-center gap-2 py-8 text-sm text-muted-foreground"
          role="status"
        >
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
          초안을 불러오는 중...
        </div>
      ) : draftState === "error" ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <AlertCircle aria-hidden className="h-6 w-6 text-muted-foreground" />
          <p className="text-body font-medium text-foreground">
            초안을 불러오지 못했어요
          </p>
          {draftError && <p className="text-sm text-muted-foreground">{draftError}</p>}
          <Button
            variant="outline"
            onClick={retryDraft}
            className="gap-2 border-border"
          >
            <RotateCw aria-hidden className="h-4 w-4" />
            다시 시도
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-secondary/40 px-3 py-2">
            <p className="text-sm text-muted-foreground">
              {aiState === "done" ? "AI 초안을 채웠어요" : "기본 초안이에요. AI가 할 일·완료 조건을 채울 수 있어요"}
            </p>
            <Button
              size="sm"
              onClick={fillWithAi}
              disabled={aiState === "loading" || submitting}
              className="gap-1.5 bg-gradient-to-r from-primary to-ai-gradient-end text-primary-foreground hover:opacity-90"
            >
              {aiState === "loading" ? (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles aria-hidden className="h-4 w-4" />
              )}
              {aiState === "loading" ? "AI가 쓰는 중..." : aiState === "done" ? "AI로 다시 쓰기" : "AI로 초안 쓰기"}
            </Button>
          </div>
          <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 empty:hidden">
            {aiNotice && <p className="text-xs text-muted-foreground">{aiNotice}</p>}
            {beforeAi && aiState !== "loading" && (
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={undoAi}
                className="h-auto min-h-6 px-0 text-xs"
              >
                AI 초안 전으로 되돌리기
              </Button>
            )}
          </div>
          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="issue-title">제목</Label>
              <span
                className={cn(
                  "text-xs",
                  title.length > TITLE_MAX
                    ? "text-destructive"
                    : "text-muted-foreground",
                )}
              >
                {title.length}/{TITLE_MAX}
              </span>
            </div>
            <Input
              id="issue-title"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setBeforeAi(null);
              }}
              disabled={submitting || aiState === "loading"}
              aria-invalid={
                title.trim().length === 0 || title.length > TITLE_MAX
              }
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="issue-body">본문</Label>
              <div
                className="flex gap-1"
                role="group"
                aria-label="본문 보기 방식"
              >
                {(["작성", "미리보기"] as const).map((label) => {
                  const pressed = (label === "미리보기") === preview;
                  return (
                    <Button
                      key={label}
                      type="button"
                      size="sm"
                      variant={pressed ? "secondary" : "ghost"}
                      aria-pressed={pressed}
                      onClick={() => setPreview(label === "미리보기")}
                    >
                      {label}
                    </Button>
                  );
                })}
              </div>
            </div>
            {/* 미리보기 중에도 라벨이 가리키는 입력칸이 남도록 숨기기만 한다. */}
            <Textarea
              id="issue-body"
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setBeforeAi(null);
              }}
              disabled={submitting || aiState === "loading"}
              rows={12}
              // 기본 Textarea는 내용만큼 늘어난다(field-sizing-content). 긴 AI 초안이면 대화 상자가 화면 밖으로
              // 밀려 만들기 버튼이 안 보이므로 미리보기와 같은 높이에서 멈추고 안에서 스크롤한다.
              className={cn("max-h-80 overflow-y-auto text-sm", preview && "hidden")}
              aria-describedby={
                missingTaskLine ? "issue-body-task-line" : undefined
              }
            />
            {preview && (
              // 원문 HTML은 그리지 않는다(MarkdownPreview 안전 장치 참고). GitHub 표시와 세부 모양은 조금 다를 수 있다.
              <MarkdownPreview
                data-testid="issue-body-preview"
                source={body}
                className="max-h-80 min-h-40 overflow-y-auto rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground"
              />
            )}
            <p className="text-xs text-muted-foreground">
              {body.length.toLocaleString()}/{BODY_MAX.toLocaleString()}자 ·
              마크다운 서식은 미리보기에서 확인할 수 있어요
            </p>
            {missingTaskLine && (
              <p
                id="issue-body-task-line"
                className="flex items-start gap-1.5 text-xs text-foreground"
              >
                <Info
                  aria-hidden
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                />
                본문의 <code className="font-mono">{taskLine}</code> 줄은 PR
                자동 연결에 쓰이는 줄이에요. 지워도 Issue는 이 Task에 연결돼요.
              </p>
            )}
          </div>

          {step === "confirm" && (
            <p
              className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground"
              role="status"
            >
              이미 연결된 Issue/PR이 {linkedCount}건 있어요. 그래도 만들까요?
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      )}

      <DialogFooter>
        {step === "done" ? (
          <Button onClick={onClose}>닫기</Button>
        ) : step === "confirm" ? (
          <>
            <Button
              variant="outline"
              onClick={() => setStep("edit")}
              disabled={submitting}
              className="border-border"
              ref={backButtonRef}
            >
              돌아가기
            </Button>
            <Button
              onClick={confirmCreate}
              disabled={!canSubmit}
              className="gap-2"
            >
              {submitting && (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              )}
              그래도 만들기
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              onClick={onClose}
              disabled={submitting}
              className="border-border"
            >
              취소
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="gap-2"
            >
              {submitting && (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              )}
              GitHub에 Issue 만들기
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}
