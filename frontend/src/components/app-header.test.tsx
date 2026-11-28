import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProjectsMain } from "@/components/app-header";

/**
 * 프로젝트 목록·새 프로젝트 화면에는 본문 영역(main)이 없어 화면 낭독기의 "본문으로 이동"이 동작하지 않았다
 * (12회차 D 점검). 프로젝트 안쪽 화면은 ProjectShell이 main을 그리므로 겹치면 안 된다.
 */

let pathname = "/projects";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
}));

afterEach(() => {
  pathname = "/projects";
});

describe("ProjectsMain", () => {
  it.each(["/projects", "/projects/new"])("%s에서는 본문을 main으로 감싼다", (path) => {
    pathname = path;
    render(
      <ProjectsMain>
        <p>본문</p>
      </ProjectsMain>
    );

    expect(screen.getByRole("main")).toHaveTextContent("본문");
  });

  it("프로젝트 안쪽 화면에서는 main을 만들지 않는다(ProjectShell이 그린다)", () => {
    pathname = "/projects/1/dashboard";
    render(
      <ProjectsMain>
        <p>본문</p>
      </ProjectsMain>
    );

    expect(screen.queryByRole("main")).not.toBeInTheDocument();
    expect(screen.getByText("본문")).toBeInTheDocument();
  });
});
