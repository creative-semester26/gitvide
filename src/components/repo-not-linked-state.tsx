import Link from "next/link";
import { GitBranch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";

/**
 * Repository를 아직 연결하지 않은 프로젝트의 빈 상태.
 * Dashboard 최근 활동과 Issue / PR 목록이 같은 안내와 이동 버튼을 쓴다.
 */
export function RepoNotLinkedState({
  projectId,
  size,
}: {
  projectId: string;
  size?: "default" | "compact";
}) {
  return (
    <EmptyState
      icon={GitBranch}
      size={size}
      title="연결된 Repository가 없어요"
      description="Repository를 연결하면 Issue와 PR을 가져와 Task와 매핑할 수 있어요"
      action={
        <Button
          render={<Link href={`/projects/${projectId}/github`} />}
          nativeButton={false}
          className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
        >
          <GitBranch className="h-4 w-4" />
          GitHub 연동으로 이동
        </Button>
      }
    />
  );
}
