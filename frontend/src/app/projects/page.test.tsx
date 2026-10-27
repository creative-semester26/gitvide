import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProjectsPage from "@/app/projects/page";
import { projectApi } from "@/lib/services/project";
import type { Project } from "@/lib/domains/project";

/**
 * 프로젝트 목록을 불러오지 못했을 때 스켈레톤을 계속 돌리지 않고
 * 안내와 다시 시도 버튼을 보여주는지 확인한다(7회차 인터랙션 QA에서 발견).
 */

const project: Project = {
  id: "p1",
  ownerId: "u1",
  name: "다시 불러온 프로젝트",
  description: "설명",
  visibility: "PRIVATE",
  repositoryFullName: null,
  createdAt: "2026-10-27T00:00:00.000Z",
  updatedAt: "2026-10-27T00:00:00.000Z",
  myRole: "OWNER",
  memberCount: 1,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ProjectsPage", () => {
  it("목록 조회가 실패하면 안내와 다시 시도 버튼을 보여주고, 다시 시도하면 목록을 그린다", async () => {
    const list = vi
      .spyOn(projectApi, "list")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce([project]);

    render(<ProjectsPage />);

    expect(await screen.findByText("프로젝트 목록을 불러오지 못했어요")).toBeInTheDocument();
    expect(screen.getByText("잠시 후 다시 시도해 주세요")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /다시 시도/ }));

    expect(await screen.findByText("다시 불러온 프로젝트")).toBeInTheDocument();
    expect(screen.queryByText("프로젝트 목록을 불러오지 못했어요")).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });
});
