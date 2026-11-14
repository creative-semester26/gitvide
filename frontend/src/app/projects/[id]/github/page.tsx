"use client";

import { use, useEffect, useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import {
  AlertCircle,
  RotateCw,
  Search,
  SearchX,
  Check,
  Lock,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { FEATURE_REPOSITORY_TASK_DRAFT, repositoryTaskDraftPath } from "@/lib/feature-flags";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { EmptyState } from "@/components/empty-state";
import { describeApiError } from "@/lib/api-error-messages";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import { permissions } from "@/lib/permissions";
import { useSessionUser } from "@/lib/session";
import { githubConnectionLabel, useGithubConnected } from "@/lib/user-profile";
import { isSameRepository, type Repository } from "@/lib/domains/github";
import type { MemberRole } from "@/lib/domains/member";
import { cn } from "@/lib/utils";

export default function GithubConnectPage({
  params,
}: PageProps<"/projects/[id]/github">) {
  const { id } = use(params);
  const [query, setQuery] = useState("");
  const [repositories, setRepositories] = useState<Repository[] | null>(null);
  // 연결 상태는 별도 API 없이 프로젝트 응답의 repositoryFullName으로 판단한다(팀원 B 6주차).
  const [connectedName, setConnectedName] = useState<string | null>(null);
  const [myRole, setMyRole] = useState<MemberRole | null>(null);
  const [pending, setPending] = useState(false);
  // 조회 실패를 빈 목록("불러올 Repository가 없어요")과 구분해 보여 주고 다시 시도하게 한다.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // 레포 분해 저장은 Task가 0개인 프로젝트에서만 된다(서버 TASK_TREE_NOT_EMPTY). 상세 조회의 taskCount로 판단한다.
  const [taskCount, setTaskCount] = useState<number | null>(null);
  const sessionUser = useSessionUser();
  const userName = sessionUser?.name ?? "사용자";
  // 고정 문구 대신 /users/me의 githubConnected로 실제 연동 여부를 보여준다.
  const githubConnected = useGithubConnected();

  useEffect(() => {
    let cancelled = false;
    projectApi
      .get(id)
      .then(async (project) => {
        if (cancelled) return;
        setConnectedName(project.repositoryFullName);
        setMyRole(project.myRole);
        setTaskCount(project.taskCount ?? null);
        // 저장소 목록·연결은 OWNER·ADMIN만 할 수 있다(MEMBER는 403). 멤버에게는 현재 연결만 보여준다.
        if (!permissions.canManageRepository(project.myRole)) {
          setRepositories([]);
          return;
        }
        const repos = await githubApi.listRepos(id);
        if (!cancelled) setRepositories(repos);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(describeApiError(err, "잠시 후 다시 시도해 주세요"));
      });
    return () => {
      cancelled = true;
    };
  }, [id, loadAttempt]);

  function retryLoad() {
    setLoadError(null);
    setRepositories(null);
    setLoadAttempt((n) => n + 1);
  }

  const canManage = myRole !== null && permissions.canManageRepository(myRole);
  const filtered = (repositories ?? []).filter((repo) =>
    repo.fullName.toLowerCase().includes(query.toLowerCase())
  );

  async function handleToggle(repo: Repository) {
    const isConnected = isSameRepository(connectedName, repo.fullName);
    setPending(true);
    try {
      if (isConnected) {
        await githubApi.disconnectRepository(id);
        setConnectedName(null);
        toast.success(`${repo.fullName} 연결을 해제했어요`);
        return;
      }
      // 이미 다른 저장소가 연결되어 있어도 서버가 교체해 주므로 해제할 필요가 없다.
      // 서버는 GitHub의 정식 이름(대소문자·이름 변경 반영)으로 저장하므로 응답 값을 쓴다.
      const result = await githubApi.connectRepository(id, repo.fullName);
      setConnectedName(result.repositoryFullName);
      toast.success(`${result.repositoryFullName}을(를) 연결했어요`);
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
        <AvatarFallbackCircle label="나" src={sessionUser?.avatarUrl} className="h-9 w-9" />
        <div>
          <p className="text-sm font-medium text-foreground">{userName}</p>
          <p
            className={cn(
              "text-xs",
              githubConnected === false ? "text-destructive" : "text-muted-foreground"
            )}
          >
            {githubConnectionLabel(githubConnected)}
          </p>
        </div>
      </div>

      {FEATURE_REPOSITORY_TASK_DRAFT && connectedName && taskCount === 0 && (
        <Card className="mb-6 border-primary/30 bg-card">
          <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="text-body font-medium text-foreground">
                이 레포로 Task Tree를 시작해 볼까요?
              </p>
              <p className="text-sm text-muted-foreground">
                README와 열린 Issue를 AI가 읽어 Task Tree 초안을 만들어요. 확인하고 고친 뒤 저장해요.
              </p>
            </div>
            {/* 화면 이동이므로 링크로 읽히게 Button 대신 버튼 모양의 Link를 쓴다. */}
            <Link
              href={repositoryTaskDraftPath(id)}
              className={cn(buttonVariants(), "shrink-0 gap-2")}
            >
              <Sparkles aria-hidden className="h-4 w-4" />
              이 레포로 Task Tree 만들기
            </Link>
          </CardContent>
        </Card>
      )}

      {myRole !== null && !canManage && (
        <EmptyState
          icon={connectedName ? GitBranch : ShieldCheck}
          size="compact"
          title={
            connectedName
              ? `${connectedName}이(가) 연결되어 있어요`
              : "아직 연결된 Repository가 없어요"
          }
          description="Repository 연결은 프로젝트 소유자와 관리자만 할 수 있어요"
          action={
            connectedName ? (
              <Button
                render={<Link href={`/projects/${id}/github/issues`} />}
                nativeButton={false}
                variant="outline"
                className="gap-2 border-border text-foreground"
              >
                <GitPullRequest className="h-4 w-4" />
                Issue / PR 보기
              </Button>
            ) : undefined
          }
        />
      )}

      {myRole !== null && canManage && (
        <div className="relative mb-4">
          <Search
            aria-hidden
            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Repository 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Repository 검색"
            className="pl-9"
          />
        </div>
      )}

      <div className="space-y-3">
        {loadError && (
          <EmptyState
            icon={AlertCircle}
            size="compact"
            title="Repository 목록을 불러오지 못했어요"
            description={loadError}
            action={
              <Button variant="outline" onClick={retryLoad} className="gap-2 border-border">
                <RotateCw aria-hidden className="h-4 w-4" />
                다시 시도
              </Button>
            }
          />
        )}
        {!loadError &&
          repositories === null &&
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
        {repositories !== null && canManage && filtered.length === 0 && (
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
          const connected = isSameRepository(connectedName, repo.fullName);
          // 읽기 권한이 없는 저장소는 서버가 403으로 거부하므로 버튼을 막는다.
          const readable = repo.permissions.pull;
          return (
            <Card key={repo.githubId} className="border-border bg-card">
              <CardContent className="flex items-center justify-between gap-4 pt-6">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-sm font-medium text-foreground">
                    {repo.private && (
                      <Lock className="h-3 w-3 shrink-0 text-muted-foreground" />
                    )}
                    {repo.fullName}
                  </p>
                  <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
                    <Badge variant="outline" className="border-border text-muted-foreground">
                      {repo.private ? "Private" : "Public"}
                    </Badge>
                    {!readable && <span>읽기 권한 없음</span>}
                    <a
                      href={repo.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-h-6 items-center gap-1 rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <ExternalLink className="h-3 w-3" />
                      GitHub에서 보기
                    </a>
                  </div>
                </div>
                <Button
                  onClick={() => handleToggle(repo)}
                  disabled={pending || (!connected && !readable)}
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

      {/* 연결을 바꿀 수 없는 멤버에게는 확인할 대상이 없으므로 보여주지 않는다. */}
      {canManage && (
        <Button
          disabled={!connectedName}
          onClick={() => {
            toast.success(`${connectedName ?? "Repository"} 연결을 확인했어요`);
          }}
          className="mt-6 w-full bg-primary text-primary-foreground hover:bg-primary/90"
        >
          연결 확인
        </Button>
      )}
    </div>
  );
}
