import { TaskStatus } from '@prisma/client';

/**
 * PR 제목·본문과 Task 제목의 내용 유사도로 매핑 추천 후보를 고른다 (12회차 팀원 B, 통합 전 단계).
 *
 * 쓰임새: 명시적인 Task 표기(`Task: <id>`, `task/<id>` — task-reference.ts)가 **없는** PR에만 부르는 보조 규칙이다.
 * 표기가 있는 PR은 표기를 따르고 이 함수는 부르지 않는다(표기가 틀린 id여도 작성자의 의도가 있으므로 부르지 않는다).
 * 결과는 추천 후보일 뿐이고 자동 매핑하지 않는다. 팀원이 수락해야 매핑이 된다(syncs.service.ts 정책과 같다).
 *
 * 방식(AI 호출 없음, 순수 함수):
 * 1. 글자를 정규화하고 낱말로 나눈다. 한글·영문이 붙은 낱말("OAuth로그인")은 문자 종류가 바뀌는 곳에서 자른다.
 * 2. 한국어 조사("로그인을" → "로그인")를 떼고, 흔한 낱말("구현", "기능", "fix", "add" …)을 뺀다.
 * 3. 자주 쓰는 개발 용어는 한·영을 같은 낱말로 본다("로그인" = "login"). 사전에 없는 번역은 맞히지 못한다.
 * 4. Task 제목의 낱말마다 PR 제목(가중치 1)·본문(가중치 BODY_WEIGHT)에 나오는지 본다.
 *    여러 Task에 공통으로 나오는 낱말("github" 등)은 덜 중요하게 센다(idf).
 * 5. 점수가 MIN_SCORE 이상이고, 겹친 낱말이 MIN_MATCHED_TERMS 이상이며, 2위와 MIN_MARGIN 이상 차이 날 때만 1개를 돌려준다
 *    (LinkSuggestion은 PR당 한 건이라 후보도 1개다).
 *    애매하면(비슷한 후보가 둘 이상) 아무것도 추천하지 않는다. 틀린 추천보다 추천하지 않는 쪽을 고른다.
 *
 * 대상 Task: 하위 Task가 없는 리프 Task 중 완료(DONE)되지 않은 것. 진행률이 리프 기준이고,
 * 상위 Task("GitHub 연동" 같은 묶음)는 낱말이 넓어 여러 PR에 걸리기 쉽기 때문이다.
 */

/** 이 점수(0~1) 이상이어야 추천한다. */
export const MIN_SCORE = 0.5;
/** 1위와 2위 점수가 이만큼은 차이 나야 추천한다. */
export const MIN_MARGIN = 0.15;
/** 겹친 의미 있는 낱말이 이 개수 이상이어야 한다. Task 제목의 의미 있는 낱말이 1개뿐이면 예외 규칙을 따른다. */
export const MIN_MATCHED_TERMS = 2;
/** 본문에만 나온 낱말의 가중치. 본문은 템플릿·설명이 섞여 제목보다 약한 근거로 본다. */
export const BODY_WEIGHT = 0.5;
/** 본문은 앞부분만 본다(긴 로그·코드가 붙은 본문에서 우연히 겹치는 것을 줄인다). */
export const BODY_MAX_LENGTH = 2000;

export interface ContentMatchTask {
  id: string;
  parentId: string | null;
  title: string;
  status: TaskStatus;
}

export interface ContentMatchPull {
  title: string;
  body?: string | null;
}

export interface ContentMatchResult {
  taskId: string;
  /** 0~1 */
  score: number;
  /** 근거로 보여 줄 낱말(Task 제목에 쓰인 모양 그대로, Task 제목 순서) */
  matchedTerms: string[];
}

/** 점수 계산 내역. 임계값 조정·설명용으로 함께 내보낸다. */
export interface ContentMatchScore extends ContentMatchResult {
  matchedCount: number;
  meaningfulTermCount: number;
}

