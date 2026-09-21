import { describe, expect, it } from "vitest";
import { mergeRecentActivity } from "@/lib/github-activity";
import { formatDate, formatRelativeTime } from "@/lib/format-time";
import type { GithubItem } from "@/lib/domains/github";

function item(
  number: number,
  itemType: GithubItem["itemType"],
  updatedAt: string,
  extra: Partial<GithubItem> = {}
): GithubItem {
  return {
    number,
    title: `#${number}`,
    itemType,
    state: "open",
    assignee: "테스터",
    labels: [],
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt,
    ...extra,
  };
}

describe("mergeRecentActivity", () => {
  it("Issue와 PR을 합쳐 최신순으로 정렬한다", () => {
    const merged = mergeRecentActivity(
      [item(1, "issue", "2026-09-20T00:00:00Z")],
      [item(2, "pr", "2026-09-21T00:00:00Z")]
    );

    expect(merged.map((i) => i.number)).toEqual([2, 1]);
  });

  it("병합된 PR은 mergedAt을 기준으로 정렬한다", () => {
    const merged = mergeRecentActivity(
      [item(1, "issue", "2026-09-20T12:00:00Z")],
      [
        item(2, "pr", "2026-09-19T00:00:00Z", {
          state: "merged",
          mergedAt: "2026-09-21T00:00:00Z",
        }),
      ]
    );

    expect(merged[0].number).toBe(2);
  });

  it("limit만큼만 남긴다", () => {
    const issues = [
      item(1, "issue", "2026-09-21T03:00:00Z"),
      item(2, "issue", "2026-09-21T02:00:00Z"),
      item(3, "issue", "2026-09-21T01:00:00Z"),
    ];
    expect(mergeRecentActivity(issues, [], 2)).toHaveLength(2);
    expect(mergeRecentActivity(issues, [], 0)).toHaveLength(0);
  });

  it("활동이 없으면 빈 배열을 돌려준다 (Repository 미연결 화면)", () => {
    expect(mergeRecentActivity([], [])).toEqual([]);
  });

  it("같은 시각이면 번호가 큰 항목을 먼저 둬 순서를 고정한다", () => {
    const merged = mergeRecentActivity(
      [item(7, "issue", "2026-09-21T00:00:00Z")],
      [item(9, "pr", "2026-09-21T00:00:00Z")]
    );
    expect(merged.map((i) => i.number)).toEqual([9, 7]);
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-09-21T12:00:00Z");

  it("ISO 8601 시각을 상대 시간으로 바꾼다", () => {
    expect(formatRelativeTime("2026-09-21T11:59:30Z", now)).toBe("방금 전");
    expect(formatRelativeTime("2026-09-21T11:30:00Z", now)).toBe("30분 전");
    expect(formatRelativeTime("2026-09-21T09:00:00Z", now)).toBe("3시간 전");
    expect(formatRelativeTime("2026-09-19T12:00:00Z", now)).toBe("2일 전");
  });

  it("7일이 넘으면 날짜로 표시한다", () => {
    expect(formatRelativeTime("2026-09-01T12:00:00Z", now)).toBe(
      formatDate("2026-09-01T12:00:00Z")
    );
  });

  it("값이 없거나 형식이 잘못되면 빈 문자열이다", () => {
    expect(formatRelativeTime(undefined, now)).toBe("");
    expect(formatRelativeTime("어제", now)).toBe("");
    expect(formatDate("어제")).toBe("");
  });

  it("서버·클라이언트 시계 차이로 미래 시각이 와도 깨지지 않는다", () => {
    expect(formatRelativeTime("2026-09-21T12:05:00Z", now)).toBe("방금 전");
  });
});
