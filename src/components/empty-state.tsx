import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 목록·차트에 보여줄 데이터가 없을 때의 공용 안내.
 * - default: 화면 본문 전체를 차지하는 빈 상태 (프로젝트 목록, Task Tree 등)
 * - compact: 카드 안쪽처럼 좁은 영역의 빈 상태 (Dashboard 차트·최근 활동 등)
 * 가능하면 `action`으로 다음에 할 일을 버튼으로 함께 제시한다.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  size = "default",
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  size?: "default" | "compact";
}) {
  const compact = size === "compact";
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center rounded-lg border border-dashed border-border",
        compact ? "gap-3 px-4 py-8" : "gap-4 px-4 py-24"
      )}
    >
      <Icon
        aria-hidden
        className={cn("text-muted-foreground", compact ? "h-6 w-6" : "h-10 w-10")}
      />
      <div className="space-y-1">
        <p className="text-body font-medium text-foreground">{title}</p>
        {description && (
          <p
            className={cn(
              "text-muted-foreground",
              compact ? "text-caption" : "text-body"
            )}
          >
            {description}
          </p>
        )}
      </div>
      {action && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {action}
        </div>
      )}
    </div>
  );
}
