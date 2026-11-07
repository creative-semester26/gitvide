/** GET /repos/{owner}/{repo}/readme 응답 중 실제로 사용하는 필드만 정의 */
export interface GithubReadmeResponse {
  /** 예: README.md, docs/README.md */
  path?: string;
  html_url?: string | null;
  /** encoding이 base64일 때 파일 내용. GitHub은 60자마다 줄바꿈을 넣어 준다 */
  content?: string;
  /** 보통 base64. 파일이 너무 크면 none이고 content가 비어 있다 */
  encoding?: string;
}

/** 저장소 분석(기존 레포에서 Task Tree 만들기)용 README. 공개 API 응답에는 쓰지 않는다 */
export interface GithubReadmeDto {
  path: string;
  htmlUrl: string | null;
  /** UTF-8로 디코딩한 원문(Markdown) */
  content: string;
}

/** base64가 아닌 응답(너무 큰 파일 등)은 내용을 읽을 수 없으므로 null을 돌려준다 */
export const toGithubReadmeDto = (readme: GithubReadmeResponse): GithubReadmeDto | null => {
  if (readme.encoding !== 'base64' || typeof readme.content !== 'string') return null;

  return {
    path: readme.path ?? 'README',
    htmlUrl: readme.html_url ?? null,
    // Node의 base64 디코더는 GitHub이 넣은 줄바꿈을 건너뛴다
    content: Buffer.from(readme.content, 'base64').toString('utf8'),
  };
};
