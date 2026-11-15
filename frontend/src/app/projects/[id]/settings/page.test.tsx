import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import ProjectSettingsPage from "@/app/projects/[id]/settings/page";
import { projectApi } from "@/lib/services/project";
import type { Project } from "@/lib/domains/project";

/**
 * 설정 화면의 마감일·Discord 일일 요약(11회차 D)과 조회 실패 안내를 확인한다.
 * 서버 계약은 docs/api/api-projects.md "수정", "Discord 일일 요약".
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const WEBHOOK = "https://discord.com/api/webhooks/123/secret-token";

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "1",
    ownerId: "u1",
    name: "GitVide",
    description: "설명",
    visibility: "PRIVATE",
    repositoryFullName: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    myRole: "OWNER",
    memberCount: 4,
    dueDate: "2026-12-21",
    discordWebhookConfigured: false,
    lastSyncedAt: null,
    ...overrides,
  };
}

function renderPage() {
  // React의 use()는 status가 fulfilled인 Promise를 기다리지 않고 바로 읽는다. jsdom에서 Suspense
  // 재시도를 기다리지 않도록 이미 끝난 Promise로 넘긴다.
  const params = Object.assign(Promise.resolve({ id: "1" }), {
    status: "fulfilled",
    value: { id: "1" },
  });
  return render(
    <Suspense fallback={null}>
      <ProjectSettingsPage params={params} searchParams={Promise.resolve({})} />
    </Suspense>
  );
}

beforeEach(() => {
  // Date만 고정한다(타이머는 실제 그대로 둬서 userEvent가 멈추지 않게).
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 14, 10, 0));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("설정 화면 조회 실패", () => {
  it("조회가 실패하면 끝없이 로딩하지 않고 안내와 다시 시도를 보여 준다", async () => {
    const get = vi
      .spyOn(projectApi, "get")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(makeProject());

    renderPage();

    expect(await screen.findByText("프로젝트 정보를 불러오지 못했어요")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /다시 시도/ }));

    expect(await screen.findByLabelText("프로젝트 이름")).toHaveValue("GitVide");
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe("마감일", () => {
  it("남은 날을 D-n으로 보여 준다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject());
    renderPage();
    expect(await screen.findByText("D-37")).toBeInTheDocument();
  });

  it("지난 마감일은 n일 지남으로 보여 준다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject({ dueDate: "2026-11-11" }));
    renderPage();
    expect(await screen.findByText("3일 지남")).toBeInTheDocument();
  });

  it("마감일을 바꿔 저장하면 dueDate를 보낸다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject({ dueDate: null }));
    const update = vi
      .spyOn(projectApi, "update")
      .mockResolvedValue(makeProject({ dueDate: "2026-12-21" }));
    renderPage();

    fireEvent.change(await screen.findByLabelText("마감일"), {
      target: { value: "2026-12-21" },
    });
    await userEvent.click(screen.getByRole("button", { name: "마감일 저장" }));

    expect(update).toHaveBeenCalledWith("1", { dueDate: "2026-12-21" });
    expect(await screen.findByText("D-37")).toBeInTheDocument();
  });

  it("마감일 지우기는 dueDate: null을 보낸다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject());
    const update = vi.spyOn(projectApi, "update").mockResolvedValue(makeProject({ dueDate: null }));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "마감일 지우기" }));

    expect(update).toHaveBeenCalledWith("1", { dueDate: null });
    await waitFor(() => expect(screen.queryByText("D-37")).not.toBeInTheDocument());
  });
});

describe("Discord 일일 요약", () => {
  it("형식이 아닌 주소는 저장하지 않고 입력칸에 오류를 연결해 알린다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject());
    const update = vi.spyOn(projectApi, "update");
    renderPage();

    const input = await screen.findByLabelText("웹훅 주소");
    await userEvent.type(input, "https://evil.com/api/webhooks/1/x");
    await userEvent.click(screen.getByRole("button", { name: "웹훅 저장" }));

    const message = screen.getByText("Discord 웹훅 주소 형식이 아니에요");
    expect(update).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.getAttribute("aria-describedby")).toContain(message.id);
  });

  it("올바른 주소를 저장하면 입력칸을 비우고 연결됨으로 바꾼다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject());
    const update = vi
      .spyOn(projectApi, "update")
      .mockResolvedValue(makeProject({ discordWebhookConfigured: true }));
    renderPage();

    expect(await screen.findByText("설정 안 됨")).toBeInTheDocument();
    const input = screen.getByLabelText("웹훅 주소");
    await userEvent.type(input, WEBHOOK);
    await userEvent.click(screen.getByRole("button", { name: "웹훅 저장" }));

    expect(update).toHaveBeenCalledWith("1", { discordWebhookUrl: WEBHOOK });
    expect(await screen.findByText("연결됨")).toBeInTheDocument();
    expect(input).toHaveValue("");
  });

  it("설정 전에는 테스트 전송을 누를 수 없다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject());
    renderPage();
    expect(await screen.findByRole("button", { name: "테스트 전송" })).toBeDisabled();
  });

  it("설정 후 테스트 전송은 한 번만 요청하고, 요청 중에는 버튼을 막는다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject({ discordWebhookConfigured: true }));
    let finish: (value: { sentAt: string; content: string }) => void = () => {};
    const send = vi.spyOn(projectApi, "sendDiscordSummary").mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    renderPage();

    const button = await screen.findByRole("button", { name: "테스트 전송" });
    await userEvent.click(button);
    expect(screen.getByRole("button", { name: /보내는 중/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /보내는 중/ }));
    expect(send).toHaveBeenCalledTimes(1);

    finish({ sentAt: "2026-11-14T01:00:00.000Z", content: "요약" });
    expect(await screen.findByRole("button", { name: "테스트 전송" })).toBeEnabled();
  });

  it("테스트 전송 성공 알림에 보낸 시각을 함께 보여 준다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject({ discordWebhookConfigured: true }));
    vi.spyOn(projectApi, "sendDiscordSummary").mockResolvedValue({
      sentAt: new Date(2026, 10, 14, 14, 5).toISOString(),
      content: "요약",
    });
    const success = vi.spyOn(toast, "success");
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "테스트 전송" }));

    await waitFor(() =>
      expect(success).toHaveBeenCalledWith("Discord로 요약을 보냈어요 (14:05)")
    );
  });

  it("연결 해제는 discordWebhookUrl: null을 보낸다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(makeProject({ discordWebhookConfigured: true }));
    const update = vi
      .spyOn(projectApi, "update")
      .mockResolvedValue(makeProject({ discordWebhookConfigured: false }));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "연결 해제" }));

    expect(update).toHaveBeenCalledWith("1", { discordWebhookUrl: null });
    expect(await screen.findByText("설정 안 됨")).toBeInTheDocument();
  });
});

describe("멤버 권한", () => {
  it("MEMBER는 마감일·웹훅·테스트 전송을 바꿀 수 없다", async () => {
    vi.spyOn(projectApi, "get").mockResolvedValue(
      makeProject({ myRole: "MEMBER", discordWebhookConfigured: true })
    );
    renderPage();

    expect(await screen.findByLabelText("마감일")).toBeDisabled();
    expect(screen.getByLabelText("웹훅 주소")).toBeDisabled();
    expect(screen.getByRole("button", { name: "마감일 지우기" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "테스트 전송" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "연결 해제" })).toBeDisabled();
    expect(screen.getByText(/소유자와 관리자만/)).toBeInTheDocument();
    // 바꿀 수 없는 사람에게 "새 주소를 저장하면 바뀌어요"는 맞지 않는 안내다.
    expect(screen.queryByText(/새 주소를 저장하면 바뀌어요/)).not.toBeInTheDocument();
  });
});
