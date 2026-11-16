/**
 * 프로젝트 마감일(`YYYY-MM-DD`, docs/api/api-projects.md) 표시용 도우미.
 * 서버는 날짜만 저장하므로 시각은 보지 않고, 브라우저의 현지 날짜끼리 비교한다.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function toLocalDayIndex(year: number, monthIndex: number, day: number) {
  // UTC로 계산해 서머타임 같은 시각 차이가 날짜 수에 섞이지 않게 한다.
  return Date.UTC(year, monthIndex, day) / DAY_MS;
}

/** 오늘부터 마감일까지 남은 날. 오늘이면 0, 지났으면 음수. */
export function daysUntil(dueDate: string, today: Date = new Date()): number {
  const [year, month, day] = dueDate.split("-").map(Number);
  return (
    toLocalDayIndex(year, month - 1, day) -
    toLocalDayIndex(today.getFullYear(), today.getMonth(), today.getDate())
  );
}

/** "D-37", "D-day", "3일 지남" */
export function formatDueLabel(dueDate: string, today: Date = new Date()): string {
  const days = daysUntil(dueDate, today);
  if (days > 0) return `D-${days}`;
  if (days === 0) return "D-day";
  return `${-days}일 지남`;
}
