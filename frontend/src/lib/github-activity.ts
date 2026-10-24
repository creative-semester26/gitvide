import type { GithubItem } from "@/lib/domains/github";

/**
 * Dashboard의 "최근 GitHub 활동" 목록을 만든다.
 *
 * 팀원 B의 API에는 활동 요약 전용 엔드포인트가 없고 Issue(/issues)와 PR(/pulls)이
 * 분리되어 있다. 따라서 두 응답을 프론트에서 합쳐 최근 것부터 자른다.
 *
 * 6주차 실제 응답에는 createdAt·updatedAt이 없어 시각으로 정렬할 수 없다. 대신 번호를 쓴다.
 * GitHub는 한 저장소의 Issue와 PR에 번호를 하나의 순서로 매기므로, 번호가 클수록 나중에
 * 만들어진 항목이다(= 최근 생성순). "최근 갱신순"은 시각 필드가 생겨야 가능하다
 * (docs/api/api-requirements-frontend.md 10절, 팀원 B 요청 사항).
 */

export const DEFAULT_ACTIVITY_LIMIT = 5;

export function mergeRecentActivity(
  issues: GithubItem[],
  pulls: GithubItem[],
  limit: number = DEFAULT_ACTIVITY_LIMIT
): GithubItem[] {
  if (limit <= 0) return [];
  return [...issues, ...pulls].sort((a, b) => b.number - a.number).slice(0, limit);
}
