#!/usr/bin/env node
// Claude Code PreToolUse 훅: CONTRIBUTING.md의 브랜치 규칙을 강제한다.
// - 파일 편집(Edit/Write/NotebookEdit): 현재 브랜치가 member-a~d로 시작하지 않으면 차단
// - Bash: 규칙에 맞지 않는 브랜치 이름 생성, 강제 푸시, --no-verify 차단
// 차단할 때는 exit 2 + stderr로 이유를 알려 에이전트가 사용자에게 전달하게 한다.
// Windows 팀원도 같은 동작을 하도록 bash가 아니라 Node로 작성했다.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

// member-d와 member-d-작업명은 함께 쓸 수 있다. "/"를 쓰면 git이 member-d와 member-d/x를
// 동시에 만들 수 없어서 구분자를 "-"로 정했다. member-dx처럼 붙여 쓴 이름은 허용하지 않는다.
const WORK_BRANCH = /^member-[a-d](-|$)/;
const VALID_NEW_BRANCH = /^(main|develop|member-[a-d](-[a-z0-9]+)*)$/;
const RULE = "브랜치 규칙은 루트 CONTRIBUTING.md 1번 참고.";

function block(message) {
  process.stderr.write(`[guard] ${message}\n${RULE}\n`);
  process.exit(2);
}

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (data += chunk));
    process.stdin.on("end", () => resolve(data));
  });
}

// 새 파일은 아직 폴더가 없을 수 있으니, 존재하는 가장 가까운 상위 폴더에서 git을 실행한다.
function existingDir(p) {
  let dir = p;
  while (dir && !existsSync(dir)) {
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return dir;
}

function git(dir, args) {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function checkEdit(input, cwd) {
  const file = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (!file) return;
  const dir = existingDir(path.dirname(path.resolve(cwd, file)));
  if (!dir) return;
  // 저장소 밖 파일(임시 폴더 등)은 규칙 대상이 아니다.
  if (git(dir, ["rev-parse", "--is-inside-work-tree"]) !== "true") return;

  const branch = git(dir, ["branch", "--show-current"]);
  if (!branch) {
    block("브랜치가 아닌 상태(detached HEAD)에서는 파일을 고칠 수 없다. 작업 브랜치로 전환한 뒤 다시 시도한다.");
  }
  if (!WORK_BRANCH.test(branch)) {
    block(
      `현재 브랜치 '${branch}'에서는 파일을 고칠 수 없다. ` +
        "member-a~member-d(또는 member-d-작업명) 브랜치에서 작업한다. " +
        "어느 팀원 브랜치로 전환할지 사용자에게 확인한다."
    );
  }
}

// 명령을 ; && || | 기준으로 나눠 git 명령 단위로 본다.
function gitSegments(command) {
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((s) => s.trim())
    .filter((s) => /^git(\s|$)/.test(s) || /\sgit\s/.test(` ${s}`))
    .map((s) => s.slice(s.indexOf("git")).split(/\s+/));
}

function checkNewBranch(name) {
  if (!name || name.startsWith("-")) return;
  if (!VALID_NEW_BRANCH.test(name)) {
    block(
      `브랜치 이름 '${name}'은 규칙에 맞지 않는다. ` +
        "member-a~member-d 또는 member-d-작업명(영문 소문자·숫자·-) 형식으로 만든다."
    );
  }
}

// 옵션 뒤에 오는 첫 번째 위치 인자를 찾는다.
function firstArgAfter(tokens, index) {
  for (let i = index; i < tokens.length; i++) {
    if (!tokens[i].startsWith("-")) return tokens[i];
  }
  return null;
}

function checkBash(input) {
  const command = input.tool_input?.command;
  if (!command) return;

  for (const t of gitSegments(command)) {
    const sub = t[1];
    const opts = t.slice(2);

    if (opts.includes("--no-verify")) {
      block("--no-verify로 git 훅을 건너뛸 수 없다.");
    }

    if (sub === "push") {
      const forced =
        opts.some((o) => o === "-f" || o === "--force" || o.startsWith("--force-with-lease") || o === "--force-if-includes") ||
        opts.some((o) => /^\+/.test(o));
      if (forced) block("강제 푸시는 금지되어 있다. 충돌은 develop을 내 브랜치에 merge해서 해결한다.");
    }

    if (sub === "checkout" || sub === "switch") {
      const flags = sub === "checkout" ? ["-b", "-B"] : ["-c", "-C", "--create", "--force-create"];
      const i = opts.findIndex((o) => flags.includes(o));
      if (i !== -1) checkNewBranch(opts[i + 1]);
    }

    if (sub === "branch") {
      const readOnly = ["-d", "-D", "--delete", "-l", "--list", "-a", "-r", "--all", "--remotes",
        "--show-current", "-v", "-vv", "--merged", "--no-merged", "--contains", "-u", "--set-upstream-to", "--unset-upstream"];
      if (opts.some((o) => readOnly.includes(o))) continue;
      const mi = opts.findIndex((o) => ["-m", "-M", "--move", "-c", "-C", "--copy"].includes(o));
      if (mi !== -1) {
        // git branch -m [old] new → 마지막 위치 인자가 새 이름
        const names = opts.slice(mi + 1).filter((o) => !o.startsWith("-"));
        checkNewBranch(names[names.length - 1]);
      } else {
        checkNewBranch(firstArgAfter(opts, 0));
      }
    }

    if (sub === "worktree" && opts[0] === "add") {
      const i = opts.findIndex((o) => o === "-b" || o === "-B");
      if (i !== -1) checkNewBranch(opts[i + 1]);
    }
  }
}

const raw = await readStdin();
let input;
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0); // 입력을 못 읽으면 작업을 막지 않는다.
}

const cwd = input.cwd || process.cwd();
const tool = input.tool_name;

if (tool === "Bash") checkBash(input);
else if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(tool)) checkEdit(input, cwd);

process.exit(0);
