/**
 * 서버가 내려주는 ISO 8601 시각을 화면 문구로 바꾼다.
 *
 * 서버에서 "2시간 전" 같은 문자열을 받으면 화면에 오래 머무는 동안 값이 갱신되지 않으므로,
 * 시각은 ISO로 받고 변환은 프론트에서 한다(docs/api/api-requirements-frontend.md 3).
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "방금 전" / "N분 전" / "N시간 전" / "N일 전", 7일이 넘으면 날짜로 표시한다. */
export function formatRelativeTime(
  iso: string | undefined,
  now: Date = new Date()
): string {
  if (!iso) return "";
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "";

  const diff = now.getTime() - time;
  // 서버·클라이언트 시계 차이로 미래 시각이 오는 경우가 있어 방금 전으로 처리한다.
  if (diff < MINUTE) return "방금 전";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}분 전`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}시간 전`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}일 전`;
  return formatDate(iso);
}

/** "2026.09.21" 형태. 목록의 생성일처럼 절대 시각을 보여줄 때 사용한다. */
export function formatDate(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}.${month}.${day}`;
}
