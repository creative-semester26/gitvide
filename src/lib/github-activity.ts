import type { GithubItem } from "@/lib/domains/github";

/**
 * Dashboard의 "최근 GitHub 활동" 목록을 만든다.
 *
 * 팀원 B의 3주차 명세에는 활동 요약 전용 엔드포인트가 없고 Issue(/issues)와 PR(/pulls)이
 * 분리되어 있다. 따라서 두 응답을 프론트에서 합쳐 최신순으로 자른다.
 * 요약 엔드포인트가 신설되면 이 함수는 걷어내고 서버 응답을 그대로 쓰면 된다.
 */

export const DEFAULT_ACTIVITY_LIMIT = 5;

/** 활동 정렬 기준 시각. 병합된 PR은 병합 시각을, 그 외는 마지막 갱신 시각을 쓴다. */
export function activityTimestamp(item: GithubItem): string {
  return item.mergedAt ?? item.updatedAt;
}

export function mergeRecentActivity(
  issues: GithubItem[],
  pulls: GithubItem[],
  limit: number = DEFAULT_ACTIVITY_LIMIT
): GithubItem[] {
  if (limit <= 0) return [];

  return [...issues, ...pulls]
    .slice()
    .sort((a, b) => {
      const diff =
        new Date(activityTimestamp(b)).getTime() -
        new Date(activityTimestamp(a)).getTime();
      // 시각이 같으면 번호가 큰(최근에 만들어진) 항목을 위로 올려 순서를 고정한다.
      return diff !== 0 ? diff : b.number - a.number;
    })
    .slice(0, limit);
}
