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
    render(<TaskTree projectId="p1" myRole="OWNER" initialTasks={[]} links={[]} repoLinked />);
    expect(screen.getByText("아직 Task가 없어요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "AI로 Task 만들기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "직접 추가" })).toBeInTheDocument();
    // 빈 상태에서는 목록 아래의 'Task 추가' 버튼을 중복으로 보여주지 않는다.
    expect(screen.queryByRole("button", { name: "Task 추가" })).not.toBeInTheDocument();
  });

  it("'직접 추가'를 누르면 Task 추가 다이얼로그가 열린다", async () => {
    render(<TaskTree projectId="p1" myRole="OWNER" initialTasks={[]} links={[]} repoLinked />);
    await userEvent.click(screen.getByRole("button", { name: "직접 추가" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("'AI로 Task 만들기'를 누르면 AI 기능 분해 다이얼로그가 열린다", async () => {
    render(<TaskTree projectId="p1" myRole="OWNER" initialTasks={[]} links={[]} repoLinked />);
    await userEvent.click(screen.getByRole("button", { name: "AI로 Task 만들기" }));
    expect(await screen.findByRole("dialog", { name: "AI 기능 분해" })).toBeInTheDocument();
  });
});

describe("Task 이동 (상위 Task 변경)", () => {
  afterEach(() => resetDb());

  it("완료된 Task 밑으로 옮기면 서버가 다시 연 상위 Task 상태까지 트리에 반영한다", async () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} repoLinked />
    );
    // '회원 인증 및 프로젝트 관리'(t1)는 완료 상태다.
    const doneRoot = screen.getByRole("button", { name: /^회원 인증 및 프로젝트 관리/ });
    expect(within(doneRoot).getByText("완료")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /^Issue\/PR 매핑 UI/ }));
    await userEvent.click(screen.getByRole("combobox", { name: "상위 Task 변경" }));
    await userEvent.click(
      await screen.findByRole("option", { name: /^회원 인증 및 프로젝트 관리/ })
    );

    // 미시작 Task가 들어왔으므로 서버(목 API도 같은 규칙)가 t1을 진행 중으로 다시 연다.
    // 이동 응답에는 이 변화가 없어 트리를 다시 받아야 보인다.
    await waitFor(() =>
      expect(
        within(
          screen.getByRole("button", { name: /^회원 인증 및 프로젝트 관리/ })
        ).getByText("진행 중")
      ).toBeInTheDocument()
    );
  });

  it("자기 하위 Task는 선택지에 없다", async () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} repoLinked />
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
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} repoLinked />
    );
    const button = screen.getByRole("button", { name: "AI 기능 분해" });
    expect(button).toHaveClass("to-ai-gradient-end");
    expect(button.className).not.toMatch(/emerald/);
  });

  it("펼치기/접기 버튼과 Task 행 버튼은 24px 이상이다", () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} repoLinked />
    );
    const toggle = screen.getAllByRole("button", { name: "펼치기/접기" })[0];
    expect(toggle).toHaveClass("size-6");
    expect(screen.getByRole("button", { name: /^회원 인증 및 프로젝트 관리/ })).toHaveClass(
      "min-h-6"
    );
  });
});

describe("11회차 C: 행 버튼 키보드 접근 · Issue 만들기 · 바로 열기", () => {
  afterEach(() => resetDb());

  it("행의 추가·수정·삭제 버튼은 숨겨져 있어도 Tab으로 닿고, 어떤 Task의 버튼인지 이름에 있다", async () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} repoLinked />
    );
    const edit = screen.getByRole("button", { name: '"회원 인증 및 프로젝트 관리" 수정' });
    expect(edit).toHaveClass("size-6");
    // display:none이 아니라 투명도로 숨기고, 행 안에 초점이 오면 보인다.
    expect(edit.parentElement).toHaveClass("opacity-0", "group-focus-within:opacity-100");

    edit.focus();
    expect(edit).toHaveFocus();
  });

  it("상세 패널의 'Issue 만들기'는 초안이 채워진 대화 상자를 연다", async () => {
    render(
      <TaskTree projectId="1" myRole="OWNER" initialTasks={mockTaskTree} links={[]} repoLinked />
    );
    await userEvent.click(screen.getByRole("button", { name: /^Issue\/PR 매핑 UI/ }));
    await userEvent.click(screen.getByRole("button", { name: "이 Task로 GitHub Issue 만들기" }));

    const dialog = await screen.findByRole("dialog", { name: "GitHub Issue 만들기" });
    await waitFor(() =>
      expect(within(dialog).getByLabelText(/제목/)).toHaveValue("Issue/PR 매핑 UI")
    );
  });

  it("저장소가 없으면 Issue 버튼 대신 GitHub 연동으로 안내한다", async () => {
    render(
      <TaskTree
        projectId="1"
        myRole="OWNER"
        initialTasks={mockTaskTree}
        links={[]}
        repoLinked={false}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: /^Issue\/PR 매핑 UI/ }));
    expect(screen.queryByRole("button", { name: "이 Task로 GitHub Issue 만들기" })).toBeNull();
    expect(screen.getByRole("link", { name: "GitHub 연동으로 이동" })).toHaveAttribute(
      "href",
      "/projects/1/github"
    );
  });

  it("initialSelectedId로 들어오면 그 Task의 상세가 열려 있다(Dashboard 정체 Task 링크)", () => {
    const target = mockTaskTree[0];
    render(
      <TaskTree
        projectId="1"
        myRole="OWNER"
        initialTasks={mockTaskTree}
        links={[]}
        repoLinked
        initialSelectedId={target.id}
      />
    );
    const panel = screen.getByText("Task 이름").parentElement!;
    expect(within(panel).getByText(target.title)).toBeInTheDocument();
  });
});
