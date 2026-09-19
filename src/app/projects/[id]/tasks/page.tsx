"use client";

import { use, useEffect, useState } from "react";
import { TaskTree } from "@/components/task-tree";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import type { FlatTask } from "@/lib/domains/task";

export default function TasksPage({
  params,
}: PageProps<"/projects/[id]/tasks">) {
  const { id } = use(params);
  const [flatTasks, setFlatTasks] = useState<FlatTask[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<FlatTask[]>(`/api/projects/${id}/tasks`).then((data) => {
      if (!cancelled) setFlatTasks(data);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-6 text-2xl font-semibold text-foreground">Task Tree</h1>

      {flatTasks === null ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <TaskTree projectId={id} initialFlatTasks={flatTasks} />
      )}
    </div>
  );
}
