"use client";

import { use, useEffect, useState } from "react";
import { toast } from "sonner";
import { Inbox } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { GithubStatusBadge } from "@/components/status-badge";
import { EmptyState } from "@/components/empty-state";
import { RepoNotLinkedState } from "@/components/repo-not-linked-state";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { describeApiError } from "@/lib/api-error-messages";
import { formatDate } from "@/lib/format-time";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import { githubItemKey, type GithubItem, type TaskGithubLink } from "@/lib/domains/github";
import type { FlatTask } from "@/lib/domains/task";
import { flattenTaskTree } from "@/lib/task-tree";

const filterTabs = ["전체", "open", "closed", "merged"] as const;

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

  useEffect(() => {
    let cancelled = false;
    // Issue와 PR은 서로 다른 엔드포인트로 분리되어 있어(팀원 B 명세 ③④) 각각 받아 합친다.
    // PR은 명세상 state 기본값이 open이므로 전체를 보려면 state를 명시해야 한다.
    Promise.all([
      githubApi.listIssues(id, { state: "all" }),
      githubApi.listPulls(id, { state: "all" }),
      githubApi.listProjectLinks(id),
      projectApi.tasks(id),
    ])
      .then(([issues, pulls, linkData, taskData]) => {
        if (cancelled) return;
        setItems([...issues, ...pulls]);
        setLinks(linkData);
        // Task API는 트리로 응답하므로 하위 Task까지 매핑 대상에 넣으려면 펼쳐야 한다.
        setAllTasks(flattenTaskTree(taskData));
      })
      .catch((err) => {
        if (cancelled) return;
        // Repository 미연결 프로젝트에서는 Issue/PR 조회가 REPO_NOT_LINKED로 실패한다.
        // Dashboard의 loadActivity와 동일하게 오류가 아니라 빈 상태로 처리한다.
        if (err instanceof ApiError && err.is("REPO_NOT_LINKED")) {
          setItems([]);
          setLinks([]);
          setAllTasks([]);
          setRepoLinked(false);
          return;
        }
        toast.error(describeApiError(err, "Issue/PR 목록을 불러오지 못했어요"));
        setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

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
      <h1 className="mb-6 text-heading-page font-semibold text-foreground">
        Issue / PR 목록
      </h1>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)} className="mb-6">
        <TabsList className="bg-secondary">
          {filterTabs.map((tab) => (
            <TabsTrigger
              key={tab}
              value={tab}
              className="data-[state=active]:bg-accent data-[state=active]:text-accent-foreground"
            >
              {tab}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="space-y-3">
        {items === null &&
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
                : `${filter} 상태인 Issue / PR이 없어요`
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
          return (
            <Card key={githubItemKey(item)} className="border-border bg-card">
              <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      #{item.number}
                    </span>
                    <GithubStatusBadge status={item.state} />
                    {link && (
                      <Badge className="bg-accent text-accent-foreground border-primary/30">
                        연결됨
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-sm font-medium text-foreground">
                    {item.title}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <AvatarFallbackCircle label={initial(item.assignee)} className="h-5 w-5 text-xs" />
                    <span className="text-xs text-muted-foreground">
                      {item.assignee}
                    </span>
                    {item.labels.map((label) => (
                      <Badge
                        key={label}
                        variant="outline"
                        className="border-border text-xs text-muted-foreground"
                      >
                        {label}
                      </Badge>
                    ))}
                    <span className="text-xs text-muted-foreground">
                      {formatDate(item.createdAt)}
                    </span>
                  </div>
                </div>

                <Select
                  value={mappedTask?.id ?? ""}
                  onValueChange={(value: string | null) =>
                    handleMap(item, value || null)
                  }
                >
                  <SelectTrigger className="w-full sm:w-48">
                    <SelectValue placeholder="Task 매핑">
                      {(value: string) =>
                        allTasks.find((task) => task.id === value)?.title ?? "Task 매핑"
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {allTasks.map((task) => (
                      <SelectItem key={task.id} value={task.id}>
                        {task.title}
                      </SelectItem>
                    ))}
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
