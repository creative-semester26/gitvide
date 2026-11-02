"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, FolderKanban, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { projectApi } from "@/lib/services/project";
import type { Project } from "@/lib/domains/project";

type ListState = { status: "idle" | "loading" | "error" } | { status: "ready"; projects: Project[] };

/**
 * GNB 경로의 프로젝트 이름. 누르면 내 프로젝트 목록이 펼쳐져 다른 프로젝트로 바로 이동한다.
 * 이동할 때는 지금 보던 화면(Dashboard, Task Tree 등)을 그대로 유지한다.
 * 목록은 처음 펼칠 때 한 번 불러온다(프로젝트 화면을 열 때마다 목록을 부르지 않도록).
 */
export function ProjectSwitcher({
  projectId,
  projectName,
  section,
}: {
  projectId: string;
  projectName: string;
  /** 프로젝트 안에서 지금 보는 화면 경로. 예: "/dashboard", "/github/issues" */
  section: string;
}) {
  const router = useRouter();
  const [list, setList] = useState<ListState>({ status: "idle" });

  function load() {
    setList({ status: "loading" });
    projectApi
      .list()
      .then((projects) => setList({ status: "ready", projects }))
      .catch(() => setList({ status: "error" }));
  }

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open && (list.status === "idle" || list.status === "error")) load();
      }}
    >
      <DropdownMenuTrigger
        aria-label={`프로젝트 전환 (현재: ${projectName})`}
        className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-popup-open:bg-secondary data-popup-open:text-foreground"
      >
        <span className="truncate">{projectName}</span>
        <ChevronsUpDown aria-hidden className="h-3.5 w-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2">프로젝트 전환</DropdownMenuLabel>
          {list.status !== "ready" ? (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">
              {list.status === "error"
                ? "목록을 불러오지 못했어요. 다시 열어 주세요."
                : "불러오는 중..."}
            </p>
          ) : (
            list.projects.map((project) => {
              const current = project.id === projectId;
              return (
                <DropdownMenuItem
                  key={project.id}
                  aria-current={current ? "page" : undefined}
                  onClick={() => {
                    if (!current) router.push(`/projects/${project.id}${section}`);
                  }}
                  className="gap-2 px-2"
                >
                  <span className="min-w-0 flex-1 truncate">{project.name}</span>
                  {current && <Check aria-label="현재 프로젝트" className="h-4 w-4 text-primary" />}
                </DropdownMenuItem>
              );
            })
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/projects")} className="gap-2 px-2">
          <FolderKanban className="h-4 w-4" />
          모든 프로젝트 보기
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/projects/new")} className="gap-2 px-2">
          <Plus className="h-4 w-4" />새 프로젝트 만들기
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
