import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { handlers } from "@/mocks/handlers";
import LoginPage from "@/app/login/page";
import { authApi } from "@/lib/services/auth";

/**
 * 로그인 화면의 상태 전환(대기 → 로딩 → 성공/실패)을 검증한다.
 * 목 API 모드는 authApi.login()이 부르는 MSW 목 응답을, 실제 API 모드는 GitHub 로그인 이동과
 * 백엔드가 돌려보낸 ?error= 표시를 확인한다.
 */

const push = vi.fn();
const mode = vi.hoisted(() => ({ mock: true }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    get usesMockApi() {
      return mode.mock;
    },
  };
});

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
  mode.mock = true;
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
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

describe("로그인 화면 (실제 API 모드)", () => {
  it("클릭하면 백엔드 GitHub 로그인으로 이동하고 목업 로그인 API는 부르지 않는다", async () => {
    // 8주차 실서버 확인에서 발견: 실제 모드에서도 POST /auth/login(목업 전용)을 불러 404였다.
    mode.mock = false;
    const redirect = vi.spyOn(authApi, "redirectToGithubLogin").mockImplementation(() => {});
    const login = vi.spyOn(authApi, "login");

    const user = userEvent.setup();
    render(<LoginPage />);
    await user.click(screen.getByRole("button", { name: /GitHub로 로그인/ }));

    expect(redirect).toHaveBeenCalledTimes(1);
    expect(login).not.toHaveBeenCalled();
    expect(screen.getByText("로그인 중...")).toBeInTheDocument();
  });

  it("백엔드가 돌려보낸 ?error= 코드를 화면 문구로 보여준다", () => {
    window.history.replaceState({}, "", "/login?error=OAUTH_EXCHANGE_FAILED");
    render(<LoginPage />);
    expect(screen.getByText("GitHub 로그인이 취소되었거나 실패했어요")).toBeInTheDocument();
  });

  it("모르는 코드는 일반 실패 문구로 보여준다", () => {
    window.history.replaceState({}, "", "/login?error=SOMETHING_NEW");
    render(<LoginPage />);
    expect(
      screen.getByText("GitHub 로그인에 실패했어요. 다시 시도해주세요")
    ).toBeInTheDocument();
  });
});
