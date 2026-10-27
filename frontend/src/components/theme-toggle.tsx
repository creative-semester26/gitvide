"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

// 서버와 하이드레이션 첫 렌더에서는 false, 그다음부터 true.
// 테마는 브라우저에서만 알 수 있으므로 그 전에는 아이콘 없이 자리만 잡는다.
const noop = () => () => {};
function useHydrated() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false
  );
}

/**
 * 테마 전환 버튼. 지금 다크면 해(라이트로 전환), 라이트면 달(다크로 전환)을 보여준다.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const hydrated = useHydrated();
  const isDark = resolvedTheme === "dark";
  const label = isDark ? "라이트 모드로 전환" : "다크 모드로 전환";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={hydrated ? label : "테마 전환"}
      title={hydrated ? label : undefined}
      disabled={!hydrated}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
        className
      )}
    >
      {hydrated && (isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />)}
    </button>
  );
}
