"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeApiError } from "@/lib/api-error-messages";
import { MEMBER_ROLE_LABEL, type Member } from "@/lib/domains/member";
import { projectApi } from "@/lib/services/project";
import { cn } from "@/lib/utils";

type InviteRole = "MEMBER" | "ADMIN";

/**
 * GitHub 아이디로 팀원 초대(팀원 A의 POST /projects/:projectId/members, 12회차 새 프로젝트 만들기 3단계).
 * - 서버는 GitVide에 한 번 이상 로그인한 사용자만 찾는다. 없으면 USER_NOT_FOUND 안내를 보여 준다.
 * - 관리자 초대는 소유자만 할 수 있어(서버 규칙) canInviteAdmin이 false면 역할 선택을 숨긴다.
 */
export function MemberInviteCard({
  projectId,
  canInviteAdmin,
  className,
}: {
  projectId: string;
  canInviteAdmin: boolean;
  className?: string;
}) {
  const [githubLogin, setGithubLogin] = useState("");
  const [role, setRole] = useState<InviteRole>("MEMBER");
  const [pending, setPending] = useState(false);
  const [invited, setInvited] = useState<Member[]>([]);

  async function invite() {
    // 서버 검증과 같게 앞의 @는 떼고 보낸다(사람들이 "@아이디"로 적는 경우가 많다).
    const login = githubLogin.trim().replace(/^@/, "");
    if (!login || pending) return;
    setPending(true);
    try {
      const member = await projectApi.addMember(projectId, { githubLogin: login, role });
      setInvited((prev) => [...prev, member]);
      setGithubLogin("");
      toast.success(`${member.user.name}님을 ${MEMBER_ROLE_LABEL[member.role]}(으)로 초대했어요`);
    } catch (err) {
      toast.error(describeApiError(err, "팀원을 초대하지 못했어요"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className={cn("border-border bg-card", className)}>
      <CardHeader>
        <h2 className="text-heading-card font-medium text-muted-foreground">팀원 초대</h2>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          GitVide에 한 번 이상 로그인한 사람만 GitHub 아이디로 초대할 수 있어요.
        </p>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void invite();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="invite-github-login">GitHub 아이디</Label>
            <Input
              id="invite-github-login"
              placeholder="예: octocat"
              autoComplete="off"
              value={githubLogin}
              onChange={(e) => setGithubLogin(e.target.value)}
              disabled={pending}
            />
          </div>
          {canInviteAdmin && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">역할</legend>
              <div className="flex gap-2">
                {(["MEMBER", "ADMIN"] as const).map((value) => (
                  <Button
                    key={value}
                    type="button"
                    variant={role === value ? "default" : "outline"}
                    aria-pressed={role === value}
                    onClick={() => setRole(value)}
                    disabled={pending}
                    className={cn(role !== value && "border-border")}
                  >
                    {MEMBER_ROLE_LABEL[value]}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
          <Button
            type="submit"
            disabled={!githubLogin.trim() || pending}
            className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {pending ? "초대하는 중..." : "초대하기"}
          </Button>
        </form>
        {invited.length > 0 && (
          <ul aria-label="초대한 팀원" className="space-y-1 text-sm">
            {invited.map((member) => (
              <li key={member.id} className="flex items-center justify-between rounded-md bg-secondary/40 px-3 py-2">
                <span className="text-foreground">
                  {member.user.name}
                  {member.user.githubLogin && (
                    <span className="text-muted-foreground"> @{member.user.githubLogin}</span>
                  )}
                </span>
                <span className="text-muted-foreground">{MEMBER_ROLE_LABEL[member.role]}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
