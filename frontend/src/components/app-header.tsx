"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { AccountMenu } from "@/components/account-menu";
import { ThemeToggle } from "@/components/theme-toggle";

/**
 * 화면 맨 위 GNB. 왼쪽은 화면마다 다른 내용(경로, 모바일 메뉴 버튼 등)을 children으로 받고,
 * 오른쪽에는 항상 테마 버튼과 계정 메뉴를 둔다.
 * 프로젝트 화면에서는 사이드바 오른쪽 내용 영역 위에(ProjectShell), 프로젝트 목록·생성 화면에서는
 * 전체 폭으로(ProjectsHeader) 놓인다.
 */
export function AppHeader({ children }: { children: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur supports-backdrop-filter:bg-background/75 sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      <div className="flex shrink-0 items-center gap-2">
        <ThemeToggle />
        <AccountMenu />
      </div>
    </header>
  );
}

// 사이드바가 없는 화면과 GNB에 보일 이름. 여기에 없는 경로(/projects/[id]/...)는
// ProjectShell이 자기 GNB를 그리므로 ProjectsHeader는 아무것도 그리지 않는다.
const TOP_LEVEL_PAGES: Record<string, string | undefined> = {
  "/projects": undefined,
  "/projects/new": "새 프로젝트",
};

/**
 * 사이드바가 없는 화면(프로젝트 목록·새 프로젝트)의 본문 영역. 화면 낭독기가 본문으로 바로 건너뛸 수 있게
 * main으로 감싼다. 프로젝트 안쪽 화면은 ProjectShell이 main을 그리므로 겹치지 않게 그대로 둔다.
 */
export function ProjectsMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === null || !(pathname in TOP_LEVEL_PAGES)) return <>{children}</>;
  return <main className="flex flex-1 flex-col">{children}</main>;
}

/**
 * 사이드바가 없는 화면(프로젝트 목록·새 프로젝트)의 GNB. projects/layout.tsx에서 한 번 넣는다.
 * 로고 뒤에 "내 프로젝트" 경로를 두고, 하위 화면이면 그 뒤에 현재 화면 이름을 붙인다.
 */
export function ProjectsHeader() {
  const pathname = usePathname();
  if (pathname === null || !(pathname in TOP_LEVEL_PAGES)) return null;
  const current = TOP_LEVEL_PAGES[pathname];

  return (
    <AppHeader>
      <Link href="/projects" className="flex shrink-0 items-center gap-2">
        <Image src="/logo.png" alt="" width={24} height={24} className="rounded-md" />
        <span className="text-sm font-semibold text-foreground">GitVide</span>
      </Link>
      <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
      <nav aria-label="현재 위치" className="flex min-w-0 items-center gap-1.5 text-sm">
        {current ? (
          <>
            <Link
              href="/projects"
              className="truncate rounded-sm py-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              내 프로젝트
            </Link>
            <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span aria-current="page" className="truncate font-medium text-foreground">
              {current}
            </span>
          </>
        ) : (
          <span aria-current="page" className="truncate font-medium text-foreground">
            내 프로젝트
          </span>
        )}
      </nav>
    </AppHeader>
  );
}
