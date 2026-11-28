"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, ExternalLink, Loader2, Sparkles, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { describeApiError } from "@/lib/api-error-messages";
import { TRUSTED_AUTHOR_ASSOCIATIONS, type LinkSuggestion } from "@/lib/domains/github";
import { githubApi } from "@/lib/services/github";

const REASON_LABEL: Record<LinkSuggestion["reason"], string> = {
  BODY: "PR 본문",
  BRANCH: "브랜치 이름",
  // 12회차 B: Task 표기 없이 제목·본문 내용이 비슷해 찾은 추천. 표기 기반보다 근거가 약해 근거 낱말을 함께 보여 준다.
  CONTENT: "내용 유사",
};

/** 서버가 아직 모르는 이유 값을 보내도 빈 뱃지가 되지 않게 원래 값을 쓴다. */
function reasonLabel(reason: string) {
  return REASON_LABEL[reason as LinkSuggestion["reason"]] ?? reason;
}

/** 탈퇴한 계정 등 작성자를 알 수 없는 PR */
const UNKNOWN_AUTHOR = "알 수 없는 작성자";

function isOutsider(s: LinkSuggestion) {
  return (
    s.headRepoIsFork ||
    s.authorAssociation === null ||
    !TRUSTED_AUTHOR_ASSOCIATIONS.includes(s.authorAssociation)
  );
}

/**
 * 매핑 자동 추천(10회차 D). PR 본문·브랜치의 Task 표기로 찾은 PR을 바로 매핑하지 않고 팀원이
 * [연결]·[무시]로 확인한다. 외부 기여자·포크 PR은 경고 뱃지를 붙인다(2026-11-13 보안 검토).
 * 계약은 팀원 D 제안을 팀원 A가 11회차에 서버로 구현했다. 실제 서버에 API가 없으면(404) 아무것도 그리지 않는다.
 * 12회차 B: 내용 기반 추천(CONTENT)은 "내용 유사" 뱃지와 근거 낱말(matchedTerms)을 함께 보여 준다.
 */
export function LinkSuggestionsCard({
  projectId,
  onLinked,
}: {
  projectId: string;
  onLinked: () => void;
}) {
  const [suggestions, setSuggestions] = useState<LinkSuggestion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    githubApi
      .listLinkSuggestions(projectId)
      .then((data) => {
        if (!cancelled) setSuggestions(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // 서버에 아직 없는 API(404)는 기능이 없는 것으로 보고 조용히 숨긴다.
        if (err instanceof ApiError && err.status === 404) setSuggestions([]);
        else setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  async function resolve(s: LinkSuggestion, action: "accept" | "dismiss") {
    if (pendingId) return;
    setPendingId(s.id);
    try {
      if (action === "accept") {
        await githubApi.acceptLinkSuggestion(projectId, s.id);
        toast.success(`PR #${s.githubItemNumber}을 "${s.taskTitle}"에 연결했어요`);
        onLinked();
      } else {
        await githubApi.dismissLinkSuggestion(projectId, s.id);
      }
      setSuggestions((prev) => prev?.filter((x) => x.id !== s.id) ?? prev);
    } catch (err) {
      // 이미 수동으로 매핑됐으면 서버가 추천을 지운다. 목록에서도 빼고 화면을 새로 고친다.
      if (err instanceof ApiError && err.is("LINK_ALREADY_EXISTS")) {
        setSuggestions((prev) => prev?.filter((x) => x.id !== s.id) ?? prev);
        onLinked();
      }
      toast.error(describeApiError(err, "추천을 처리하지 못했어요"));
    } finally {
      setPendingId(null);
    }
  }

  if (failed) {
    return (
      <p className="mb-4 text-sm text-muted-foreground" role="status">
        추천 연결을 불러오지 못했어요
      </p>
    );
  }
  if (!suggestions || suggestions.length === 0) return null;

  return (
    <Card className="mb-6 border-primary/30 bg-card">
      <CardHeader className="pb-0">
        <h2 className="flex items-center gap-2 text-heading-card font-medium text-foreground">
          <Sparkles aria-hidden className="h-4 w-4 text-primary" />
          추천 연결 {suggestions.length}건
        </h2>
        <p className="text-xs text-muted-foreground">
          PR 본문의 <code className="font-mono">Task: &lt;id&gt;</code>나 브랜치 이름, 또는 열린 PR의
          제목·본문 내용으로 찾았어요. 확인한 것만 연결돼요.
        </p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {suggestions.map((s) => {
            const outsider = isOutsider(s);
            const busy = pendingId === s.id;
            return (
              <li
                key={s.id}
                aria-label={`#${s.githubItemNumber} ${s.title}`}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">PR #{s.githubItemNumber}</span>
                    <Badge variant="outline" className="border-border text-muted-foreground">
                      {reasonLabel(s.reason)}
                    </Badge>
                    {outsider && (
                      <Badge
                        variant="outline"
                        title={`${s.author ?? UNKNOWN_AUTHOR}${s.headRepoIsFork ? " · 포크 저장소" : ""} — 팀 밖에서 연 PR이에요. 내용을 확인한 뒤 연결하세요.`}
                        className="gap-1 border-warning/50 text-warning"
                      >
                        <AlertTriangle aria-hidden className="h-3 w-3" />
                        외부 기여자
                      </Badge>
                    )}
                  </div>
                  <a
                    href={s.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-6 max-w-full items-center gap-1 rounded-sm text-sm font-medium text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="truncate">{s.title}</span>
                    <ExternalLink aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground" />
                  </a>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.author ?? UNKNOWN_AUTHOR} → <span className="text-foreground">{s.taskTitle}</span>
                  </p>
                  {s.reason === "CONTENT" && s.matchedTerms && s.matchedTerms.length > 0 && (
                    <p className="truncate text-xs text-muted-foreground">
                      겹친 낱말: {s.matchedTerms.join(" · ")}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    onClick={() => resolve(s, "accept")}
                    disabled={pendingId !== null}
                    className="gap-1"
                  >
                    {busy ? (
                      <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check aria-hidden className="h-3.5 w-3.5" />
                    )}
                    연결
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => resolve(s, "dismiss")}
                    disabled={pendingId !== null}
                    className="gap-1 border-border"
                  >
                    <X aria-hidden className="h-3.5 w-3.5" />
                    무시
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
