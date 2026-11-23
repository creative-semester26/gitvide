"use client";

import { use, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertCircle, ExternalLink, Inbox, RotateCw } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { CreateIssueEntry } from "@/components/create-issue-entry";
import { LinkSuggestionsCard } from "@/components/link-suggestions-card";
import { GithubStatusBadge } from "@/components/status-badge";
import { EmptyState } from "@/components/empty-state";
import { RepoNotLinkedState } from "@/components/repo-not-linked-state";
import { Button } from "@/components/ui/button";
import { describeApiError } from "@/lib/api-error-messages";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import {
  GITHUB_ITEM_STATE_LABEL,
  githubItemKey,
  type GithubItem,
  type GithubItemState,
  type TaskGithubLink,
} from "@/lib/domains/github";
import type { FlatTask } from "@/lib/domains/task";
import { flattenTaskTree } from "@/lib/task-tree";

const filterTabs = ["전체", "OPEN", "CLOSED", "MERGED"] as const satisfies readonly (
  | "전체"
  | GithubItemState
)[];

function tabLabel(tab: (typeof filterTabs)[number]) {
  return tab === "전체" ? tab : GITHUB_ITEM_STATE_LABEL[tab];
}

/** Select는 null 값을 고를 수 없어 "연결 해제"를 이 값으로 표현한다(task-tree.tsx의 ROOT_PARENT와 같은 방식). */
const UNLINK_VALUE = "__unlink__";

function initial(name: string) {
  return name.slice(0, 1);
}

