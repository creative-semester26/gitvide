import { describe, expect, it } from "vitest";
import { isDiscordWebhookUrl } from "@/lib/discord-webhook";

describe("isDiscordWebhookUrl", () => {
  it.each([
    "https://discord.com/api/webhooks/123/abc_DEF-1",
    "https://ptb.discordapp.com/api/webhooks/1/x",
    "https://canary.discord.com/api/webhooks/9/tok",
    "  https://discord.com/api/webhooks/1/tok  ",
  ])("서버가 받는 주소는 통과한다: %s", (url) => {
    expect(isDiscordWebhookUrl(url)).toBe(true);
  });

  it.each([
    "http://discord.com/api/webhooks/1/x",
    "https://evil.com/api/webhooks/1/x",
    "https://discord.com.evil.com/api/webhooks/1/x",
    "https://discord.com/api/webhooks/abc/x",
    "https://discord.com/api/webhooks/1/x/extra",
    "",
  ])("다른 주소는 거부한다: %s", (url) => {
    expect(isDiscordWebhookUrl(url)).toBe(false);
  });
});
