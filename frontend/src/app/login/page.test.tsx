import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { handlers } from "@/mocks/handlers";
import LoginPage from "@/app/login/page";

/**
 * 로그인 화면의 상태 전환(대기 → 로딩 → 성공/실패)을 검증한다.
 * 실제 GitHub OAuth 연동 전이므로 authApi.login()이 부르는 MSW 목 응답만 확인 대상이다.
 */

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

vi.mock("next/image", () => ({
  // next/image는 jsdom에서 최적화 로직이 필요 없으므로 평범한 img로 대체한다.
  default: (props: Record<string, unknown>) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt={props.alt as string} {...props} />;
  },
}));

const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  push.mockClear();
});
afterAll(() => server.close());

describe("로그인 화면", () => {
  it("기본 상태에서 로그인 버튼을 보여준다", () => {
    render(<LoginPage />);
    expect(
      screen.getByRole("button", { name: /GitHub로 로그인/ })
    ).toBeInTheDocument();
  });

  it("클릭하면 로딩 상태를 거쳐 /projects로 이동한다", async () => {
    const user = userEvent.setup();
    render(<LoginPage />);

    const button = screen.getByRole("button", { name: /GitHub로 로그인/ });
    await user.click(button);

    // 응답이 오기 전까지는 로딩 문구와 비활성화 상태를 보여준다.
    expect(await screen.findByText("로그인 중...")).toBeInTheDocument();
    expect(button).toBeDisabled();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/projects"));
  });

  it("로그인이 실패하면 에러 문구를 보여주고 이동하지 않는다", async () => {
    server.use(
      http.post("*/api/auth/login", () => {
        return HttpResponse.json(
          { success: false, message: "일시적인 오류가 발생했어요" },
          { status: 500 }
        );
      })
    );

    const user = userEvent.setup();
    render(<LoginPage />);
    await user.click(screen.getByRole("button", { name: /GitHub로 로그인/ }));

    expect(
      await screen.findByText("일시적인 오류가 발생했어요")
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    // 실패 후에는 버튼이 다시 눌릴 수 있어야 한다(재시도 가능).
    expect(
      screen.getByRole("button", { name: /GitHub로 로그인/ })
    ).not.toBeDisabled();
  });
});