export default function GithubIssuesPage({
  params,
}: PageProps<"/projects/[id]/github/issues">) {
  const { id } = use(params);
  const [filter, setFilter] = useState<(typeof filterTabs)[number]>("전체");
  const [items, setItems] = useState<GithubItem[] | null>(null);
  const [links, setLinks] = useState<TaskGithubLink[]>([]);
  const [allTasks, setAllTasks] = useState<FlatTask[]>([]);
  const [repoLinked, setRepoLinked] = useState(true);
  // 매핑 목록 조회(팀원 B 8주차 API)가 실패하면 Issue/PR 목록은 그대로 보여주고 매핑 선택만 막는다.
  const [linksAvailable, setLinksAvailable] = useState(true);
  // Issue를 만든 뒤 목록·매핑을 다시 불러오려고 값을 바꾼다.
  const [reloadKey, setReloadKey] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 목록이 이미 있는 상태에서 다시 불러오기(Issue 만든 뒤 등)만 실패하면 목록은 두고 이것만 알린다.
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const hasItems = useRef(false);
  useEffect(() => {
    hasItems.current = items !== null;
  }, [items]);

  function retryLoad() {
    setLoadError(null);
    setItems(null);
    setReloadKey((n) => n + 1);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      // 연결 여부는 프로젝트의 repositoryFullName으로 먼저 판단한다. 미연결 상태로 Issue를 조회하면
      // 실제 서버는 404 NOT_FOUND를 주는데, 이는 다른 404와 구분할 수 없다.
      const project = await projectApi.get(id);
      if (!project.repositoryFullName) return null;
      // Issue와 PR은 엔드포인트가 나뉘어 있어 각각 받아 합친다. state를 생략하면 전체다.
      return Promise.all([
        githubApi.listIssues(id),
        githubApi.listPulls(id),
        githubApi.listProjectLinks(id).catch(() => null),
        projectApi.tasks(id),
      ]);
    }
    load()
      .then((result) => {
        if (cancelled) return;
        if (!result) {
          setItems([]);
          setRepoLinked(false);
          return;
        }
        setRefreshError(null);
        const [issues, pulls, linkData, taskData] = result;
        setItems([...issues, ...pulls]);
        setLinks(linkData ?? []);
        setLinksAvailable(linkData !== null);
        // Task API는 트리로 응답하므로 하위 Task까지 매핑 대상에 넣으려면 펼쳐야 한다.
        setAllTasks(flattenTaskTree(taskData));
      })
      .catch((err) => {
        if (cancelled) return;
        const message = describeApiError(err, "잠시 후 다시 시도해 주세요");
        if (hasItems.current) {
          setRefreshError(message);
          return;
        }
        // 빈 목록으로 두면 "아직 Issue나 PR이 없어요"로 잘못 안내하므로 실패를 따로 보여 준다.
        setLoadError(message);
      });
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey]);

  const filtered = (items ?? []).filter((item) =>
    filter === "전체" ? true : item.state === filter
  );

  function findLink(item: GithubItem): TaskGithubLink | undefined {
    return links.find(
      (link) =>
        link.itemType === item.itemType && link.githubItemNumber === item.number
    );
  }

  /**
   * 매핑은 Task id와 GitHub 항목 번호로 등록한다(POST /api/tasks/{taskId}/github-links).
   * 이전에는 Issue에 Task 제목 문자열을 저장했는데, 제목을 수정하면 매핑이 끊어져
   * 팀원 B의 명세대로 id 기반으로 바꿨다.
   */
  async function handleMap(item: GithubItem, taskId: string | null) {
    const existing = findLink(item);
    try {
      if (!taskId) {
        if (!existing) return;
        await githubApi.unlinkTaskItem(id, existing.id);
        setLinks((prev) => prev.filter((link) => link.id !== existing.id));
        toast.success(`#${item.number}의 Task 연결을 해제했어요`);
        return;
      }
      // 같은 항목을 다른 Task로 옮기는 경우: 서버가 중복 매핑을 409로 막으므로 먼저 해제한다.
      if (existing) {
        if (existing.taskId === taskId) return;
        await githubApi.unlinkTaskItem(id, existing.id);
      }
      const created = await githubApi.linkTaskItem(taskId, {
        itemType: item.itemType,
        githubItemNumber: item.number,
      });
      setLinks((prev) => [
        ...prev.filter((link) => link.id !== existing?.id),
        created,
      ]);
      const task = allTasks.find((t) => t.id === taskId);
      toast.success(`#${item.number}을(를) "${task?.title ?? "Task"}"에 매핑했어요`);
    } catch (err) {
      toast.error(describeApiError(err, "매핑에 실패했어요"));
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-heading-page font-semibold text-foreground">Issue / PR 목록</h1>
        {items !== null && repoLinked && (
          <CreateIssueEntry
            tasks={allTasks}
            links={links}
            linksAvailable={linksAvailable}
            onCreated={() => setReloadKey((n) => n + 1)}
          />
        )}
      </div>

      {/* 추천은 상태 필터와 상관없으므로 필터 위에 둔다. */}
      {items !== null && repoLinked && !loadError && (
        <LinkSuggestionsCard projectId={id} onLinked={() => setReloadKey((n) => n + 1)} />
      )}

      <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)} className="mb-6">
        <TabsList className="bg-secondary">
          {filterTabs.map((tab) => (
            <TabsTrigger
              key={tab}
              value={tab}
              className="data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
            >
              {tabLabel(tab)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="space-y-3">
        {refreshError && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
          >
            <p>목록을 새로 불러오지 못했어요. 지금 보이는 목록은 이전 내용이에요. ({refreshError})</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRefreshError(null);
                setReloadKey((n) => n + 1);
              }}
              className="shrink-0 gap-2 border-border"
            >
              <RotateCw aria-hidden className="h-4 w-4" />
              다시 시도
            </Button>
          </div>
        )}

        {loadError && (
          <EmptyState
            icon={AlertCircle}
            size="compact"
            title="Issue/PR 목록을 불러오지 못했어요"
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
          items === null &&
          Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}

        {items !== null && !repoLinked && <RepoNotLinkedState projectId={id} />}

        {items !== null && repoLinked && filtered.length === 0 && (
          <EmptyState
            icon={Inbox}
            size="compact"
            title={
              filter === "전체"
                ? "아직 Issue나 PR이 없어요"
                : `${tabLabel(filter)} 상태인 Issue / PR이 없어요`
            }
            description={
              filter === "전체"
                ? "GitHub에서 Issue나 PR을 만들면 여기에 표시돼요"
                : undefined
            }
            action={
              filter === "전체" ? undefined : (
                <Button variant="outline" onClick={() => setFilter("전체")}>
                  전체 보기
                </Button>
              )
            }
          />
        )}

        {items !== null &&
          repoLinked &&
          filtered.map((item) => {
          const link = findLink(item);
          const mappedTask = link
            ? allTasks.find((task) => task.id === link.taskId)
            : undefined;
          // 매핑 목록 조회가 실패하면 선택을 막는다. 이미 연결된 항목을 모른 채 등록하면 중복(409)이 나기 때문이다.
          const mappingPlaceholder = !linksAvailable
            ? "매핑을 불러오지 못했어요"
            : link && !mappedTask
              ? "다른 Task 연결"
              : "Task 매핑";
          return (
            <Card key={githubItemKey(item)} className="border-border bg-card">
              <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      #{item.number}
                    </span>
                    <GithubStatusBadge status={item.state} />
                    {link && mappedTask && (
                      <Badge className="bg-accent text-accent-foreground border-primary/30">
                        연결됨
                      </Badge>
                    )}
                    {/* Task를 지워도 서버는 매핑을 taskId: null로 남긴다(8주차 B 계약). 연결된 것처럼 보이지 않게 구분한다. */}
                    {link && !mappedTask && (
                      <Badge
                        variant="outline"
                        title="연결했던 Task가 삭제됐어요. 오른쪽에서 다른 Task를 고르면 다시 연결돼요."
                        className="border-border text-muted-foreground"
                      >
                        Task 삭제됨
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-sm font-medium text-foreground">
                    {item.title}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {item.assignees.length === 0 && (
                      <span className="text-xs text-muted-foreground">담당자 없음</span>
                    )}
                    {item.assignees.map((assignee) => (
                      <span key={assignee.githubId} className="flex items-center gap-1.5">
                        <AvatarFallbackCircle
                          label={initial(assignee.githubLogin)}
                          className="h-5 w-5 text-xs"
                        />
                        <span className="text-xs text-muted-foreground">
                          {assignee.githubLogin}
                        </span>
                        {/* 서버가 GitHub 계정을 프로젝트 멤버와 맞춰 준 경우(userId) */}
                        {assignee.userId && (
                          <Badge
                            variant="outline"
                            className="border-border text-xs text-muted-foreground"
                          >
                            팀원
                          </Badge>
                        )}
                      </span>
                    ))}
                    <a
                      href={item.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-h-6 items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <ExternalLink className="h-3 w-3" />
                      GitHub
                    </a>
                  </div>
                </div>

                <Select
                  disabled={!linksAvailable}
                  value={mappedTask?.id ?? ""}
                  onValueChange={(value: string | null, details) => {
                    // Base UI는 선택지 목록이 바뀔 때 현재 값이 목록에 없으면(매핑 없음 = "") 사용자 조작 없이
                    // null로 바꾸며 이 콜백을 부른다(reason "none"). 이를 해제로 처리하면 연결 직후 "연결 해제"
                    // 항목이 생기는 순간 방금 만든 매핑이 풀리므로 null은 무시한다.
                    // 해제는 목록에서 직접 고른 경우("item-press")만 한다. 닫힌 상자에서 글자로 고르는
                    // typeahead("none")로 실수로 풀리지 않게 하기 위해서다.
                    if (value === UNLINK_VALUE) {
                      if (details.reason === "item-press") void handleMap(item, null);
                      return;
                    }
                    if (value) void handleMap(item, value);
                  }}
                >
                  <SelectTrigger
                    className="w-full sm:w-48"
                    // 카드마다 같은 "Task 매핑" 버튼이 여러 개라, 스크린리더에서 어느 항목인지 알 수 있게 한다.
                    aria-label={`#${item.number} ${item.title}에 연결할 Task`}
                  >
                    <SelectValue placeholder={mappingPlaceholder}>
                      {(value: string) =>
                        linksAvailable
                          ? (allTasks.find((task) => task.id === value)?.title ?? mappingPlaceholder)
                          : mappingPlaceholder
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {allTasks.map((task) => (
                      <SelectItem key={task.id} value={task.id}>
                        {task.title}
                      </SelectItem>
                    ))}
                    {/* 매핑이 있을 때만(삭제된 Task에 남은 매핑 포함) 해제를 고를 수 있다. GitHub의 Issue/PR은 바뀌지 않는다. */}
                    {link && (
                      <>
                        <SelectSeparator />
                        <SelectItem value={UNLINK_VALUE} className="text-destructive">
                          연결 해제
                        </SelectItem>
                      </>
                    )}
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
