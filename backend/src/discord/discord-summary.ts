import { StalledTask, STALLED_AFTER_DAYS } from './stalled-tasks';

/** Discord 메시지 본문 최대 길이 */
export const DISCORD_CONTENT_MAX_LENGTH = 2000;
// 정체 Task는 이 개수까지만 적고 나머지는 "외 N건"으로 줄인다
const STALLED_LIST_LIMIT = 5;

export interface DiscordSummaryInput {
  projectName: string;
  /** YYYY-MM-DD (Asia/Seoul) */
  date: string;
  progress: number;
  /** 직전 기록의 진행률. 기록이 없으면 null */
  previousProgress: number | null;
  doneLeafCount: number;
  totalLeafCount: number;
  inProgressCount: number;
  stalledTasks: StalledTask[];
  /** 마감일까지 남은 일수(오늘이 마감일이면 0, 지났으면 음수). 마감일이 없으면 null */
  daysUntilDue: number | null;
  dashboardUrl: string | null;
}

/**
 * Discord 일일 요약 메시지 (11회차 팀원 A, PRD "Discord 일일 요약").
 * 특정 팀원을 지목하지 않는다: 담당자 이름·멘션을 넣지 않고 팀 전체 상황만 적는다(감시 도구처럼 느껴지지 않도록).
 */
export function buildDiscordSummary(input: DiscordSummaryInput): string {
  const lines: string[] = [`📊 **${input.projectName}** 일일 요약 (${input.date})`, ''];

  const change =
    input.previousProgress === null
      ? ''
      : ` (${formatChange(input.progress - input.previousProgress)})`;
  lines.push(
    `진행률 **${input.progress}%**${change} · 완료 ${input.doneLeafCount}/${input.totalLeafCount} · 진행 중 ${input.inProgressCount}`,
  );

  if (input.daysUntilDue !== null) {
    lines.push(formatDue(input.daysUntilDue));
  }

  lines.push('');
  if (input.stalledTasks.length === 0) {
    lines.push('멈춰 있는 Task가 없습니다. 👍');
  } else {
    lines.push(`⏸ 살펴볼 Task ${input.stalledTasks.length}건`);
    for (const task of input.stalledTasks.slice(0, STALLED_LIST_LIMIT)) {
      lines.push(`- ${truncate(task.title, 80)} — ${formatReason(task)}`);
    }
    const rest = input.stalledTasks.length - STALLED_LIST_LIMIT;
    if (rest > 0) lines.push(`- 외 ${rest}건`);
  }

  if (input.dashboardUrl) lines.push('', `대시보드: ${input.dashboardUrl}`);

  const content = lines.join('\n');
  return content.length > DISCORD_CONTENT_MAX_LENGTH
    ? `${content.slice(0, DISCORD_CONTENT_MAX_LENGTH - 1)}…`
    : content;
}

function formatChange(diff: number): string {
  if (diff > 0) return `지난 기록보다 +${diff}%p`;
  if (diff < 0) return `지난 기록보다 ${diff}%p`;
  return '지난 기록과 같음';
}

function formatDue(days: number): string {
  if (days > 0) return `🗓 마감까지 ${days}일 (D-${days})`;
  if (days === 0) return '🗓 오늘이 마감일입니다 (D-day)';
  return `🗓 마감일이 ${-days}일 지났습니다`;
}

function formatReason(task: StalledTask): string {
  if (task.reason === 'NO_LINK') return '진행 중이지만 연결된 Issue/PR이 없어요';
  return `${Math.max(task.idleDays, STALLED_AFTER_DAYS)}일째 업데이트가 없어요`;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
