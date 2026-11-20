"use client";

import { useId, useState } from "react";
import { ChevronDown, ExternalLink, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api-error-messages";
import type {
  DraftDocument,
  RepositoryDocumentList,
  SkippedDraftDocument,
} from "@/lib/domains/github";
import {
  MAX_DRAFT_DOCUMENTS,
  filterDocuments,
  formatDocumentSize,
  skipReasonLabel,
  toggleDocument,
} from "@/lib/repository-documents";
import { githubApi } from "@/lib/services/github";
import { cn } from "@/lib/utils";

type ListState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; list: RepositoryDocumentList };

/**
 * 초안에 함께 읽을 저장소 문서 고르기(설계 2026-11-20, 방식 A: 시작 카드 안 접힌 칸).
 * 목록은 GitHub를 부르므로 처음 펼칠 때 한 번만 받는다. 고른 순서는 서버가 한도를 적용하는 순서다.
 */
export function DocumentPicker({
  projectId,
  selected,
  onChange,
  disabled,
}: {
  projectId: string;
  selected: string[];
  onChange: (paths: string[]) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ListState>({ kind: "idle" });
  const [query, setQuery] = useState("");
  const panelId = useId();
  const searchId = useId();

  async function load() {
    setState({ kind: "loading" });
    try {
      const list = await githubApi.listRepositoryDocuments(projectId);
      setState({ kind: "ready", list });
    } catch (err) {
      setState({ kind: "error", message: describeApiError(err, "잠시 후 다시 시도해 주세요") });
    }
  }

  function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (next && state.kind === "idle") void load();
  }

  const full = selected.length >= MAX_DRAFT_DOCUMENTS;

  return (
    <div className="rounded-md border border-border">
      <div className="flex flex-wrap items-center gap-x-2 px-1">
        <Button
          type="button"
          variant="ghost"
          onClick={toggleOpen}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          className="min-h-9 gap-1.5 px-2 text-sm font-medium"
        >
          <ChevronDown
            aria-hidden
            className={cn("h-4 w-4 transition-transform", !open && "-rotate-90")}
          />
          함께 읽을 문서 고르기
          <span className="font-normal text-muted-foreground">(선택, 최대 {MAX_DRAFT_DOCUMENTS}개)</span>
        </Button>
        {!open && selected.length > 0 && (
          <span className="text-sm text-muted-foreground">{selected.length}개 고름</span>
        )}
      </div>

      {open && (
        <div id={panelId} className="space-y-3 border-t border-border px-3 py-3">
          <p className="text-sm text-muted-foreground">
            README와 Issue 말고도 기획·회의 문서를 AI가 함께 읽어요. AI 호출 횟수는 늘지 않아요.
          </p>

          {state.kind === "loading" && <Skeleton className="h-24 w-full" />}

          {state.kind === "error" && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <p>문서 목록을 불러오지 못했어요. {state.message}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void load()}
                className="gap-1.5 border-border"
              >
                <RotateCw aria-hidden className="h-3.5 w-3.5" />
                다시 시도
              </Button>
            </div>
          )}

          {state.kind === "ready" && state.list.files.length === 0 && (
            <p className="text-sm text-muted-foreground">고를 수 있는 .md·.txt 문서가 없어요</p>
          )}

          {state.kind === "ready" && state.list.files.length > 0 && (
            <DocumentList
              list={state.list}
              query={query}
              onQuery={setQuery}
              searchId={searchId}
              selected={selected}
              full={full}
              disabled={disabled}
              onToggle={(path) => onChange(toggleDocument(selected, path))}
            />
          )}
        </div>
      )}
    </div>
  );
}

function DocumentList({
  list,
  query,
  onQuery,
  searchId,
  selected,
  full,
  disabled,
  onToggle,
}: {
  list: RepositoryDocumentList;
  query: string;
  onQuery: (query: string) => void;
  searchId: string;
  selected: string[];
  full: boolean;
  disabled: boolean;
  onToggle: (path: string) => void;
}) {
  const visible = filterDocuments(list.files, query);
  const partial = list.truncated || list.omittedFileCount > 0;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={searchId} className="sr-only">
          문서 이름 찾기
        </label>
        <Input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="문서 이름 찾기"
          className="h-9 sm:max-w-xs"
        />
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {selected.length}/{MAX_DRAFT_DOCUMENTS} 골랐어요
        </p>
      </div>

      {visible.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">찾는 문서가 없어요</p>
      ) : (
        <ul className="max-h-64 space-y-0.5 overflow-y-auto" aria-label="저장소 문서">
          {visible.map((file, index) => {
            const checked = selected.includes(file.path);
            const inputId = `${searchId}-doc-${index}`;
            return (
              <li
                key={file.path}
                className={cn(
                  "flex min-h-8 items-center gap-2 rounded-sm px-1.5 text-sm",
                  !checked && full ? "text-muted-foreground" : "text-foreground hover:bg-secondary/60"
                )}
              >
                <input
                  id={inputId}
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggle(file.path)}
                  disabled={disabled || (!checked && full)}
                  aria-describedby={`${inputId}-size`}
                  className="size-4 shrink-0 accent-primary"
                />
                <label
                  htmlFor={inputId}
                  className="min-w-0 flex-1 cursor-pointer truncate py-2 font-mono text-xs"
                >
                  {file.path}
                </label>
                <span id={`${inputId}-size`} className="shrink-0 text-xs text-muted-foreground">
                  {formatDocumentSize(file.size)}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {partial && (
        <p className="text-xs text-muted-foreground">
          문서가 많아 목록에 없는 문서가 있을 수 있어요
          {list.omittedFileCount > 0 ? ` (${list.omittedFileCount}개 더 있음)` : ""}
        </p>
      )}
    </div>
  );
}

/** 초안을 받은 뒤: 함께 읽은 문서와 못 읽은 문서. 문서를 고르지 않은 초안이면 그리지 않는다 */
export function DraftDocumentsSummary({
  documents,
  skipped,
}: {
  documents: DraftDocument[] | undefined;
  skipped: SkippedDraftDocument[] | undefined;
}) {
  const read = documents ?? [];
  const missed = skipped ?? [];
  if (read.length === 0 && missed.length === 0) return null;

  return (
    <div className="space-y-2 text-sm">
      {read.length > 0 && (
        <div>
          <p className="text-muted-foreground">함께 읽은 문서</p>
          <ul className="mt-1 space-y-0.5">
            {read.map((doc) => (
              <li key={doc.path} className="flex flex-wrap items-center gap-x-1.5">
                {doc.htmlUrl ? (
                  <a
                    href={doc.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-6 items-center gap-1 rounded-sm font-mono text-xs text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {doc.path}
                    <ExternalLink aria-hidden className="h-3 w-3" />
                  </a>
                ) : (
                  <span className="font-mono text-xs text-foreground">{doc.path}</span>
                )}
                {doc.truncated && (
                  <span className="text-xs text-muted-foreground">· 앞부분만 읽음</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {missed.length > 0 && (
        <div>
          <p className="text-muted-foreground">읽지 못한 문서 (초안에 반영되지 않았어요)</p>
          <ul className="mt-1 space-y-0.5">
            {missed.map((doc) => (
              <li key={doc.path} className="text-xs text-foreground">
                {`${doc.path} — ${skipReasonLabel(doc.reason)}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
