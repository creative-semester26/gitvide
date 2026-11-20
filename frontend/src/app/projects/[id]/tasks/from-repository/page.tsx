"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ListTree, RotateCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { RepoNotLinkedState } from "@/components/repo-not-linked-state";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api";
import { describeApiError } from "@/lib/api-error-messages";
import type { RepositoryTaskDraft } from "@/lib/domains/github";
import {
  countDescendants,
  countNodes,
  focusTargetAfterRemove,
  countInvalidTitles,
  removeNode,
  renameNode,
  toEditable,
  toRequest,
  unlinkedIssues,
  unlinkIssue,
  type EditableDraftNode,
} from "@/lib/repository-draft";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "./confirm-dialog";
import { DocumentPicker, DraftDocumentsSummary } from "./document-picker";
import { DraftEditor, draftTitleInputId, UnlinkedIssues } from "./draft-editor";

/**
 * "이 레포로 Task Tree 만들기" 확인 화면(11회차 D, 설계 frontend/docs/specs/2026-11-14-member-d-precomplete-design.md).
 * 초안 받기 → 다듬기(제목·지우기·Issue 빼기) → 저장. 서버 계약은 docs/api/api-github.md(팀원 B, 협의 전 초안).
 * 초안은 AI 호출 횟수를 쓰므로 페이지에 들어왔다고 부르지 않고, 사용자가 버튼을 눌러야 부른다.
 */

type Loaded = { repositoryFullName: string | null; taskCount: number };
type SaveError = { message: string; blocked: boolean; treeNotEmpty: boolean };
type Confirm =
  | { kind: "remove"; node: EditableDraftNode; descendants: number }
  | { kind: "regenerate" };

function tasksPath(projectId: string) {
  return `/projects/${projectId}/tasks`;
}

/**
 * 저장 오류 문구. Issue 하나가 문제인 오류(없어짐·PR·이미 매핑됨)는 서버 message에 번호가 들어 있으므로
 * 그대로 보여 주고, 공통 문구의 "새로고침" 대신 그 연결을 빼고 다시 저장하라고 안내한다(새로고침하면 고친 내용이 사라진다).
 */
function describeSaveError(err: unknown) {
  if (err instanceof ApiError && err.is("GITHUB_ITEM_NOT_FOUND", "LINK_ALREADY_EXISTS")) {
    return `${err.message} 그 Issue의 연결을 빼고 다시 저장해 주세요.`;
  }
  return describeApiError(err, "저장하지 못했어요. 잠시 후 다시 시도해 주세요");
}

function describeDraftError(err: unknown) {
  // 초안 400은 "README와 열린 Issue가 모두 없음" 하나뿐이다(AI 호출 횟수를 쓰지 않음).
  if (err instanceof ApiError && err.is("VALIDATION_ERROR")) {
    return "README도 열린 Issue도 없어 초안을 만들 수 없어요";
  }
  return describeApiError(err, "초안을 만들지 못했어요. 잠시 후 다시 시도해 주세요");
}

const EMPTY_TREE_ID = "draft-empty-tree";
const SAVE_BLOCKED_ID = "draft-save-blocked";

/** 포커스를 둘 제목칸. 남은 Task가 없으면 빈 트리 안내로 */
function titleElement(key: string | null): HTMLElement | null {
  return document.getElementById(key ? draftTitleInputId(key) : EMPTY_TREE_ID);
}

function focusTitle(key: string | null) {
  titleElement(key)?.focus();
}

function countLinkedBelow(node: EditableDraftNode): number {
  return node.children.reduce(
    (sum, child) => sum + child.issueNumbers.length + countLinkedBelow(child),
    0
  );
}

function sourceSummary(draft: RepositoryTaskDraft) {
  const { readmeIncluded, issueCount } = draft.source;
  if (readmeIncluded && issueCount > 0) return `README와 열린 Issue ${issueCount}건을 읽었어요`;
  if (readmeIncluded) return "README를 읽었어요 (열린 Issue 없음)";
  return `열린 Issue ${issueCount}건을 읽었어요 (README 없음)`;
}