// 흔한 낱말. 겹쳐도 관련 있다는 근거가 되지 않는다(정규화 뒤 소문자 기준).
const STOPWORDS = new Set([
  // 영어: Conventional Commits 접두어·흔한 동사·기능어
  'feat', 'fix', 'fixes', 'fixed', 'chore', 'refactor', 'docs', 'doc', 'style', 'test', 'tests', 'perf', 'ci', 'build',
  'add', 'adds', 'added', 'update', 'updates', 'updated', 'remove', 'removed', 'change', 'changes', 'changed',
  'implement', 'implemented', 'implementation', 'support', 'improve', 'improved', 'apply', 'create', 'make',
  'the', 'a', 'an', 'and', 'or', 'for', 'to', 'of', 'in', 'on', 'with', 'by', 'from', 'into', 'is', 'are', 'be',
  'this', 'that', 'it', 'as', 'at', 'not', 'no', 'new', 'use', 'via', 'wip', 'pr', 'merge', 'branch', 'main',
  'develop', 'issue', 'task', 'bug', 'feature', 'code', 'api', 'ui', 'ux', 'page', 'screen', 'logic', 'etc',
  // 한국어: 작업 종류·흔한 명사
  '구현', '기능', '화면', '추가', '수정', '개선', '작업', '처리', '관련', '및', '개발', '적용', '변경', '버그',
  '오류', '에러', '테스트', '작성', '구성', '설계', '정리', '페이지', '컴포넌트', '기본', '전체', '부분', '내용',
  '반영', '확인', '해결', '이슈', '태스크', '로직', '코드', '리팩터링', '리팩토링', '문서',
]);

// 자주 쓰는 개발 용어의 한·영 대응. 같은 대표 낱말(왼쪽)로 바꿔 비교한다. 사전에 없는 번역은 맞히지 못한다.
const ALIASES: Record<string, string[]> = {
  login: ['로그인', 'signin'],
  logout: ['로그아웃', 'signout'],
  signup: ['회원가입', '가입', 'register', 'registration'],
  auth: ['인증', 'authentication', 'authorize', 'authorization'],
  permission: ['권한', 'permissions', 'role', 'roles'],
  // jwt는 넣지 않는다. "디자인 토큰" 같은 다른 뜻의 토큰이 JWT Task에 걸린다.
  token: ['토큰', 'tokens'],
  refresh: ['재발급', 'reissue'],
  dashboard: ['대시보드'],
  progress: ['진행률', '진행도'],
  chart: ['차트', 'charts', 'graph', '그래프'],
  notification: ['알림', 'notifications', 'notify'],
  search: ['검색'],
  comment: ['댓글', 'comments'],
  profile: ['프로필'],
  settings: ['설정', 'setting', 'config', 'configuration'],
  upload: ['업로드'],
  sync: ['동기화', 'synchronize', 'synchronization'],
  deploy: ['배포', 'deployment'],
  payment: ['결제', 'payments'],
  image: ['이미지', 'images'],
  // link는 넣지 않는다. "broken link" 같은 PR이 매핑 Task에 걸린다.
  mapping: ['매핑', 'mappings'],
  member: ['멤버', '팀원', 'members'],
  invite: ['초대', 'invitation'],
  project: ['프로젝트', 'projects'],
  user: ['사용자', '유저', 'users'],
  summary: ['요약'],
  daily: ['일일', '매일'],
  webhook: ['웹훅', 'webhooks'],
  schedule: ['일정', 'scheduling'],
  calendar: ['캘린더', '달력'],
  database: ['데이터베이스', 'db'],
  migration: ['마이그레이션', 'migrations'],
  responsive: ['반응형'],
  mobile: ['모바일'],
  theme: ['테마'],
  dark: ['다크'],
  light: ['라이트'],
  drag: ['드래그'],
  tree: ['트리'],
  list: ['목록', '리스트'],
  detail: ['상세'],
  withdraw: ['탈퇴'],
  email: ['이메일', 'mail'],
  password: ['비밀번호', 'passwd'],
  flow: ['흐름'],
  callback: ['콜백'],
  redirect: ['리다이렉트'],
  oauth: ['oauth2'],
};
const CANONICAL = new Map<string, string>();
for (const [canonical, words] of Object.entries(ALIASES)) {
  CANONICAL.set(canonical, canonical);
  for (const word of words) CANONICAL.set(word, canonical);
}

