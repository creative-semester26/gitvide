#!/usr/bin/env node
// Claude Code PreToolUse 훅: CONTRIBUTING.md의 브랜치 규칙을 강제한다.
// - 파일 편집(Edit/Write/NotebookEdit): 현재 브랜치가 member-a~d로 시작하지 않으면 차단
// - Bash: 규칙에 맞지 않는 브랜치 이름 생성, 강제 푸시, --no-verify 차단
// 차단할 때는 exit 2 + stderr로 이유를 알려 에이전트가 사용자에게 전달하게 한다.
// Windows 팀원도 같은 동작을 하도록 bash가 아니라 Node로 작성했다.
//
// 에이전트의 실수를 막는 장치이지 완전한 보안 경계는 아니다. 셸로 파일을 직접 쓰는 경우 등은
// 편집 검사를 거치지 않는다.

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

// ---------- 파일 편집 ----------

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

// ---------- Bash 명령 ----------

// 따옴표를 인식해 토큰으로 나누고, ; && || | 줄바꿈을 명령 구분자로 돌려준다.
// 커밋 메시지 안의 "-n" 같은 글자를 옵션으로 오인하지 않기 위해서다.
function tokenize(command) {
  const out = [];
  let cur = "";
  let has = false;
  let quote = null;
  const push = () => {
    if (has) out.push({ word: cur });
    cur = "";
    has = false;
  };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"' && i + 1 < command.length) cur += command[++i];
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      has = true;
    } else if (ch === "\\" && i + 1 < command.length) {
      cur += command[++i];
      has = true;
    } else if (/\s/.test(ch) && ch !== "\n") {
      push();
    } else if (ch === "\n" || ch === ";" || ch === "&" || ch === "|") {
      push();
      if ((ch === "&" || ch === "|") && command[i + 1] === ch) i++;
      out.push({ sep: true });
    } else {
      cur += ch;
      has = true;
    }
  }
  push();
  return out;
}

function segments(command) {
  const segs = [[]];
  for (const t of tokenize(command)) {
    if (t.sep) segs.push([]);
    else segs[segs.length - 1].push(t.word);
  }
  return segs.filter((s) => s.length);
}

// git의 전역 옵션 중 값을 따로 받는 것. 이 옵션들을 건너뛰어야 하위 명령을 바르게 읽는다.
const GLOBAL_OPTS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env", "--exec-path"]);

// 하위 명령별로 값을 붙여 받는 짧은 옵션. "-mfix"를 m,f,i,x로 쪼개지 않게 여기서 멈춘다.
const SHORT_VALUE_OPTS = {
  commit: "mFCct",
  push: "o",
  checkout: "bB",
  switch: "cC",
  worktree: "bB",
  branch: "",
};

// 세그먼트에서 git 명령을 찾아 { sub, opts }로 만든다. git이 아니면 null.
function parseGit(seg) {
  const gi = seg.findIndex((w) => w === "git" || /[\\/]git(\.exe)?$/.test(w));
  if (gi === -1) return null;
  let i = gi + 1;
  while (i < seg.length && seg[i].startsWith("-")) {
    const w = seg[i];
    i += GLOBAL_OPTS_WITH_VALUE.has(w) ? 2 : 1;
  }
  const sub = seg[i];
  if (!sub) return null;
  const rawOpts = seg.slice(i + 1);
  const valueOpts = SHORT_VALUE_OPTS[sub] ?? "";

  // 붙여 쓴 짧은 옵션(-nm, -uf)을 하나씩 나눈다. 값을 받는 옵션을 만나면 그 뒤는 값으로 본다.
  const opts = [];
  for (const w of rawOpts) {
    if (/^-[A-Za-z]{2,}/.test(w)) {
      for (let k = 1; k < w.length; k++) {
        opts.push(`-${w[k]}`);
        if (valueOpts.includes(w[k])) {
          const rest = w.slice(k + 1);
          if (rest) opts.push(rest);
          break;
        }
      }
    } else {
      opts.push(w);
    }
  }
  return { sub, opts };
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

const RISKY_GIT = /\bgit\b[\s\S]*\b(push|commit|merge|checkout|switch|branch|worktree)\b/;

// heredoc 본문(<<EOF ... EOF)은 명령이 아니라 데이터(커밋 메시지, 파일 내용)이므로 검사에서 뺀다.
// 그대로 두면 커밋 메시지에 "git push -f"라는 글자만 있어도 막힌다.
function stripHeredocs(command) {
  const lines = command.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const m = lines[i].match(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/);
    if (!m) continue;
    const end = lines.findIndex((l, j) => j > i && l.trim() === m[2]);
    if (end === -1) break; // 끝 표시가 없으면 나머지 전체가 본문
    i = end;
  }
  return out.join("\n");
}

function checkBash(input) {
  const rawCommand = input.tool_input?.command;
  if (!rawCommand) return;
  const command = stripHeredocs(rawCommand);

  // $(...)·백틱·eval·sh -c 안의 명령은 안전하게 해석할 수 없으므로, 위험한 git 명령이 들어 있으면 막는다.
  if (/\$\(|`|\beval\b|\b(ba|z)?sh\s+-c\b/.test(command) && RISKY_GIT.test(command)) {
    block("명령 치환·eval·sh -c 안의 git 명령은 검사할 수 없다. 단순한 git 명령으로 나눠서 실행한다.");
  }

  for (const seg of segments(command)) {
    const g = parseGit(seg);
    if (!g) continue;
    const { sub, opts } = g;

    if (opts.includes("--no-verify") || (sub === "commit" && opts.includes("-n"))) {
      block("--no-verify(-n)로 git 훅을 건너뛸 수 없다.");
    }

    if (sub === "push") {
      const forced = opts.some(
        (o) => o === "-f" || o.startsWith("--force") || (/^\+/.test(o) && o.length > 1)
      );
      if (forced) block("강제 푸시는 금지되어 있다. 충돌은 develop을 내 브랜치에 merge해서 해결한다.");
    }

    if (sub === "checkout" || sub === "switch") {
      const flags = sub === "checkout" ? ["-b", "-B"] : ["-c", "-C", "--create", "--force-create"];
      const i = opts.findIndex((o) => flags.includes(o));
      if (i !== -1) checkNewBranch(opts[i + 1]);
      const eq = opts.find((o) => /^--(force-)?create=/.test(o));
      if (eq) checkNewBranch(eq.split("=")[1]);
    }

    if (sub === "branch") {
      const readOnly = ["-d", "-D", "--delete", "-l", "--list", "-a", "-r", "--all", "--remotes",
        "--show-current", "-v", "-vv", "--merged", "--no-merged", "--contains", "-u", "--set-upstream-to",
        "--unset-upstream"];
      if (opts.some((o) => readOnly.includes(o) || o.startsWith("--set-upstream-to="))) continue;
      const mi = opts.findIndex((o) => ["-m", "-M", "--move", "-c", "-C", "--copy"].includes(o));
      const names = opts.slice(mi + 1).filter((o) => !o.startsWith("-"));
      // git branch -m [old] new → 마지막 위치 인자가 새 이름. git branch <name> [start] → 첫 위치 인자.
      checkNewBranch(mi !== -1 ? names[names.length - 1] : names[0]);
    }

    if (sub === "worktree" && opts[0] === "add") {
      const i = opts.findIndex((o) => o === "-b" || o === "-B");
      if (i !== -1) checkNewBranch(opts[i + 1]);
    }
  }
}

// ---------- 실행 ----------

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
