"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { LayoutDashboard, ListTree, GitBranch, LogOut } from "lucide-react";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { cn } from "@/lib/utils";

function NavItem({
  href,
  label,
  icon: Icon,
  active,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
}) {
  return (
    <Link
      href={href}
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

export function ProjectSidebar({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const pathname = usePathname();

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
  ];

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-border bg-sidebar">
      <div className="px-4 py-5">
        <Link href="/projects" className="flex items-center gap-2">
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
            active={pathname === item.href || pathname?.startsWith(item.href + "/")}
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
    </aside>
  );
}
