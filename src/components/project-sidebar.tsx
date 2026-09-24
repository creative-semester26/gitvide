"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  ListTree,
  GitBranch,
  GitPullRequest,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { projectApi } from "@/lib/services/project";
import { cn } from "@/lib/utils";

function NavItem({
  href,
  label,
  icon: Icon,
  active,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn(
        "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
        active
          ? "bg-accent text-accent-foreground font-medium"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </Link>
  );
}

function SidebarContent({
  projectId,
  projectName,
  pathname,
  onNavigate,
}: {
  projectId: string;
  projectName: string;
  pathname: string | null;
  onNavigate: () => void;
}) {
  const navItems = [
    {
      href: `/projects/${projectId}/dashboard`,
      label: "Dashboard",
      icon: LayoutDashboard,
    },
    {
      href: `/projects/${projectId}/tasks`,
      label: "Task Tree",
      icon: ListTree,
    },
    {
      href: `/projects/${projectId}/github`,
      label: "GitHub 연동",
      icon: GitBranch,
    },
    {
      href: `/projects/${projectId}/github/issues`,
      label: "Issue / PR",
      icon: GitPullRequest,
    },
  ];

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="px-4 py-5">
        <Link
          href="/projects"
          onClick={onNavigate}
          className="flex items-center gap-2"
        >
          <Image
            src="/logo.png"
            alt="GitVide"
            width={28}
            height={28}
            className="rounded-md"
          />
          <span className="text-sm font-semibold text-foreground">
            GitVide
          </span>
        </Link>
      </div>

      <div className="px-4 pb-2">
        <p className="truncate text-xs text-muted-foreground">현재 프로젝트</p>
        <p className="truncate text-sm font-medium text-foreground">{projectName}</p>
      </div>

      <nav className="flex flex-1 flex-col gap-1 px-3 py-2">
        {navItems.map((item) => (
          <NavItem
            key={item.href}
            href={item.href}
            label={item.label}
            icon={item.icon}
            active={pathname === item.href}
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      <div className="flex items-center gap-3 border-t border-border px-4 py-4">
        <AvatarFallbackCircle label="나" className="h-8 w-8" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-foreground">testuser</p>
          <p className="truncate text-xs text-muted-foreground">GitHub 연동됨</p>
        </div>
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground"
          aria-label="로그아웃"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function ProjectSidebar({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [projectName, setProjectName] = useState("프로젝트");

  useEffect(() => {
    let cancelled = false;
    projectApi
      .get(projectId)
      .then((project) => {
        if (!cancelled) setProjectName(project.name);
      })
      .catch(() => {
        // 존재하지 않는 프로젝트 id일 수 있음 — 기본 라벨을 유지한다.
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  return (
    <>
      {/* 모바일 상단 바: lg 이상에서는 고정 사이드바가 대신하므로 숨긴다 */}
      <div className="flex items-center gap-3 border-b border-border bg-sidebar px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="메뉴 열기"
          className="text-foreground"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="truncate text-sm font-medium text-foreground">
          {projectName}
        </span>
      </div>

      {/* 데스크탑 고정 사이드바 */}
      <aside className="hidden h-full w-60 shrink-0 border-r border-border lg:block">
        <SidebarContent
          projectId={projectId}
          projectName={projectName}
          pathname={pathname}
          onNavigate={() => {}}
        />
      </aside>

      {/* 모바일 오버레이 사이드바 */}
      {isOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setIsOpen(false)}
            aria-hidden
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[80vw] border-r border-border">
            <div className="flex items-center justify-end px-3 py-3">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="메뉴 닫기"
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="h-[calc(100%-3rem)]">
              <SidebarContent
                projectId={projectId}
                projectName={projectName}
                pathname={pathname}
                onNavigate={() => setIsOpen(false)}
              />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
