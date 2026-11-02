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

// 받은 입력을 실행하지 않고 데이터로만 쓰는 명령. 이 명령이 받는 heredoc 본문만 검사에서 뺀다.
const DATA_CONSUMERS = new Set(["git", "cat", "tee"]);
// 문자열이나 입력을 명령으로 실행하는 것들. 이것들이 명령으로 쓰이면 내용을 해석할 수 없다.
const EXECUTORS = new Set(["sh", "bash", "zsh", "dash", "ksh", "eval", "source", ".", "xargs"]);

// 한 줄에서 셸이 실제로 heredoc으로 해석하는 << 위치를 찾는다.
// 작은따옴표·큰따옴표 안의 <<는 글자일 뿐이지만, 큰따옴표 안이라도 $(...) 안에서는 heredoc이 된다
// (git commit -m "$(cat <<'EOF' ... )" 형태). <<<(here-string)는 heredoc이 아니다.
function findHeredoc(line) {
  const stack = [];
  for (let i = 0; i < line.length; i++) {
    const top = stack[stack.length - 1];
    const ch = line[i];
    if (top === "'") {
      if (ch === "'") stack.pop();
      continue;
    }
    if (ch === "\\") {
      i++;
      continue;
    }
    if (top === '"') {
      if (ch === '"') stack.pop();
      else if (ch === "$" && line[i + 1] === "(") {
        stack.push("$(");
        i++;
      }
      continue;
    }
    if (ch === "'" || ch === '"') stack.push(ch);
    else if (ch === "$" && line[i + 1] === "(") {
      stack.push("$(");
      i++;
    } else if (ch === "(" && top === "$(") stack.push("(");
    else if (ch === ")" && (top === "$(" || top === "(")) stack.pop();
    else if (ch === "<" && line[i + 1] === "<" && line[i + 2] !== "<" && line[i - 1] !== "<") {
      // 끝 표시는 셸처럼 공백이나 ;&|<>() 전까지를 한 단어로 읽고 따옴표만 걷어낸다.
      // 예: <<E-OF의 끝 표시는 "E"가 아니라 "E-OF"다. 이상한 글자가 남으면 판단하지 않는다(null).
      const rest = line.slice(i + 2);
      const dash = rest.startsWith("-");
      const wm = rest.slice(dash ? 1 : 0).match(/^\s*([^\s;&|<>()]+)/);
      if (!wm) return null;
      const delim = wm[1].replace(/['"]/g, "");
      if (!/^[A-Za-z0-9_.-]+$/.test(delim)) return null;
      const before = line.slice(0, i).split(/&&|\|\||;|\||\$\(|\(/).pop().trim();
      const consumer = path.basename(before.split(/\s+/)[0] || "");
      // | 로 넘기거나 <( >( 프로세스 치환이 있는 줄은 본문이 실행될 수 있다.
      const risky = /\|/.test(rest) || /[<>]\(/.test(line);
      return { delim, dash, consumer, risky };
    }
  }
  return null;
}

// heredoc 본문은 데이터(커밋 메시지, 파일 내용)일 때만 검사에서 뺀다. 그대로 두면 커밋 메시지에
// "git push -f"라는 글자만 있어도 막힌다. 셸이 받거나(bash <<EOF) 다른 명령으로 넘기면(cat <<EOF | sh)
// 본문이 실제 명령이므로 그대로 두고, 끝 표시를 못 찾아도 그대로 둬서 전체를 검사한다.
function stripDataHeredocs(command) {
  const lines = command.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const h = findHeredoc(lines[i]);
    if (!h || !DATA_CONSUMERS.has(h.consumer) || h.risky) continue;
    // 셸은 끝 표시와 정확히 같은 줄에서만 본문을 끝낸다(<<-이면 앞쪽 탭만 무시).
    const end = lines.findIndex((l, j) => j > i && (h.dash ? l.replace(/^\t+/, "") : l) === h.delim);
    if (end === -1) continue;
    i = end;
  }
  return out.join("\n");
}

// $(...)와 백틱 안쪽 내용을 꺼낸다.
function substitutions(command) {
  const inner = [];
  for (let i = command.indexOf("$("); i !== -1; i = command.indexOf("$(", i + 2)) {
    let depth = 0;
    for (let j = i + 1; j < command.length; j++) {
      if (command[j] === "(") depth++;
      else if (command[j] === ")" && --depth === 0) {
        inner.push(command.slice(i + 2, j));
        break;
      }
    }
  }
  for (const m of command.matchAll(/`([^`]*)`/g)) inner.push(m[1]);
  return inner;
}

// 실행기는 첫 단어만이 아니라 모든 단어에서 찾는다(env bash -c, sudo sh -c, >(bash)). 토큰 단위로 찾으므로
// 따옴표로 묶인 커밋 메시지 속 "bash" 같은 단어는 실행기로 오인하지 않는다.
function hasExecutor(text) {
  return segments(text).some((seg) =>
    seg.some((w) => EXECUTORS.has(path.basename(w.replace(/^[<>$]?\(+/, "").replace(/\)+$/, ""))))
  );
}

// 저장소 상태(브랜치·커밋·원격)를 바꾸는 git 하위 명령. 조회(log, status, rev-list 등)는 여기에 없다.
const STATE_CHANGING = new Set(["push", "commit", "merge", "pull", "rebase", "reset", "checkout", "switch",
  "branch", "worktree", "cherry-pick", "revert"]);
const BRANCH_QUERY_FLAGS = new Set(["--show-current", "-l", "--list", "-a", "--all", "-r", "--remotes", "-v", "-vv",
  "--merged", "--no-merged", "--contains", "--no-contains", "--points-at"]);
const BRANCH_WRITE_FLAGS = new Set(["-d", "-D", "--delete", "-m", "-M", "--move", "-c", "-C", "--copy", "-f", "--force",
  "-u", "--set-upstream-to", "--unset-upstream", "--edit-description"]);

// git branch가 조회만 하는지: 옵션 없이 부르거나(목록) 조회 옵션만 쓰고, 이름을 주거나 바꾸는 옵션이 없을 때.
function isBranchQuery(opts) {
  if (opts.some((o) => BRANCH_WRITE_FLAGS.has(o) || o.startsWith("--set-upstream-to="))) return false;
  if (opts.length === 0) return true;
  return opts.some((o) => BRANCH_QUERY_FLAGS.has(o));
}

// 명령 치환 안쪽처럼 따로 떼어 낸 명령에 상태를 바꾸는 git 명령이 있는지 본다.
// 안에 다시 실행기가 있으면(bash -c "...") 그 안은 해석할 수 없으므로 위험한 글자가 있으면 있다고 본다.
function changesGitState(text) {
  if (hasExecutor(text) && RISKY_GIT.test(text)) return true;
  return segments(text).some((seg) => {
    const g = parseGit(seg);
    if (!g || !STATE_CHANGING.has(g.sub)) return false;
    return !(g.sub === "branch" && isBranchQuery(g.opts));
  });
}

function checkBash(input) {
  const rawCommand = input.tool_input?.command;
  if (!rawCommand) return;
  const command = stripDataHeredocs(rawCommand);

  // 명령 치환($(...)·백틱) 안쪽은 해석해서, 상태를 바꾸는 git 명령이 있을 때만 막는다.
  // `$(git branch --show-current)` 같은 조회는 통과시킨다.
  if (substitutions(command).some(changesGitState)) {
    block("명령 치환 안에서 브랜치·커밋·푸시 등 상태를 바꾸는 git 명령은 검사할 수 없다. 단순한 git 명령으로 나눠서 실행한다.");
  }
  // 셸·eval·xargs가 실행할 내용은 토큰 단위로 해석할 수 없으므로, 위험한 git 명령이 보이면 막는다(fail closed).
  // 실행기가 있으면 데이터 heredoc도 실행될 수 있으므로(eval "$(cat <<EOF ...)"), heredoc을 빼기 전의
  // 원래 명령 전체를 본다.
  if (hasExecutor(command) && RISKY_GIT.test(rawCommand)) {
    block("eval·셸 실행 안의 git 명령은 검사할 수 없다. 단순한 git 명령으로 나눠서 실행한다.");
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
