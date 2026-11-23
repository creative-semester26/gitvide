"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, GitBranch, Loader2, Lock, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api-error-messages";
import type { Repository } from "@/lib/domains/github";
import { githubApi } from "@/lib/services/github";
import { cn } from "@/lib/utils";

/**
 * 1단계 · GitHub 연동. 내 레포 목록(GET /github/repos)에서 하나를 고른다.
 * GitVide는 레포의 Issue·PR로 진행률을 계산하므로 레포 없이 만드는 길은 두지 않는다(Issue #17).
 * 레포가 하나도 없으면 GitHub에서 새로 만들고 돌아와 목록을 새로고침하게 안내한다.
 * 프로젝트 생성·연결은 부모(page.tsx)가 onSelect에서 한다. 이 컴포넌트는 고르기만 한다.
 */
export function RepositoryStep({
  submitting,
  onSelect,
}: {
  submitting: boolean;
  onSelect: (repo: Repository) => void;
}) {
  const [repos, setRepos] = useState<Repository[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    githubApi.listMyRepos().then(
      (list) => {
        if (cancelled) return;
        setRepos(list);
        setLoadError(null);
      },
      (err: unknown) => {
        if (!cancelled) setLoadError(err);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!repos) return [];
    return q ? repos.filter((repo) => repo.fullName.toLowerCase().includes(q)) : repos;
  }, [repos, query]);

  const selectedRepo = repos?.find((repo) => repo.fullName === selected) ?? null;

  function reload() {
    setLoadError(null);
    setRepos(null);
    setAttempt((n) => n + 1);
  }

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <h2 className="text-heading-card font-medium text-muted-foreground">1단계 · GitHub 레포 연결</h2>
        <p className="text-sm text-muted-foreground">
          진행 상황을 추적할 레포를 골라 주세요. 다음 단계에서 AI가 README와 문서를 읽고 프로젝트 소개를
          추천해 드려요.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {loadError !== null ? (
          <div role="alert" className="space-y-3 rounded-md border border-border bg-secondary/40 p-4 text-sm">
            <p className="text-foreground">{describeApiError(loadError, "레포 목록을 불러오지 못했어요")}</p>
            <Button variant="outline" className="border-border" onClick={reload}>
              다시 시도
            </Button>
          </div>
        ) : repos === null ? (
          <div className="space-y-2" aria-label="레포 목록 불러오는 중">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : repos.length === 0 ? (
          <div className="space-y-3 rounded-md bg-secondary/40 p-4 text-sm">
            <p className="text-foreground">연결할 수 있는 레포가 없어요.</p>
            <p className="text-muted-foreground">
              GitVide는 GitHub 레포의 Issue·PR로 진행 상황을 추적해요. GitHub에서 레포를 먼저 만든 뒤 목록을
              새로고침해 주세요.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="outline"
                nativeButton={false}
                render={<a href="https://github.com/new" target="_blank" rel="noopener noreferrer" />}
                className="gap-2 border-border"
              >
                <ExternalLink className="h-4 w-4" />
                GitHub에서 새 레포 만들기
              </Button>
              <Button variant="ghost" onClick={reload} className="gap-2">
                <RefreshCw className="h-4 w-4" />
                목록 새로고침
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="레포 검색"
                placeholder="레포 이름으로 찾기"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            {filtered.length === 0 ? (
              <p className="rounded-md bg-secondary/40 p-4 text-sm text-muted-foreground">검색 결과가 없어요.</p>
            ) : (
              <div
                role="radiogroup"
                aria-label="연결할 레포"
                className="max-h-80 space-y-2 overflow-y-auto pr-1"
              >
                {filtered.map((repo) => {
                  const checked = repo.fullName === selected;
                  const readable = repo.permissions.pull;
                  return (
                    <button
                      key={repo.githubId}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      disabled={!readable || submitting}
                      onClick={() => setSelected(repo.fullName)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left text-sm transition-colors",
                        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        "disabled:cursor-not-allowed disabled:opacity-50",
                        checked ? "border-primary bg-primary/10" : "border-border hover:bg-secondary/60"
                      )}
                    >
                      <GitBranch className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate text-foreground">{repo.fullName}</span>
                      {repo.private && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          비공개
                        </span>
                      )}
                      {!readable && <span className="text-xs text-muted-foreground">읽기 권한 없음</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        <div className="flex justify-end pt-2">
          <Button
            onClick={() => selectedRepo && onSelect(selectedRepo)}
            disabled={!selectedRepo || submitting}
            className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? "프로젝트를 만드는 중..." : "이 레포로 시작하기"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