function hasAdjustments(draft: RepositoryTaskDraft) {
  const a = draft.adjustments;
  return (
    a.invalidIssueNumbers.length +
      a.duplicateIssueNumbers.length +
      a.emptyTitleCount +
      a.truncatedTitleCount +
      a.depthLimitedCount +
      a.droppedTaskCount >
    0
  );
}

export default function RepositoryTaskDraftPage({
  params,
}: PageProps<"/projects/[id]/tasks/from-repository">) {
  const { id } = use(params);
  const router = useRouter();

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const [draft, setDraft] = useState<RepositoryTaskDraft | null>(null);
  const [nodes, setNodes] = useState<EditableDraftNode[]>([]);
  const [generating, setGenerating] = useState(false);
  // 같은 이벤트 루프의 연타는 state가 반영되기 전이라 막히지 않으므로 ref로 한 번 더 막는다(AI 호출 한도).
  const generateInFlight = useRef(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  // 초안에 함께 읽을 문서(B 11회차). 다시 만들기도 같은 선택을 쓴다.
  const [documentPaths, setDocumentPaths] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const saveInFlight = useRef(false);
  // 대화 상자 내용은 닫혀도 남겨, 닫히는 애니메이션 동안 다른 종류 문구로 깜빡이지 않게 한다.
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 지우기·Issue 빼기로 누르던 버튼이 사라지면 포커스를 옮길 제목칸과 화면 낭독기 알림
  const [focusRequest, setFocusRequest] = useState<{ key: string | null; seq: number } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // undefined: 옮길 포커스 없음(대화 상자 기본 동작), null: 남은 Task 없음
  const pendingFocusKey = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!focusRequest) return;
    focusTitle(focusRequest.key);
  }, [focusRequest]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([projectApi.get(id), projectApi.tasks(id)])
      .then(([project, tasks]) => {
        if (cancelled) return;
        setLoaded({ repositoryFullName: project.repositoryFullName, taskCount: tasks.length });
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id, loadAttempt]);

  // 입력칸 이름은 고치는 동안 바뀌지 않게 초안의 원래 제목으로 고정한다.
  const originalTitles = useMemo(() => {
    const map = new Map<string, string>();
    const walk = (list: EditableDraftNode[]) =>
      list.forEach((node) => {
        map.set(node.key, node.title.trim() || "제목 없는 Task");
        walk(node.children);
      });
    if (draft) walk(toEditable(draft.tasks));
    return map;
  }, [draft]);

  const issueTitles = useMemo(
    () => new Map(draft?.issues.map((issue) => [issue.number, issue.title]) ?? []),
    [draft]
  );

  function retryLoad() {
    setLoadError(false);
    setLoaded(null);
    setLoadAttempt((n) => n + 1);
  }

  async function generate() {
    if (generateInFlight.current) return;
    generateInFlight.current = true;
    setGenerating(true);
    setDraftError(null);
    try {
      const next = await githubApi.createRepositoryTaskDraft(id, documentPaths);
      setDraft(next);
      setNodes(toEditable(next.tasks));
      setSaveError(null);
    } catch (err) {
      // 다시 만들기가 실패하면 고치던 초안은 그대로 둔다.
      setDraftError(describeDraftError(err));
    } finally {
      generateInFlight.current = false;
      setGenerating(false);
    }
  }

  async function save() {
    if (!draft || saveInFlight.current) return;
    saveInFlight.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await githubApi.applyRepositoryTaskDraft(id, {
        repositoryFullName: draft.repositoryFullName,
        tasks: toRequest(nodes),
      });
      toast.success(
        `Task ${result.createdTaskCount}개와 Issue 연결 ${result.createdLinkCount}건을 저장했어요`
      );
      router.push(tasksPath(id));
      // 이동이 끝날 때까지 다시 누르지 못하게 inFlight를 풀지 않는다.
      return;
    } catch (err) {
      const treeNotEmpty = err instanceof ApiError && err.is("TASK_TREE_NOT_EMPTY");
      const mismatch = err instanceof ApiError && err.is("REPOSITORY_MISMATCH");
      setSaveError({
        message: treeNotEmpty
          ? "그 사이 Task가 생겼어요. 레포로 만들기는 Task가 없는 프로젝트에서만 할 수 있어요"
          : describeSaveError(err),
        blocked: treeNotEmpty || mismatch,
        treeNotEmpty,
      });
    }
    saveInFlight.current = false;
    setSaving(false);
  }

  function removeAndAnnounce(node: EditableDraftNode) {
    const target = focusTargetAfterRemove(nodes, node.key);
    setNodes((prev) => removeNode(prev, node.key));
    const name = node.title.trim() || "제목 없는 Task";
    const moved = node.issueNumbers.length + countLinkedBelow(node);
    setAnnouncement(
      `${name}을(를) 지웠어요` + (moved > 0 ? `. Issue ${moved}건은 연결 안 된 Issue로 옮겼어요` : "")
    );
    return target;
  }

  function requestRemove(node: EditableDraftNode) {
    const descendants = countDescendants(node);
    if (descendants === 0) {
      const target = removeAndAnnounce(node);
      setFocusRequest((prev) => ({ key: target, seq: (prev?.seq ?? 0) + 1 }));
      return;
    }
    openConfirm({ kind: "remove", node, descendants });
  }

  function unlinkAndFocus(key: string, issueNumber: number) {
    setNodes((prev) => unlinkIssue(prev, key, issueNumber));
    setAnnouncement(`#${issueNumber} 연결을 뺐어요`);
    setFocusRequest((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }));
  }

  function openConfirm(next: Confirm) {
    setConfirm(next);
    setConfirmOpen(true);
  }

  function confirmAction() {
    if (!confirm || !confirmOpen) return;
    if (confirm.kind === "remove") {
      // 대화 상자를 연 버튼이 사라지므로, 닫힌 뒤 포커스는 finalFocus로 이웃 제목칸에 둔다.
      pendingFocusKey.current = removeAndAnnounce(confirm.node);
    } else {
      void generate();
    }
    setConfirmOpen(false);
  }

  const busy = generating || saving;
  const total = countNodes(nodes);
  const invalidCount = countInvalidTitles(nodes);
  const invalid = invalidCount > 0;
  const canSave = !!draft && total > 0 && !invalid && !busy && !saveError?.blocked;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-2 text-heading-page font-semibold text-foreground">
        레포로 Task Tree 만들기
      </h1>
      <p className="mb-6 text-sm text-muted-foreground">
        AI가 만든 초안을 확인하고 고친 뒤 저장해요. Task 추가·이동은 저장한 뒤 Task Tree에서 할 수 있어요.
      </p>

      {loadError && (
        <EmptyState
          icon={AlertCircle}
          title="프로젝트 정보를 불러오지 못했어요"
          description="잠시 후 다시 시도해 주세요"
          action={
            <Button variant="outline" onClick={retryLoad} className="gap-2 border-border">
              <RotateCw aria-hidden className="h-4 w-4" />
              다시 시도
            </Button>
          }
        />
      )}

      {!loadError && loaded === null && <Skeleton className="h-64 w-full" />}

      {loaded && !loaded.repositoryFullName && <RepoNotLinkedState projectId={id} />}

      {loaded?.repositoryFullName && loaded.taskCount > 0 && (
        <EmptyState
          icon={ListTree}
          title="이미 Task가 있는 프로젝트예요"
          description="레포로 Task Tree 만들기는 Task가 없는 프로젝트에서만 할 수 있어요"
          action={
            <Link href={tasksPath(id)} className={buttonVariants({ variant: "outline" })}>
              Task Tree로 가기
            </Link>
          }
        />
      )}

      {loaded?.repositoryFullName && loaded.taskCount === 0 && (
        <div className="space-y-6">
          {!draft && (
            <Card className="border-border bg-card">
              <CardContent className="space-y-4 pt-6">
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">연결된 저장소</p>
                  <p className="font-medium text-foreground">{loaded.repositoryFullName}</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  README와 열린 Issue를 읽어 AI가 Task Tree 초안을 만들어요. AI 호출 1회를 써요.
                  초안은 저장하기 전까지 프로젝트에 반영되지 않아요.
                </p>
                <DocumentPicker
                  projectId={id}
                  selected={documentPaths}
                  onChange={setDocumentPaths}
                  disabled={generating}
                />
                <Button onClick={generate} disabled={generating} className="gap-2">
                  <Sparkles aria-hidden className="h-4 w-4" />
                  {generating ? "초안 만드는 중..." : "초안 만들기"}
                </Button>
              </CardContent>
            </Card>
          )}

          <p aria-live="polite" className="sr-only">
            {generating ? "README와 Issue를 읽고 초안을 만들고 있어요" : ""}
          </p>
          <p role="status" className="sr-only">
            {announcement}
          </p>

          {draftError && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {draftError}
            </p>
          )}

          {draft && (
            <>
              <div className="space-y-1 text-sm text-muted-foreground">
                <p>{sourceSummary(draft)}</p>
                {draft.source.omittedIssueCount > 0 && (
                  <p>
                    열린 Issue가 많아 최근 50건만 읽었어요 (나머지 {draft.source.omittedIssueCount}건은
                    초안에 없어요)
                  </p>
                )}
                {hasAdjustments(draft) && (
                  <p>AI 결과 중 일부(없는 Issue 번호, 너무 긴 제목 등)는 자동으로 고쳐졌어요</p>
                )}
              </div>

              <DraftDocumentsSummary
                documents={draft.documents}
                skipped={draft.skippedDocuments}
              />

              {total > 0 ? (
                <DraftEditor
                  nodes={nodes}
                  labelFor={(key) => originalTitles.get(key) ?? "Task"}
                  issueTitle={(number) => issueTitles.get(number)}
                  onRename={(key, title) => setNodes((prev) => renameNode(prev, key, title))}
                  onRemove={requestRemove}
                  onUnlink={unlinkAndFocus}
                  disabled={busy}
                />
              ) : (
                <p
                  id={EMPTY_TREE_ID}
                  tabIndex={-1}
                  className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground outline-none"
                >
                  Task가 하나 이상 있어야 저장할 수 있어요
                </p>
              )}

              <UnlinkedIssues issues={unlinkedIssues(draft.issues, nodes)} />

              {saveError && (
                <div
                  role="alert"
                  className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  <p>{saveError.message}</p>
                  {saveError.treeNotEmpty && (
                    <Link
                      href={tasksPath(id)}
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "border-border")}
                    >
                      Task Tree로 가기
                    </Link>
                  )}
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
                {invalid && (
                  <p
                    id={SAVE_BLOCKED_ID}
                    className="self-center text-sm text-destructive sm:mr-auto"
                  >
                    제목을 고쳐야 저장할 수 있어요 ({invalidCount}곳)
                  </p>
                )}
                <Button
                  variant="outline"
                  onClick={() => openConfirm({ kind: "regenerate" })}
                  // 409로 막힌 뒤 다시 만들어도 저장할 수 없으므로 AI 호출을 쓰지 않게 막는다.
                  disabled={busy || !!saveError?.blocked}
                  className="border-border"
                >
                  다시 만들기
                </Button>
                <Button
                  onClick={save}
                  disabled={!canSave}
                  aria-describedby={invalid ? SAVE_BLOCKED_ID : undefined}
                >
                  {saving ? "저장하는 중..." : `Task ${total}개 저장`}
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={
          confirm?.kind === "remove"
            ? `"${confirm.node.title.trim() || "제목 없는 Task"}"을(를) 지울까요?`
            : "초안을 다시 만들까요?"
        }
        description={
          confirm?.kind === "remove"
            ? `하위 ${confirm.descendants}개도 함께 지워져요. 붙어 있던 Issue는 연결 안 된 Issue로 옮겨져요.`
            : "고친 내용이 사라지고 AI 호출 1회를 써요."
        }
        confirmLabel={confirm?.kind === "remove" ? "지우기" : "다시 만들기"}
        destructive={confirm?.kind === "remove"}
        onConfirm={confirmAction}
        onCancel={() => setConfirmOpen(false)}
        finalFocus={() => {
          const key = pendingFocusKey.current;
          if (key === undefined) return true;
          pendingFocusKey.current = undefined;
          return titleElement(key) ?? true;
        }}
      />
    </div>
  );
}
