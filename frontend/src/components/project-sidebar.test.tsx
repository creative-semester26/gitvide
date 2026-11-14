import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProjectShell } from "@/components/project-sidebar";
import { projectApi } from "@/lib/services/project";

/**
 * 모바일 메뉴(사이드바 오버레이)의 키보드·화면 낭독기 동작을 확인한다(10회차 D 접근성).
 * 열면 대화 상자로 알리고, Esc·메뉴 선택으로 닫히며, 닫으면 열기 버튼으로 초점이 돌아와야 한다.
 */

const nav = vi.hoisted(() => ({ pathname: "/projects/1/dashboard" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

beforeEach(() => {
  // jsdom에는 matchMedia가 없다. 모바일 폭(데스크톱 미디어 쿼리 불일치)으로 둔다.
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );
  vi.spyOn(projectApi, "get").mockResolvedValue({
    id: "1",
    ownerId: "u1",
    name: "GitVide",
    description: "",
    visibility: "PRIVATE",
    repositoryFullName: null,
    createdAt: "2026-10-27T00:00:00.000Z",
    updatedAt: "2026-10-27T00:00:00.000Z",
    myRole: "OWNER",
    memberCount: 1,
  } as Awaited<ReturnType<typeof projectApi.get>>);
});

afterEach(() => {
  nav.pathname = "/projects/1/dashboard";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openMenu() {
  render(
    <ProjectShell projectId="1">
      <p>본문</p>
    </ProjectShell>
  );
  const trigger = screen.getByRole("button", { name: "메뉴 열기" });
  await userEvent.click(trigger);
  const dialog = await screen.findByRole("dialog", { name: "프로젝트 메뉴" });
  return { trigger, dialog };
}

describe("ProjectShell 모바일 메뉴", () => {
  it("열면 이름 있는 대화 상자로 알리고 메뉴 링크를 보여준다", async () => {
    const { dialog } = await openMenu();

    expect(dialog).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Task Tree/ }).length).toBeGreaterThan(0);
  });

  it("Esc를 누르면 닫히고 열기 버튼으로 초점이 돌아온다", async () => {
    const { trigger } = await openMenu();

    await userEvent.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "프로젝트 메뉴" })).not.toBeInTheDocument();
    });
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("닫기 버튼으로 닫을 수 있다", async () => {
    await openMenu();

    await userEvent.click(screen.getByRole("button", { name: "메뉴 닫기" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "프로젝트 메뉴" })).not.toBeInTheDocument();
    });
  });

  it("메뉴 항목을 고르면 닫힌다", async () => {
    const { dialog } = await openMenu();

    const link = Array.from(dialog.querySelectorAll("a")).find((a) =>
      a.textContent?.includes("Task Tree")
    );
    expect(link).toBeDefined();
    await userEvent.click(link!);

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "프로젝트 메뉴" })).not.toBeInTheDocument();
    });
  });

  it("열려 있는 동안 Tab 이동이 메뉴 밖으로 나가지 않는다", async () => {
    const { dialog } = await openMenu();

    // 메뉴 안의 이동 가능한 요소(닫기·로고·메뉴 5개)보다 넉넉히 Tab을 눌러도 초점은 메뉴 안에 있어야 한다.
    // 끝에서 처음으로 되돌리는 처리는 base-ui가 초점 경계에서 비동기로 하므로 기다렸다가 확인한다.
    for (let i = 0; i < 12; i++) {
      await userEvent.tab();
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    }
  });
});

describe("메뉴 밖 하위 화면", () => {
  it("레포 분해 확인 화면에서는 GNB에 화면 이름을, 사이드바에는 Task Tree를 현재 위치로 보여 준다", async () => {
    nav.pathname = "/projects/1/tasks/from-repository";
    render(
      <ProjectShell projectId="1">
        <p>본문</p>
      </ProjectShell>
    );

    expect(await screen.findByText("레포로 Task Tree 만들기")).toBeInTheDocument();
    const taskTree = screen
      .getAllByRole("link", { name: "Task Tree" })
      .find((link) => link.getAttribute("href") === "/projects/1/tasks");
    expect(taskTree).toHaveAttribute("aria-current", "page");
  });
});
