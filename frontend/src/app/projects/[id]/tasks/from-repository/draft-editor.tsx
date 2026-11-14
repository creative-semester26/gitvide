"use client";

import { useId } from "react";
import { Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RepositoryDraftIssue } from "@/lib/domains/github";
import { draftTitleError, type EditableDraftNode } from "@/lib/repository-draft";

/** 편집 후 포커스를 옮길 때 쓰는 제목칸 id */
export function draftTitleInputId(key: string) {
  return `draft-title-${key}`;
}
import { cn } from "@/lib/utils";

type EditorHandlers = {
  /** 입력칸 이름. 고치는 동안 바뀌지 않도록 초안의 원래 제목을 쓴다 */
  labelFor: (key: string) => string;
  issueTitle: (number: number) => string | undefined;
  onRename: (key: string, title: string) => void;
  onRemove: (node: EditableDraftNode) => void;
  onUnlink: (key: string, issueNumber: number) => void;
  disabled: boolean;
};

/**
 * 초안 트리 편집(방식 B): 제목 고치기, Task 지우기(하위 포함), Issue 연결 빼기만 한다.
 * 추가·이동은 저장한 뒤 Task Tree에서 한다.
 */
export function DraftEditor({
  nodes,
  ...handlers
}: { nodes: EditableDraftNode[] } & EditorHandlers) {
  return (
    <ul className="space-y-2" aria-label="Task Tree 초안">
      {nodes.map((node) => (
        <DraftNodeRow key={node.key} node={node} depth={1} {...handlers} />
      ))}
    </ul>
  );
}

function DraftNodeRow({
  node,
  depth,
  ...handlers
}: { node: EditableDraftNode; depth: number } & EditorHandlers) {
  const { labelFor, issueTitle, onRename, onRemove, onUnlink, disabled } = handlers;
  const errorId = useId();
  const error = draftTitleError(node.title);
  const label = labelFor(node.key);
  const name = node.title.trim() || label;

  return (
    <li>
      <div
        className={cn(
          "space-y-2 rounded-md border border-border bg-card p-3",
          depth > 1 && "border-l-2 border-l-primary/40"
        )}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Input
              id={draftTitleInputId(node.key)}
              value={node.title}
              onChange={(event) => onRename(node.key, event.target.value)}
              aria-label={`${label} 제목`}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              disabled={disabled}
              className="h-9"
            />
            {error && (
              <p id={errorId} className="mt-1 text-xs text-destructive">
                {error}
              </p>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onRemove(node)}
            disabled={disabled}
            aria-label={`${name} 지우기`}
            className="size-9 shrink-0 text-muted-foreground hover:text-destructive"
          >
            <Trash2 aria-hidden className="h-4 w-4" />
          </Button>
        </div>

        {node.issueNumbers.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label={`${name}에 연결할 Issue`}>
            {node.issueNumbers.map((number) => (
              <li
                key={number}
                className="flex min-h-7 items-center gap-1 rounded-full border border-border bg-secondary/60 py-0.5 pr-0.5 pl-2.5 text-xs text-foreground"
              >
                <span className="max-w-[16rem] truncate">
                  #{number}
                  {issueTitle(number) ? ` ${issueTitle(number)}` : ""}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => onUnlink(node.key, number)}
                  disabled={disabled}
                  aria-label={`#${number} 연결 빼기`}
                  className="rounded-full text-muted-foreground"
                >
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {node.children.length > 0 && (
        <ul className="mt-2 space-y-2 pl-4 sm:pl-6">
          {node.children.map((child) => (
            <DraftNodeRow key={child.key} node={child} depth={depth + 1} {...handlers} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** 트리 어디에도 연결되지 않은 Issue. 다시 붙이는 기능은 없다(방식 B 범위 밖) */
export function UnlinkedIssues({ issues }: { issues: RepositoryDraftIssue[] }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h2 id={headingId} className="text-heading-card font-medium text-foreground">
        어느 Task에도 연결 안 된 Issue {issues.length}건
      </h2>
      {issues.length === 0 ? (
        <p className="text-sm text-muted-foreground">모든 Issue가 Task에 연결돼 있어요</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            저장해도 매핑되지 않아요. 필요하면 저장한 뒤 Issue/PR 화면에서 연결할 수 있어요.
          </p>
          <ul className="space-y-1">
            {issues.map((issue) => (
              <li key={issue.number} className="text-sm">
                <a
                  href={issue.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-6 items-center rounded-sm text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  #{issue.number} {issue.title}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
