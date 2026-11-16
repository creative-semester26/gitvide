/**
 * 저장소 분석용 텍스트 문서(.md/.txt) 목록·내용 (11회차 B, 기존 레포에서 Task Tree 만들기 — 선택 문서).
 * 공개 API 응답에 바로 쓰지 않는다. GithubService.listRepositoryTextFiles / getRepositoryTextFile이 쓴다.
 */

/** 확장자로만 판단한다(대소문자 무시). 디렉터리 위치·파일명은 보지 않는다 */
export const TEXT_FILE_EXTENSIONS = ['.md', '.txt'] as const;
/** 이 크기(바이트)를 넘는 파일은 목록에서 빼고 읽지 않는다 */
export const TEXT_FILE_MAX_BYTES = 200 * 1024;
/** 목록은 얕은 경로부터 이 개수까지만 돌려준다 */
export const TEXT_FILE_LIST_MAX_COUNT = 200;
/** 경로 길이 상한(요청 본문 검증에도 같은 값을 쓸 수 있게 둔다) */
export const TEXT_FILE_PATH_MAX_LENGTH = 300;
/** 생성물·의존성 폴더. 경로의 어느 단계에 있어도 뺀다(대소문자 무시) */
export const EXCLUDED_DIRECTORY_NAMES = ['node_modules', 'vendor', 'dist', 'build', '.git', '.next', 'coverage'] as const;
/** 경로 어디에든 들어 있으면 목록·읽기 모두에서 뺀다(대소문자 무시). 내용은 검사하지 않는다 */
export const SENSITIVE_PATH_KEYWORDS = ['secret', 'credential', 'password', 'token', 'private', '.env'] as const;

/** GET /repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1 응답 중 쓰는 필드 */
export interface GithubTreeResponse {
  /** 항목이 GitHub 한도(10만 개·7MB)를 넘어 일부만 왔으면 true */
  truncated?: boolean;
  tree?: Array<{
    path?: string;
    /** blob(파일) | tree(폴더) | commit(서브모듈) */
    type?: string;
    /** 파일 모드. 심볼릭 링크도 type은 blob이고 mode가 120000이다 */
    mode?: string;
    /** blob일 때 바이트 크기 */
    size?: number;
  }>;
}

/** GET /repos/{owner}/{repo}/contents/{path} 응답 중 쓰는 필드. 폴더면 배열이 온다 */
export interface GithubContentResponse {
  /** file | dir | symlink | submodule */
  type?: string;
  path?: string;
  size?: number;
  html_url?: string | null;
  /** base64. 1MB를 넘는 파일은 none이고 content가 비어 있다 */
  encoding?: string;
  content?: string;
}

export interface GithubTextFileEntryDto {
  path: string;
  /** 바이트 */
  size: number;
}

export interface GithubTextFileListDto {
  /** 얕은 경로 → 경로 문자열 순. 최대 TEXT_FILE_LIST_MAX_COUNT개 */
  files: GithubTextFileEntryDto[];
  /** GitHub가 트리를 잘라 보냈으면 true. 일부 파일이 목록에 없을 수 있다 */
  truncated: boolean;
  /** 조건에 맞지만 TEXT_FILE_LIST_MAX_COUNT를 넘어 뺀 파일 수 */
  omittedFileCount: number;
}

export interface GithubTextFileDto {
  path: string;
  htmlUrl: string | null;
  /** 바이트 */
  size: number;
  /** UTF-8로 디코딩한 원문(BOM 제거) */
  content: string;
}

/**
 * 파일 하나를 읽을 수 없는 이유. 저장소 전체 문제(토큰·권한·rate limit·5xx)는 이 오류가 아니라
 * 기존 규칙(GITHUB_API_ERROR HttpException)으로 던진다. 이 오류는 호출하는 쪽이 그 파일만 건너뛰는 데 쓴다.
 */
export type GithubTextFileErrorReason =
  | 'INVALID_PATH' // 형식이 잘못된 경로(절대 경로, .., 백슬래시, 빈 단계, 제어문자, 너무 긺)
  | 'UNSUPPORTED_EXTENSION' // .md/.txt가 아님
  | 'EXCLUDED' // 생성물·의존성 폴더 또는 민감한 이름
  | 'NOT_FOUND' // GitHub 404
  | 'NOT_FILE' // 폴더·심볼릭 링크·서브모듈
  | 'TOO_LARGE' // TEXT_FILE_MAX_BYTES 초과
  | 'NOT_TEXT'; // base64가 아니거나 UTF-8 텍스트가 아님

