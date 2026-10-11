import { describe, expect, it } from "vitest";
import { mergeRecentActivity } from "@/lib/github-activity";
import { formatDate, formatRelativeTime } from "@/lib/format-time";
import type { GithubItem } from "@/lib/domains/github";

function item(
  number: number,
  itemType: GithubItem["itemType"],
  extra: Partial<GithubItem> = {}
): GithubItem {
  return {
    number,
    title: `#${number}`,
    itemType,
    state: "OPEN",
    htmlUrl: `https://github.com/o/r/${itemType === "pr" ? "pull" : "issues"}/${number}`,
    assignees: [],
    ...extra,
  };
}

describe("mergeRecentActivity", () => {
  it("Issue와 PR을 합쳐 번호가 큰(최근에 만든) 것부터 정렬한다", () => {
    // 실제 응답에는 시각이 없다. GitHub는 Issue와 PR 번호를 한 순서로 매긴다.
    const merged = mergeRecentActivity(
      [item(5, "issue"), item(2, "issue")],
      [item(7, "pr"), item(3, "pr", { state: "MERGED" })]
    );
    expect(merged.map((i) => `${i.itemType}-${i.number}`)).toEqual([
      "pr-7",
      "issue-5",
      "pr-3",
      "issue-2",
    ]);
  });

  it("서버가 준 순서와 상관없이 정렬한다", () => {
    const merged = mergeRecentActivity([item(1, "issue"), item(9, "issue")], []);
    expect(merged.map((i) => i.number)).toEqual([9, 1]);
  });

  it("limit만큼만 남긴다", () => {
    const issues = [item(3, "issue"), item(2, "issue"), item(1, "issue")];
    expect(mergeRecentActivity(issues, [], 2).map((i) => i.number)).toEqual([3, 2]);
    expect(mergeRecentActivity(issues, [], 0)).toHaveLength(0);
  });

  it("활동이 없으면 빈 배열을 돌려준다 (Repository 미연결 화면)", () => {
    expect(mergeRecentActivity([], [])).toEqual([]);
  });

  it("입력 배열을 바꾸지 않는다", () => {
    const issues = [item(1, "issue"), item(2, "issue")];
    mergeRecentActivity(issues, []);
    expect(issues.map((i) => i.number)).toEqual([1, 2]);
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
