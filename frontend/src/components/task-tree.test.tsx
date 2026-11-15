import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setupServer } from "msw/node";
import { handlers } from "@/mocks/handlers";
import { resetDb } from "@/mocks/db";
import { mockTaskTree } from "@/lib/domains/task";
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

describe("Task 이동 (상위 Task 변경)", () => {
  afterEach(() => resetDb());

  it("완료된 Task 밑으로 옮기면 서버가 다시 연 상위 Task 상태까지 트리에 반영한다", async () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} />
    );
    // '회원 인증 및 프로젝트 관리'(t1)는 완료 상태다.
    const doneRoot = screen.getByRole("button", { name: /회원 인증 및 프로젝트 관리/ });
    expect(within(doneRoot).getByText("완료")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Issue\/PR 매핑 UI/ }));
    await userEvent.click(screen.getByRole("combobox", { name: "상위 Task 변경" }));
    await userEvent.click(
      await screen.findByRole("option", { name: /회원 인증 및 프로젝트 관리/ })
    );

    // 미시작 Task가 들어왔으므로 서버(목 API도 같은 규칙)가 t1을 진행 중으로 다시 연다.
    // 이동 응답에는 이 변화가 없어 트리를 다시 받아야 보인다.
    await waitFor(() =>
      expect(
        within(
          screen.getByRole("button", { name: /회원 인증 및 프로젝트 관리/ })
        ).getByText("진행 중")
      ).toBeInTheDocument()
    );
  });

  it("자기 하위 Task는 선택지에 없다", async () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} />
    );
    await userEvent.click(screen.getByRole("button", { name: /^GitHub 연동 및 AI 기능 분해/ }));
    await userEvent.click(screen.getByRole("combobox", { name: "상위 Task 변경" }));
    expect(await screen.findByRole("option", { name: /최상위/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /LLM API 연동 모듈 구현/ })).toBeNull();
  });
});

describe("점검 사항 (11회차 D, frontend/docs/qa/2026-11-member-d-ui-audit.md)", () => {
  it("AI 기능 분해 버튼은 하드코딩 색 대신 그라데이션 토큰을 쓴다", () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} />
    );
    const button = screen.getByRole("button", { name: "AI 기능 분해" });
    expect(button).toHaveClass("to-ai-gradient-end");
    expect(button.className).not.toMatch(/emerald/);
  });

  it("펼치기/접기 버튼과 Task 행 버튼은 24px 이상이다", () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} />
    );
    const toggle = screen.getAllByRole("button", { name: "펼치기/접기" })[0];
    expect(toggle).toHaveClass("size-6");
    expect(screen.getByRole("button", { name: /회원 인증 및 프로젝트 관리/ })).toHaveClass(
      "min-h-6"
    );
  });
});