// 낱말 끝의 조사. 긴 것부터 떼고, 남는 부분이 2글자 이상일 때만 뗀다.
const PARTICLES = [
  '에서는', '으로는', '에서', '에게', '까지', '부터', '으로', '이랑', '하고', '처럼', '보다',
  '을', '를', '이', '가', '은', '는', '에', '의', '로', '와', '과', '도', '만', '랑',
];

const HANGUL = /\p{Script=Hangul}/u;

function stripParticle(word: string): string {
  if (!HANGUL.test(word)) return word;
  for (const particle of PARTICLES) {
    if (word.endsWith(particle) && word.length - particle.length >= 2) {
      return word.slice(0, -particle.length);
    }
  }
  return word;
}

/** 영어 복수형만 가볍게 정리한다(status·class처럼 s로 끝나는 단수는 건드리지 않는다). */
function singular(word: string): string {
  if (HANGUL.test(word) || word.length <= 4) return word;
  if (/(ss|us|is)$/.test(word)) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

interface Term {
  /** 비교용 대표 낱말(한·영 대응을 거친 값) */
  key: string;
  /** 대응을 거치기 전 낱말(조사를 뗀 소문자). 한글 합성어·활용형 비교에 쓴다 */
  word: string;
  /** 보여 줄 낱말(원문 모양) */
  display: string;
}

/** 본문에서 비교에 쓰지 않을 부분(코드 블록, 인라인 코드, HTML 주석, 링크 주소, 제목 줄)을 걷어 낸다. */
function cleanBody(body: string): string {
  return body
    .slice(0, BODY_MAX_LENGTH)
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/<!--[\s\S]*?(-->|$)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    // PR 템플릿의 "## 변경 사항" 같은 제목 줄은 내용이 아니라 틀이다
    .replace(/^\s{0,3}#{1,6}\s.*$/gm, ' ');
}

/** Conventional Commits 접두어의 종류("feat")만 떼고 범위("(discord)")는 내용으로 남긴다. */
function cleanTitle(title: string): string {
  return title.replace(/^\s*[a-z]+(?:\(([^)]*)\))?!?:\s*/i, (_match, scope?: string) => (scope ? `${scope} ` : ''));
}

export function extractTerms(text: string): Term[] {
  const normalized = text.normalize('NFKC');
  // 글자·숫자 덩어리로 나누고, 덩어리 안에서 한글과 그 밖의 문자가 바뀌는 곳에서 다시 자른다.
  const chunks = normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms: Term[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    for (const piece of chunk.match(/\p{Script=Hangul}+|[^\p{Script=Hangul}]+/gu) ?? []) {
      const lower = piece.toLowerCase();
      const word = singular(stripParticle(lower));
      if (word.length < 2 || /^\d+$/.test(word) || STOPWORDS.has(word) || STOPWORDS.has(lower)) continue;
      const key = CANONICAL.get(word) ?? CANONICAL.get(lower) ?? word;
      if (STOPWORDS.has(key) || seen.has(key)) continue;
      seen.add(key);
      terms.push({ key, word, display: piece });
    }
  }
  return terms;
}

interface PrTerms {
  keys: Set<string>;
  /** 한글 낱말(대응 전 모양). 합성어·활용형 비교용 */
  hangulWords: string[];
}

function toPrTerms(terms: Term[]): PrTerms {
  return {
    keys: new Set(terms.map((term) => term.key)),
    hangulWords: terms.map((term) => term.word).filter((word) => HANGUL.test(word)),
  };
}

/**
 * Task 낱말이 PR 낱말에 있는가. 대표 낱말이 같으면 맞다.
 * 한글은 붙여 쓴 합성어·활용형("로그인화면", "초대하는")도 앞뒤 3글자 안쪽의 포함 관계면 인정한다.
 */
function containsTerm(pr: PrTerms, term: Term): boolean {
  if (pr.keys.has(term.key)) return true;
  if (!HANGUL.test(term.word) || term.word.length < 2) return false;
  return pr.hangulWords.some((word) => {
    const [shorter, longer] = word.length < term.word.length ? [word, term.word] : [term.word, word];
    return shorter.length >= 2 && longer.length - shorter.length <= 3 && longer.includes(shorter);
  });
}

/** 추천 대상: 하위 Task가 없는 리프 Task 중 완료되지 않은 것. */
export function candidateTasks<T extends ContentMatchTask>(tasks: readonly T[]): T[] {
  const parentIds = new Set(tasks.map((task) => task.parentId).filter((id): id is string => id !== null));
  return tasks.filter((task) => task.status !== TaskStatus.DONE && !parentIds.has(task.id));
}

/**
 * 후보 Task마다 점수를 매긴다(높은 순). 추천 여부는 판단하지 않는다 — findContentMatch가 정한다.
 * tasks는 프로젝트 전체 Task를 넘긴다(리프·미완료 거르기는 여기서 한다).
 */
export function scoreTasks(pull: ContentMatchPull, tasks: readonly ContentMatchTask[]): ContentMatchScore[] {
  const candidates = candidateTasks(tasks);
  if (candidates.length === 0) return [];

  const titleTerms = toPrTerms(extractTerms(cleanTitle(pull.title)));
  const bodyTerms = toPrTerms(extractTerms(cleanBody(pull.body ?? '')));
  if (titleTerms.keys.size === 0 && bodyTerms.keys.size === 0) return [];

  const taskTerms = candidates.map((task) => ({ task, terms: extractTerms(task.title) }));
  // 낱말이 몇 개의 후보 Task 제목에 나오는지(df). 여러 Task에 흔한 낱말일수록 근거로 약하다.
  const df = new Map<string, number>();
  for (const { terms } of taskTerms) for (const term of terms) df.set(term.key, (df.get(term.key) ?? 0) + 1);
  const idf = (key: string) => Math.log(1 + candidates.length / (df.get(key) ?? 1));

  const scores: ContentMatchScore[] = [];
  for (const { task, terms } of taskTerms) {
    if (terms.length === 0) continue;
    let total = 0;
    let matched = 0;
    const matchedTerms: string[] = [];
    for (const term of terms) {
      const weight = idf(term.key);
      total += weight;
      if (containsTerm(titleTerms, term)) {
        matched += weight;
        matchedTerms.push(term.display);
      } else if (containsTerm(bodyTerms, term)) {
        matched += weight * BODY_WEIGHT;
        matchedTerms.push(term.display);
      }
    }
    if (matchedTerms.length === 0) continue;
    scores.push({
      taskId: task.id,
      score: Math.round((matched / total) * 1000) / 1000,
      matchedTerms,
      matchedCount: matchedTerms.length,
      meaningfulTermCount: terms.length,
    });
  }
  return scores.sort((a, b) => b.score - a.score);
}

/** 기준을 넘는가. Task 제목의 의미 있는 낱말이 1개뿐이면 그 낱말이 PR 제목에 있을 때만 인정한다(애매함은 margin이 거른다). */
function isStrongEnough(candidate: ContentMatchScore): boolean {
  if (candidate.score < MIN_SCORE) return false;
  if (candidate.matchedCount >= MIN_MATCHED_TERMS) return true;
  // 낱말 하나짜리 제목("탈퇴")은 2개 규칙을 만족할 수 없다. 제목에서 맞았을 때만(점수 1) 허용한다.
  return candidate.meaningfulTermCount === 1 && candidate.score >= 1;
}

/**
 * 추천할 Task 하나를 고른다. 확신이 없으면 null.
 * - 기준(MIN_SCORE, MIN_MATCHED_TERMS)을 넘지 못하면 null
 * - 2위가 1위와 MIN_MARGIN 안쪽이면(2위가 기준 미달이어도) 애매하므로 null
 */
export function findContentMatch(
  pull: ContentMatchPull,
  tasks: readonly ContentMatchTask[],
): ContentMatchResult | null {
  const [best, second] = scoreTasks(pull, tasks);
  if (!best || !isStrongEnough(best)) return null;
  if (second && best.score - second.score < MIN_MARGIN) return null;
  return { taskId: best.taskId, score: best.score, matchedTerms: best.matchedTerms };
}
