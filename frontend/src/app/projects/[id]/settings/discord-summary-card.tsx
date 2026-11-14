"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, CircleDashed, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeApiError } from "@/lib/api-error-messages";
import { isDiscordWebhookUrl } from "@/lib/discord-webhook";
import type { Project } from "@/lib/domains/project";
import { projectApi, type ProjectFields } from "@/lib/services/project";
import { cn } from "@/lib/utils";

const INVALID_MESSAGE = "Discord 웹훅 주소 형식이 아니에요";

/** 보낸 시각을 사용자 시간대의 HH:mm으로 */
function formatClock(iso: string) {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Discord 일일 요약 웹훅(11회차 D). 서버는 웹훅 주소를 돌려주지 않으므로(비밀 값) 입력칸은 항상
 * 비어 있고, 연결 여부는 discordWebhookConfigured로만 보여 준다. 저장한 주소도 화면에 남기지 않는다.
 */
export function DiscordSummaryCard({
  project,
  canEdit,
  onSaved,
}: {
  project: Project;
  canEdit: boolean;
  onSaved: (fields: ProjectFields) => void;
}) {
  const [url, setUrl] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const configured = project.discordWebhookConfigured === true;
  const busy = saving || sending;

  async function saveWebhook(next: string | null) {
    if (busy) return;
    setSaving(true);
    try {
      const fields = await projectApi.update(project.id, { discordWebhookUrl: next });
      onSaved(fields);
      setUrl("");
      toast.success(next ? "Discord 웹훅을 연결했어요" : "Discord 웹훅 연결을 해제했어요");
    } catch (err) {
      toast.error(describeApiError(err, "웹훅을 저장하지 못했어요"));
    } finally {
      setSaving(false);
    }
  }

  function handleSave() {
    const trimmed = url.trim();
    if (!isDiscordWebhookUrl(trimmed)) {
      setInvalid(true);
      return;
    }
    void saveWebhook(trimmed);
  }

  async function handleSend() {
    if (busy) return;
    setSending(true);
    try {
      const { sentAt } = await projectApi.sendDiscordSummary(project.id);
      toast.success(`Discord로 요약을 보냈어요 (${formatClock(sentAt)})`);
    } catch (err) {
      toast.error(describeApiError(err, "Discord로 보내지 못했어요"));
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="mt-6 border-border bg-card">
      <CardHeader>
        <h2 className="text-heading-card font-medium text-muted-foreground">Discord 일일 요약</h2>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          매일 오전 9시(서울)에 진행률 변화·마감까지 남은 날·살펴볼 Task를 팀 채널로 보내요.
        </p>
        <p
          className={cn(
            "inline-flex items-center gap-1.5 text-sm font-medium",
            configured ? "text-primary" : "text-muted-foreground"
          )}
        >
          {configured ? (
            <CheckCircle2 aria-hidden className="h-4 w-4" />
          ) : (
            <CircleDashed aria-hidden className="h-4 w-4" />
          )}
          {configured ? "연결됨" : "설정 안 됨"}
        </p>

        <div className="space-y-2">
          <Label htmlFor="discord-webhook-url">웹훅 주소</Label>
          <Input
            id="discord-webhook-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setInvalid(false);
            }}
            placeholder="https://discord.com/api/webhooks/…"
            disabled={!canEdit || busy}
            aria-invalid={invalid}
            aria-describedby={cn(
              "discord-webhook-hint",
              invalid && "discord-webhook-error"
            )}
          />
          {invalid && (
            <p id="discord-webhook-error" className="text-xs text-destructive">
              {INVALID_MESSAGE}
            </p>
          )}
          <p id="discord-webhook-hint" className="text-xs text-muted-foreground">
            Discord 채널 설정 → 연동 → 웹후크에서 복사한 주소예요.
            {configured && canEdit && " 새 주소를 저장하면 바뀌어요."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={handleSave} disabled={!canEdit || busy || !url.trim()} className="gap-2">
            {saving && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
            웹훅 저장
          </Button>
          <Button
            variant="outline"
            onClick={handleSend}
            disabled={!canEdit || !configured || busy}
            className="gap-2 border-border"
          >
            {sending ? (
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            ) : (
              <Send aria-hidden className="h-4 w-4" />
            )}
            {sending ? "보내는 중..." : "테스트 전송"}
          </Button>
          {configured && (
            <Button
              variant="outline"
              onClick={() => saveWebhook(null)}
              disabled={!canEdit || busy}
              className="border-border"
            >
              연결 해제
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
