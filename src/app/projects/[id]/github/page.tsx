"use client";

import { use, useEffect, useState } from "react";
import { toast } from "sonner";
import { Search, SearchX, Star, Check, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { EmptyState } from "@/components/empty-state";
import { describeApiError } from "@/lib/api-error-messages";
import { formatRelativeTime } from "@/lib/format-time";
import { githubApi } from "@/lib/services/github";
import { useSessionUser } from "@/lib/session";
import type { RepoLink, Repository } from "@/lib/domains/github";
import { cn } from "@/lib/utils";

export default function GithubConnectPage({
  params,
}: PageProps<"/projects/[id]/github">) {
  const { id } = use(params);
  const [query, setQuery] = useState("");
  const [repositories, setRepositories] = useState<Repository[] | null>(null);
  const [repoLink, setRepoLink] = useState<RepoLink | null>(null);
  const [pending, setPending] = useState(false);
  // 실제 API 모드에는 아직 사용자 정보 조회 API가 없어 목업 로그인 때만 이름이 채워진다.
  const userName = useSessionUser()?.name ?? "사용자";

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      // 명세상 목록은 page·per_page로 나뉘어 온다. 현재 화면은 첫 페이지만 보여주며,
      // 페이지네이션 UI는 GitHub 연동 화면 담당(팀원 D)과 협의 후 추가한다.
      githubApi.listRepos(id, { page: 1 }),
      githubApi.getRepoLink(id),
    ]).then(([repos, link]) => {
      if (cancelled) return;
      setRepositories(repos);
      setRepoLink(link);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const filtered = (repositories ?? []).filter((repo) =>
    repo.fullName.toLowerCase().includes(query.toLowerCase())
  );

  async function handleToggle(repo: Repository) {
    const isConnected = repoLink?.githubRepoId === repo.id;
    setPending(true);
    try {
      if (isConnected) {
        await githubApi.unlinkRepo(id);
        setRepoLink(null);
        return;
      }
      // 연결 변경 API가 명세에 없어(이미 연결되어 있으면 REPO_ALREADY_LINKED)
      // 기존 연결을 해제한 뒤 새로 연결한다. 교체 API 제공 여부는 팀원 B와 협의 예정.
      if (repoLink) await githubApi.unlinkRepo(id);
      const link = await githubApi.linkRepo(id, {
        githubRepoId: repo.id,
        repositoryFullName: repo.fullName,
      });
      setRepoLink(link);
      toast.success(`${repo.fullName}을(를) 연결했어요`);
    } catch (err) {
      toast.error(describeApiError(err, "Repository 연결에 실패했어요"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-6 text-heading-page font-semibold text-foreground">
        GitHub Repository 연결
      </h1>

      <div className="mb-6 flex items-center gap-3 rounded-md border border-border bg-card px-4 py-3">
        <AvatarFallbackCircle label="나" className="h-9 w-9" />
        <div>
          <p className="text-sm font-medium text-foreground">{userName}</p>
          <p className="text-xs text-muted-foreground">GitHub 계정 연동됨</p>
        </div>
      </div>

      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Repository 검색"
          className="pl-9"
        />
      </div>

      <div className="space-y-3">
        {repositories === null &&
          Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="border-border bg-card">
              <CardContent className="flex items-center justify-between gap-4 pt-6">
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-full max-w-xs" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-8 w-16 shrink-0" />
              </CardContent>
            </Card>
          ))}
        {repositories !== null && filtered.length === 0 && (
          <EmptyState
            icon={SearchX}
            size="compact"
            title={
              query
                ? `'${query}'와 일치하는 Repository가 없어요`
                : "불러올 Repository가 없어요"
            }
            description={
              query
                ? "이름의 일부만 입력해도 검색돼요"
                : "GitHub 계정에 Repository를 만든 뒤 다시 시도해주세요"
            }
            action={
              query ? (
                <Button variant="outline" onClick={() => setQuery("")}>
                  검색어 지우기
                </Button>
              ) : undefined
            }
          />
        )}
        {repositories !== null &&
          filtered.map((repo) => {
          const connected = repoLink?.githubRepoId === repo.id;
          return (
            <Card key={repo.id} className="border-border bg-card">
              <CardContent className="flex items-center justify-between gap-4 pt-6">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-sm font-medium text-foreground">
                    {repo.private && (
                      <Lock className="h-3 w-3 shrink-0 text-muted-foreground" />
                    )}
                    {repo.fullName}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {repo.description}
                  </p>
                  <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
                    {repo.language && (
                      <Badge variant="outline" className="border-border text-muted-foreground">
                        {repo.language}
                      </Badge>
                    )}
                    <span className="flex items-center gap-1">
                      <Star className="h-3 w-3" />
                      {repo.stars ?? 0}
                    </span>
                    <span>{formatRelativeTime(repo.updatedAt)}</span>
                  </div>
                </div>
                <Button
                  onClick={() => handleToggle(repo)}
                  disabled={pending}
                  variant={connected ? "outline" : "default"}
                  className={cn(
                    "shrink-0 gap-1.5",
                    connected
                      ? "border-primary/40 text-primary hover:bg-accent hover:text-accent-foreground"
                      : "bg-primary text-primary-foreground hover:bg-primary/90"
                  )}
                >
                  {connected && <Check className="h-4 w-4" />}
                  {connected ? "연결됨" : "연결"}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Button
        disabled={!repoLink}
        onClick={() => {
          toast.success(
            `${repoLink?.repositoryFullName ?? "Repository"} 연결을 확인했어요`
          );
        }}
        className="mt-6 w-full bg-primary text-primary-foreground hover:bg-primary/90"
      >
        연결 확인
      </Button>
    </div>
  );
}
