import { Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import DashboardPage from "@/app/projects/[id]/dashboard/page";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";
import { mockMembers } from "@/lib/domains/member";
import { mockProjects } from "@/lib/domains/project";
import { mockTaskTree } from "@/lib/domains/task";
import type { GithubItem } from "@/lib/domains/github";

/**
 * 모바일 Dashboard 배치(10회차 D, 설계 2026-11-14-member-d-precomplete-design.md 2번).
 * 모바일에서는 DOM 순서 그대로 요약 → 상태 분포 → 최근 활동 → 팀원 카드(2열) → 기능별 진행도로 보이고,
 * sm 이상에서는 grid 배치로 기존 화면(팀원 카드 → 차트 두 개 → 최근 활동)을 되살린다.
 */

// Chart.js는 jsdom canvas에서 그릴 수 없다. 자리만 남긴다.
vi.mock("@/components/charts/feature-progress-chart", () => ({
  FeatureProgressChart: () => <div>feature-chart</div>,
}));
vi.mock("@/components/charts/task-status-chart", () => ({
  TaskStatusChart: () => <div>status-chart</div>,
}));
vi.mock("@/components/github-sync-button", () => ({ GithubSyncButton: () => null }));

const activity: GithubItem = {
  number: 33,
  title: "진행률 차트 색상 접근성 개선",
  itemType: "issue",
  state: "OPEN",
  htmlUrl: "https://github.com/o/r/issues/33",
  assignees: [],
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
} as GithubItem;

async function renderDashboard() {
  vi.spyOn(projectApi, "get").mockResolvedValue(mockProjects[0]);
  vi.spyOn(projectApi, "members").mockResolvedValue(mockMembers);
  vi.spyOn(projectApi, "tasks").mockResolvedValue(mockTaskTree);
  vi.spyOn(projectApi, "progress").mockRejectedValue(new Error("no progress"));
  vi.spyOn(githubApi, "listRecentActivity").mockResolvedValue([activity]);
  const params = Object.assign(Promise.resolve({ id: "1" }), {
    status: "fulfilled",
    value: { id: "1" },
  });
  render(
    <Suspense fallback={null}>
      <DashboardPage params={params} searchParams={Promise.resolve({})} />
    </Suspense>
  );
  await screen.findByText("최근 GitHub 활동");
}

function follows(a: Element, b: Element) {
  return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("모바일 Dashboard 배치", () => {
  it("DOM 순서가 상태 분포 → 최근 활동 → 팀원 카드 → 기능별 진행도다", async () => {
    await renderDashboard();
    const status = screen.getByRole("heading", { name: "Task 상태 분포" });
    const recent = screen.getByRole("heading", { name: "최근 GitHub 활동" });
    const member = screen.getByText(mockMembers[0].user.name);
    const feature = screen.getByRole("heading", { name: "기능별 진행도" });

    expect(follows(status, recent)).toBe(true);
    expect(follows(recent, member)).toBe(true);
    expect(follows(member, feature)).toBe(true);
  });

  it("팀원 카드는 모바일에서 2열, 넓은 화면에서 4열이다", async () => {
    await renderDashboard();
    const grid = screen.getByText(mockMembers[0].user.name).closest("[data-slot=member-grid]");
    expect(grid).toHaveClass("grid-cols-2", "lg:grid-cols-4");
  });

  it("sm 이상에서는 기존 순서(팀원 카드 → 기능별 진행도 → 상태 분포 → 최근 활동)로 놓는다", async () => {
    await renderDashboard();
    const section = (name: string) =>
      screen.getByRole("heading", { name }).closest("[data-slot=dashboard-section]");
    const members = screen
      .getByText(mockMembers[0].user.name)
      .closest("[data-slot=dashboard-section]");

    expect(members).toHaveClass("sm:row-start-1");
    expect(section("기능별 진행도")).toHaveClass("sm:row-start-2", "lg:col-span-2", "lg:col-start-1");
    expect(section("Task 상태 분포")).toHaveClass("sm:row-start-3", "lg:row-start-2", "lg:col-start-3");
    expect(section("최근 GitHub 활동")).toHaveClass("sm:row-start-4", "lg:row-start-3");
  });

  it("최근 활동 링크는 높이 24px 이상이다", async () => {
    await renderDashboard();
    expect(screen.getByRole("link", { name: /진행률 차트 색상 접근성 개선/ })).toHaveClass("min-h-6");
  });
});
