/**
 * Discord 웹훅 주소 형식. 서버(backend/src/projects/projects.service.ts)와 같은 규칙이다.
 * 화면은 저장 전에 미리 알려 주는 용도로만 쓰고, 최종 판단은 서버가 한다(400 VALIDATION_ERROR).
 */
export const DISCORD_WEBHOOK_PATTERN =
  /^https:\/\/(?:(?:canary|ptb)\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;

export function isDiscordWebhookUrl(value: string): boolean {
  return DISCORD_WEBHOOK_PATTERN.test(value.trim());
}
