"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  LayoutDashboard,
  ListTree,
  GitBranch,
  GitPullRequest,
  Settings,
  Menu,
  X,
  ChevronRight,
} from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { ProjectSwitcher } from "@/components/project-switcher";
import { projectApi } from "@/lib/services/project";
import { cn } from "@/lib/utils";

type NavEntry = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

function projectNavItems(projectId: string): NavEntry[] {
  return [
    { href: `/projects/${projectId}/dashboard`, label: "Dashboard", icon: LayoutDashboard },
    { href: `/projects/${projectId}/tasks`, label: "Task Tree", icon: ListTree },
    { href: `/projects/${projectId}/github`, label: "GitHub 연동", icon: GitBranch },
    { href: `/projects/${projectId}/github/issues`, label: "Issue / PR", icon: GitPullRequest },
    { href: `/projects/${projectId}/settings`, label: "설정", icon: Settings },
  ];
}

function NavItem({
  href,
  label,
  icon: Icon,
  active,
  onNavigate,
}: NavEntry & { active: boolean; onNavigate: () => void }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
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

/**
 * 사이드바 메뉴에 없는 하위 화면. GNB에는 화면 이름을, 사이드바에는 속한 메뉴를 현재 위치로 보여 준다.
 */
const SUB_PAGES = [
  { suffix: "/tasks/from-repository", parent: "/tasks", label: "레포로 Task Tree 만들기" },
];

function subPageOf(pathname: string | null) {
  const match = pathname?.match(/^(\/projects\/[^/]+)(\/.*)$/);
  if (!match) return undefined;
  const page = SUB_PAGES.find((sub) => sub.suffix === match[2]);
  return page && { label: page.label, parentHref: `${match[1]}${page.parent}` };
}

function SidebarContent({
  navItems,
  pathname,
  onNavigate,
}: {
  navItems: NavEntry[];
  pathname: string | null;
  onNavigate: () => void;
}) {
  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="px-4 py-5">
        <Link href="/projects" onClick={onNavigate} className="flex items-center gap-2">
          <Image src="/logo.png" alt="GitVide" width={28} height={28} className="rounded-md" />
          <span className="text-sm font-semibold text-foreground">GitVide</span>
        </Link>
      </div>

      <nav className="flex flex-1 flex-col gap-1 px-3 py-2">
        {navItems.map((item) => (
          <NavItem
            key={item.href}
            {...item}
            active={pathname === item.href || subPageOf(pathname)?.parentHref === item.href}
            onNavigate={onNavigate}
          />
        ))}
      </nav>
    </div>
  );
}

/**
 * 프로젝트 화면의 틀: 왼쪽 사이드바 + 오른쪽 위 GNB + 본문.
 * GNB 왼쪽에는 "내 프로젝트 › 프로젝트 이름 › 현재 화면" 경로를 둔다. 프로젝트 목록 화면의 GNB와
 * 같은 형태라 어디서든 한 번에 목록으로 돌아갈 수 있다. 프로젝트 이름은 여기에만 보여주고(누르면
 * 다른 프로젝트로 전환, ProjectSwitcher) 사이드바에는 메뉴만 둔다. 모바일에서는 폭이 좁아 "내 프로젝트"를 숨기고 메뉴 열기 버튼을 앞에 둔다.
 */
export function ProjectShell({
  projectId,
  children,
}: {
  projectId: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [projectName, setProjectName] = useState("프로젝트");
  const navItems = projectNavItems(projectId);
  const currentPage =
    navItems.find((item) => item.href === pathname)?.label ?? subPageOf(pathname)?.label;
  // 다른 프로젝트로 옮길 때 지금 보던 화면을 유지하려고, 프로젝트 id 뒤의 경로를 떼어 둔다.
  const section = pathname?.slice(`/projects/${projectId}`.length) || "/dashboard";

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

  // 메뉴를 연 채 창을 데스크톱 폭(lg, 1024px)으로 넓히면 메뉴는 CSS로 숨지만 모달 상태(스크롤 잠금,
  // 바깥 조작 차단)는 남는다. 고정 사이드바가 보이는 폭이 되면 메뉴를 닫는다.
  useEffect(() => {
    if (!isOpen) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const close = () => {
      if (desktop.matches) setIsOpen(false);
    };
    close();
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, [isOpen]);

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={setIsOpen}>
      <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
        {/* 데스크탑 고정 사이드바: 부모가 min-h-screen이라 h-full은 내용 높이로 줄어든다.
            화면 높이에 고정해 본문이 길어도 배경이 끊기지 않고 스크롤 중에도 메뉴가 보이게 한다. */}
        <aside className="hidden w-60 shrink-0 border-r border-border lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-y-auto">
          <SidebarContent
            navItems={navItems}
            pathname={pathname}
            onNavigate={() => {}}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <AppHeader>
            <DialogPrimitive.Trigger
              aria-label="메뉴 열기"
              className="-ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:hidden"
            >
              <Menu aria-hidden className="h-5 w-5" />
            </DialogPrimitive.Trigger>
            <nav aria-label="현재 위치" className="flex min-w-0 items-center gap-1.5 text-sm">
              <Link
                href="/projects"
                className="hidden shrink-0 rounded-sm py-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:inline"
              >
                내 프로젝트
              </Link>
              <ChevronRight
                aria-hidden
                className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block"
              />
              <ProjectSwitcher projectId={projectId} projectName={projectName} section={section} />
              {currentPage && (
                <>
                  <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span aria-current="page" className="shrink-0 font-medium text-foreground">
                    {currentPage}
                  </span>
                </>
              )}
            </nav>
          </AppHeader>
          <main className="min-w-0 flex-1 overflow-x-hidden">{children}</main>
        </div>

        {/* 모바일 오버레이 사이드바: 모달 대화 상자라 Esc·바깥 누르기로 닫히고, 열린 동안 Tab 이동이
            메뉴 안에 머물며, 닫으면 "메뉴 열기" 버튼으로 초점이 돌아온다. 뒤쪽 화면 스크롤도 잠긴다. */}
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-overlay lg:hidden" />
          <DialogPrimitive.Popup className="fixed inset-y-0 left-0 z-50 w-72 max-w-[80vw] border-r border-border bg-sidebar outline-none lg:hidden">
            <DialogPrimitive.Title className="sr-only">프로젝트 메뉴</DialogPrimitive.Title>
            <div className="flex items-center justify-end px-3 py-3">
              <DialogPrimitive.Close
                aria-label="메뉴 닫기"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X aria-hidden className="h-5 w-5" />
              </DialogPrimitive.Close>
            </div>
            <div className="h-[calc(100%-3.5rem)]">
              <SidebarContent
                navItems={navItems}
                pathname={pathname}
                onNavigate={() => setIsOpen(false)}
              />
            </div>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </div>
    </DialogPrimitive.Root>
  );
}
