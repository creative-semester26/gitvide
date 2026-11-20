"use client";

import { use, useEffect, useState } from "react";
import { toast } from "sonner";
import { TaskTree } from "@/components/task-tree";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api-error-messages";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import type { TaskGithubLink } from "@/lib/domains/github";
import type { MemberRole } from "@/lib/domains/member";
import type { Task } from "@/lib/domains/task";

type TasksPageData = {
  myRole: MemberRole;
  repoLinked: boolean;
  tasks: Task[];
  links: TaskGithubLink[];
};

async function loadTasksPage(projectId: string): Promise<TasksPageData> {
  const [project, tasks, links] = await Promise.all([
    projectApi.get(projectId),
    projectApi.tasks(projectId),
    // 매핑 뱃지는 보조 정보다. 매핑 API(팀원 B)가 아직 없거나 Repository가 연결되지 않아
    // 실패해도 Task Tree는 그대로 보여준다.
    githubApi.listProjectLinks(projectId).catch(() => [] as TaskGithubLink[]),
  ]);
  return { myRole: project.myRole, repoLinked: !!project.repositoryFullName, tasks, links };
}

export default function TasksPage({
  params,
  searchParams,
}: PageProps<"/projects/[id]/tasks">) {
  const { id } = use(params);
  // Dashboard의 정체 Task처럼 특정 Task를 열고 들어올 때 ?task=<id>
  const { task: requestedTask } = use(searchParams);
  const initialSelectedId = typeof requestedTask === "string" ? requestedTask : null;
  const [data, setData] = useState<TasksPageData | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadTasksPage(id)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) toast.error(describeApiError(err, "Task 목록을 불러오지 못했어요"));
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-6 text-heading-page font-semibold text-foreground">Task Tree</h1>

      {data === null ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <TaskTree
          projectId={id}
          myRole={data.myRole}
          initialTasks={data.tasks}
          links={data.links}
          repoLinked={data.repoLinked}
          initialSelectedId={initialSelectedId}
        />
      )}
    </div>
  );
}
