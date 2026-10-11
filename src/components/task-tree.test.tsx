import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setupServer } from "msw/node";
import { handlers } from "@/mocks/handlers";
import { TaskTree } from "@/components/task-tree";

/**
 * Task가 하나도 없는 프로젝트에서 빈 박스 대신 안내와 다음 행동 버튼이 보이는지 검증한다.
 * 버튼은 다이얼로그를 여는 것까지만 확인한다(저장 흐름은 목 API 계약 테스트가 담당).
 */

// Task 추가 다이얼로그가 열리면서 담당자 후보(멤버 목록)를 불러온다.
const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("Task Tree 빈 상태", () => {
  it("Task가 없으면 안내 문구와 두 가지 시작 버튼을 보여준다", () => {
    render(<TaskTree projectId="p1" myRole="OWNER" initialTasks={[]} links={[]} />);
    expect(screen.getByText("아직 Task가 없어요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "AI로 Task 만들기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "직접 추가" })).toBeInTheDocument();
    // 빈 상태에서는 목록 아래의 'Task 추가' 버튼을 중복으로 보여주지 않는다.
    expect(screen.queryByRole("button", { name: "Task 추가" })).not.toBeInTheDocument();
  });

  it("'직접 추가'를 누르면 Task 추가 다이얼로그가 열린다", async () => {
    render(<TaskTree projectId="p1" myRole="OWNER" initialTasks={[]} links={[]} />);
    await userEvent.click(screen.getByRole("button", { name: "직접 추가" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("'AI로 Task 만들기'를 누르면 AI 기능 분해 다이얼로그가 열린다", async () => {
    render(<TaskTree projectId="p1" myRole="OWNER" initialTasks={[]} links={[]} />);
    await userEvent.click(screen.getByRole("button", { name: "AI로 Task 만들기" }));
    expect(await screen.findByRole("dialog", { name: "AI 기능 분해" })).toBeInTheDocument();
  });
});
