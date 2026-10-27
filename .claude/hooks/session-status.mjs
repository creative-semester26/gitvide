#!/usr/bin/env node
// Claude Code SessionStart 훅: 세션을 시작할 때 브랜치 상태를 에이전트와 사용자에게 알려 준다.
// 막지 않고 알리기만 한다. CONTRIBUTING.md의 "작업 시작 전 동기화"와 "끝난 작업은 develop에 병합"을
// 에이전트가 먼저 챙기게 하는 것이 목적이다.
// - 원격 상태를 받아 오고(최대 5초, 실패하면 로컬 정보로만 알림)
// - 내 브랜치가 develop보다 뒤처졌는지, develop에 병합하지 않은 커밋이 있는지
// - 다른 팀원 브랜치에 develop에 아직 병합되지 않은 작업이 있는지
// 어떤 오류가 나도 세션 시작을 방해하지 않도록 조용히 끝낸다.

import { spawnSync } from "node:child_process";

const WORK_BRANCH = /^member-[a-d](-|$)/;

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (data += chunk));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(""));
  });
}

function git(cwd, args, timeout = 3000) {
  const r = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    timeout,
    // 인증 창이 떠서 세션 시작이 멈추지 않게 한다.
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return r.status === 0 ? r.stdout.trim() : null;
}

function count(cwd, range) {
  const n = git(cwd, ["rev-list", "--count", range]);
  return n === null ? null : Number(n);
}

async function main() {
  let input = {};
  try {
    input = JSON.parse((await readStdin()) || "{}");
  } catch {
    // 입력이 없어도 현재 폴더 기준으로 동작한다.
  }
  const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const root = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (!root) return;

  const fetched = git(root, ["fetch", "--quiet", "--prune", "origin"], 5000) !== null;
  const branch = git(root, ["branch", "--show-current"]);
  const hasDevelop = git(root, ["rev-parse", "--verify", "--quiet", "origin/develop"]) !== null;

  const lines = [`[브랜치 상태] 현재 브랜치: ${branch || "(브랜치 아님: detached HEAD)"}`];
  if (!fetched) lines.push("- 원격 저장소를 확인하지 못했다(오프라인 등). 아래는 마지막으로 받아 온 정보 기준이다.");

  if (!branch || !WORK_BRANCH.test(branch)) {
    lines.push(
      "- 작업 브랜치(member-a~d)가 아니다. 파일을 고치기 전에 어느 팀원 브랜치에서 작업할지 사용자에게 확인한다."
    );
  }

  if (hasDevelop && branch && WORK_BRANCH.test(branch)) {
    const behind = count(root, `HEAD..origin/develop`);
    const unmerged = count(root, `origin/develop..HEAD`);
    const upstream = git(root, ["rev-parse", "--abbrev-ref", "@{upstream}"]);
    const unpushed = upstream ? count(root, `@{upstream}..HEAD`) : null;

    if (behind > 0) {
      lines.push(
        `- origin/develop보다 ${behind}개 커밋 뒤처져 있다. 작업을 시작하기 전에 develop을 받아 이 브랜치에 merge하자고 사용자에게 먼저 제안한다.`
      );
    }
    if (unmerged > 0) {
      lines.push(
        `- develop에 아직 병합하지 않은 커밋이 ${unmerged}개 있다. 끝난 작업이면 develop 병합을 제안하고, 진행 중이면 이어서 작업한다.`
      );
    }
    if (unpushed > 0) lines.push(`- 원격(${upstream})에 올리지 않은 커밋이 ${unpushed}개 있다.`);
    if (!upstream) lines.push("- 이 브랜치는 아직 원격에 올라가 있지 않다.");
    if (!behind && !unmerged) lines.push("- develop과 같은 상태다.");
  }

  // 다른 팀원 브랜치에 develop에 아직 병합되지 않은 작업이 있는지
  if (hasDevelop) {
    const others = (git(root, ["for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/"]) || "")
      .split("\n")
      .map((r) => r.replace(/^origin\//, ""))
      .filter((b) => WORK_BRANCH.test(b) && b !== branch);
    const pending = others
      .map((b) => ({ b, n: count(root, `origin/develop..origin/${b}`) }))
      .filter((x) => x.n > 0);
    if (pending.length) {
      lines.push(
        `- develop에 아직 병합되지 않은 팀원 작업: ${pending.map((x) => `${x.b} ${x.n}개`).join(", ")}. ` +
          "사용자가 물으면 `git log origin/develop..origin/<브랜치>`로 내용을 확인한다."
      );
    }
  }

  const text = lines.join("\n");
  process.stdout.write(
    JSON.stringify({
      systemMessage: text,
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text },
    })
  );
}

main()
  .catch(() => {})
  .finally(() => process.exit(0));
