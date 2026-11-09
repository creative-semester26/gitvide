/** 팀이 한국에 있으므로 "하루"는 Asia/Seoul(UTC+9, 서머타임 없음) 기준으로 자른다. */
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 시각을 서울 기준 날짜로 바꾼다. 결과는 그 날짜의 UTC 자정이다(Prisma @db.Date 컬럼에 그대로 저장된다).
 * 예: 2026-11-08T16:00:00Z(서울 11-09 01:00) → 2026-11-09T00:00:00Z
 */
export function toSeoulDate(at: Date): Date {
  const seoul = new Date(at.getTime() + SEOUL_OFFSET_MS);
  return new Date(Date.UTC(seoul.getUTCFullYear(), seoul.getUTCMonth(), seoul.getUTCDate()));
}

/** 서울 기준 현재 시(0~23). 일일 작업을 정해진 시각에 돌릴 때 쓴다. */
export function seoulHour(at: Date): number {
  return new Date(at.getTime() + SEOUL_OFFSET_MS).getUTCHours();
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** YYYY-MM-DD */
export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
