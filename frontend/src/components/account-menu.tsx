"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authApi } from "@/lib/services/auth";
import { useSessionUser } from "@/lib/session";
import { githubConnectionLabel, resetUserProfile, useGithubConnected } from "@/lib/user-profile";
import { cn } from "@/lib/utils";

/**
 * GNB 오른쪽의 계정 메뉴. 아바타를 누르면 이름, GitHub 연동 상태(/users/me), 로그아웃이 나온다.
 */
export function AccountMenu() {
  const router = useRouter();
  // 실제 API 모드는 로그인 콜백 또는 재발급 직후(authApi.ensureSignedIn) /users/me로 이름을 채운다.
  const sessionUser = useSessionUser();
  const userName = sessionUser?.name ?? "사용자";
  const githubConnected = useGithubConnected();

  async function handleLogout() {
    resetUserProfile();
    try {
      await authApi.logout();
    } catch {
      // 서버 로그아웃이 실패해도 authApi.logout이 브라우저의 로그인 정보는 지운다.
      // 토큰이 이미 무효한 상태로 화면만 남는 것보다, 다시 로그인하게 하는 쪽이 안전하다.
    } finally {
      router.push("/login");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="계정 메뉴"
        className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <AvatarFallbackCircle label="나" src={sessionUser?.avatarUrl} className="h-8 w-8" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-0.5 px-2 py-1.5">
            <span className="truncate text-sm font-medium text-foreground">{userName}</span>
            <span
              className={cn(
                "truncate text-xs font-normal",
                githubConnected === false ? "text-destructive" : "text-muted-foreground"
              )}
            >
              {githubConnectionLabel(githubConnected)}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={handleLogout} className="gap-2 px-2">
          <LogOut className="h-4 w-4" />
          로그아웃
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