export class GithubTextFileError extends Error {
  constructor(
    readonly reason: GithubTextFileErrorReason,
    readonly path: string,
  ) {
    super(`GitHub text file unavailable (${reason})`);
    this.name = 'GithubTextFileError';
  }
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/**
 * Git 트리의 심볼릭 링크 모드. Contents API는 저장소 안 일반 파일을 가리키는 링크를 요청하면 대상 파일 내용을
 * 돌려주므로, 링크 이름만 보고 고르면 민감한 이름 제외(checkTextFilePath)를 우회할 수 있다. 목록에서 뺀다.
 */
const SYMLINK_MODE = '120000';

/**
 * 저장소 문서 경로를 검사한다. 쓸 수 있으면 null, 아니면 이유를 돌려준다.
 * 목록 필터와 파일 읽기가 같은 기준을 쓴다.
 */
export function checkTextFilePath(path: unknown): GithubTextFileErrorReason | null {
  if (typeof path !== 'string' || path.length === 0 || path.length > TEXT_FILE_PATH_MAX_LENGTH) {
    return 'INVALID_PATH';
  }
  if (path.startsWith('/') || path.includes('\\') || CONTROL_CHARACTERS.test(path)) {
    return 'INVALID_PATH';
  }
  const segments = path.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return 'INVALID_PATH';
  }

  const lower = path.toLowerCase();
  if (!TEXT_FILE_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
    return 'UNSUPPORTED_EXTENSION';
  }
  const directories = segments.slice(0, -1).map((segment) => segment.toLowerCase());
  if (directories.some((name) => (EXCLUDED_DIRECTORY_NAMES as readonly string[]).includes(name))) {
    return 'EXCLUDED';
  }
  if (SENSITIVE_PATH_KEYWORDS.some((keyword) => lower.includes(keyword))) {
    return 'EXCLUDED';
  }
  return null;
}

/** Contents API 경로. / 단위로 나눠 각 단계를 인코딩한다(checkTextFilePath를 통과한 경로만 넘긴다) */
export const toContentsPath = (path: string): string =>
  path.split('/').map(encodeURIComponent).join('/');

const pathDepth = (path: string) => path.split('/').length;

/** 트리 응답에서 읽을 수 있는 문서만 골라 얕은 경로 → 경로 문자열 순으로 정렬하고 개수를 제한한다 */
export const toGithubTextFileListDto = (tree: GithubTreeResponse): GithubTextFileListDto => {
  const candidates = (Array.isArray(tree.tree) ? tree.tree : [])
    .filter(
      (item): item is { path: string; type: string; size: number } =>
        item?.type === 'blob' &&
        item.mode !== SYMLINK_MODE &&
        typeof item.path === 'string' &&
        typeof item.size === 'number' &&
        item.size <= TEXT_FILE_MAX_BYTES &&
        checkTextFilePath(item.path) === null,
    )
    .map(({ path, size }) => ({ path, size }))
    // 지역 설정에 따라 달라지지 않도록 localeCompare 대신 코드 단위로 비교한다
    .sort((a, b) => pathDepth(a.path) - pathDepth(b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  return {
    files: candidates.slice(0, TEXT_FILE_LIST_MAX_COUNT),
    truncated: tree.truncated === true,
    omittedFileCount: Math.max(0, candidates.length - TEXT_FILE_LIST_MAX_COUNT),
  };
};

/**
 * Contents 응답을 텍스트 파일로 바꾼다. 읽을 수 없으면 GithubTextFileError.
 * 크기는 GitHub가 준 size와 디코딩한 바이트 수를 모두 본다.
 * 응답의 path가 요청한 경로와 다르면(심볼릭 링크를 따라가 대상 파일을 돌려준 경우 등) 그 파일이 아니므로 NOT_FILE.
 */
export const toGithubTextFileDto = (path: string, body: unknown): GithubTextFileDto => {
  if (Array.isArray(body)) throw new GithubTextFileError('NOT_FILE', path);
  const file = (body ?? {}) as GithubContentResponse;
  if (file.type !== 'file') throw new GithubTextFileError('NOT_FILE', path);
  if (file.path !== path) throw new GithubTextFileError('NOT_FILE', path);
  if (typeof file.size === 'number' && file.size > TEXT_FILE_MAX_BYTES) {
    throw new GithubTextFileError('TOO_LARGE', path);
  }
  if (file.encoding !== 'base64' || typeof file.content !== 'string') {
    throw new GithubTextFileError('NOT_TEXT', path);
  }

  // Node의 base64 디코더는 GitHub이 넣은 줄바꿈을 건너뛴다
  const bytes = Buffer.from(file.content, 'base64');
  if (bytes.length > TEXT_FILE_MAX_BYTES) throw new GithubTextFileError('TOO_LARGE', path);

  let content: string;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new GithubTextFileError('NOT_TEXT', path);
  }
  // NUL이 섞이면 확장자가 .txt여도 바이너리로 본다
  if (content.includes('\u0000')) throw new GithubTextFileError('NOT_TEXT', path);

  return { path, htmlUrl: file.html_url ?? null, size: bytes.length, content };
};
