import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { handlers } from "@/mocks/handlers";
import { resetDb } from "@/mocks/db";
import { githubApi } from "@/lib/services/github";
import { projectApi } from "@/lib/services/project";

/**
 * 서비스 계층이 팀원 B의 응답을 화면이 쓰는 형태로 바꾸는지 확인한다.
 * (응답 형태 자체는 src/mocks/handlers.test.ts의 계약 테스트가 확인한다.)
 */

const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetDb();
});
afterAll(() => server.close());

describe("githubApi", () => {
  it("Issue와 PR 응답에 itemType을 붙인다", async () => {
    const [issues, pulls] = await Promise.all([
      githubApi.listIssues("1"),
      githubApi.listPulls("1"),
    ]);
    expect(issues.every((item) => item.itemType === "issue")).toBe(true);
    expect(pulls.every((item) => item.itemType === "pr")).toBe(true);
  });

  it("state를 넘기면 서버 필터를 쓴다", async () => {
    const merged = await githubApi.listPulls("1", "MERGED");
    expect(merged.map((item) => item.number)).toEqual([21, 12]);
  });

  it("최근 활동은 Issue와 PR을 합쳐 번호 내림차순으로 5건까지 준다", async () => {
    const activity = await githubApi.listRecentActivity("1");
    expect(activity.map((item) => `${item.itemType}-${item.number}`)).toEqual([
      "issue-35",
      "issue-33",
      "pr-30",
      "pr-27",
      "issue-24",
    ]);
  });

  it("연결하면 프로젝트의 repositoryFullName이 바뀌고, 해제하면 null이 된다", async () => {
    const connected = await githubApi.connectRepository("2", "creative-semester26/backend");
    expect(connected.repositoryFullName).toBe("creative-semester26/backend");
    expect((await projectApi.get("2")).repositoryFullName).toBe("creative-semester26/backend");

    await githubApi.disconnectRepository("2");
    expect((await projectApi.get("2")).repositoryFullName).toBeNull();
  });
});
