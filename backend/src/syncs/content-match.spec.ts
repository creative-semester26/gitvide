import { TaskStatus } from '@prisma/client';
import {
  BODY_WEIGHT,
  candidateTasks,
  ContentMatchTask,
  extractTerms,
  findContentMatch,
  MIN_MARGIN,
  MIN_MATCHED_TERMS,
  MIN_SCORE,
  scoreTasks,
} from './content-match';

/**
 * PR 내용 기반 매핑 추천 후보(12회차 B). syncs.service.ts에 붙이기 전 단계의 순수 함수 테스트.
 * 예시 Task는 AI 분해 결과(상위 묶음 + 리프) 모양을 본떴다.
 */
const task = (
  id: string,
  title: string,
  parentId: string | null = null,
  status: TaskStatus = TaskStatus.IN_PROGRESS,
): ContentMatchTask => ({ id, title, parentId, status });

const tasks: ContentMatchTask[] = [
  task('auth', '회원 인증 및 프로젝트 관리'),
  task('oauth', 'GitHub OAuth 로그인 흐름 구현', 'auth'),
  task('jwt', 'JWT Access 토큰 재발급', 'auth'),
  task('withdraw', '회원 탈퇴 처리', 'auth'),
  task('invite', '프로젝트 멤버 초대', 'auth'),
  task('gh', 'GitHub 연동 및 AI 기능 분해'),
  task('repo', 'GitHub 저장소 연결', 'gh'),
  task('issues', 'Issue/PR 목록 조회', 'gh'),
  task('mapping', 'Issue/PR 매핑 UI', 'gh'),
  task('ai', 'LLM API 연동 모듈 구현', 'gh', TaskStatus.DONE),
  task('dash', 'Dashboard'),
  task('chart', 'Dashboard 진행률 차트', 'dash'),
  task('workload', '팀원별 업무량 차트', 'dash'),
  task('stalled', '정체 Task 표시', 'dash'),
  task('notify', '알림'),
  task('discord', 'Discord 일일 요약 전송', 'notify'),
  task('webhook', 'Discord 웹훅 URL 설정 화면', 'notify'),
  task('ui', 'UI 개선'),
  task('dark', '라이트/다크 테마 전환', 'ui'),
  task('mobile', '모바일 반응형 레이아웃', 'ui'),
  task('login-ui', '로그인 화면 디자인', 'ui'),
];

const match = (title: string, body?: string | null) => findContentMatch({ title, body }, tasks);

describe('임계값', () => {
  it('보수적인 기본값을 쓴다', () => {
    expect(MIN_SCORE).toBe(0.5);
    expect(MIN_MARGIN).toBe(0.15);
    expect(MIN_MATCHED_TERMS).toBe(2);
    expect(BODY_WEIGHT).toBe(0.5);
  });
});

describe('extractTerms', () => {
  const keys = (text: string) => extractTerms(text).map((term) => term.key);

  it('한국어 조사를 떼고 흔한 낱말을 뺀다', () => {
    expect(keys('회원 탈퇴를 처리하면 세션을 지운다')).toEqual(
      expect.arrayContaining(['회원', 'withdraw', '세션']),
    );
    expect(keys('화면 구현 및 기능 추가')).toEqual([]);
    expect(keys('feat: fix the bug and update tests')).toEqual([]);
  });

  it('한글과 영문이 붙은 낱말은 나눠 본다', () => {
    expect(keys('OAuth로그인')).toEqual(['oauth', 'login']);
  });

  it('자주 쓰는 개발 용어는 한·영을 같은 낱말로 본다', () => {
    expect(keys('로그인')).toEqual(keys('login'));
    expect(keys('진행률 차트')).toEqual(keys('progress chart'));
  });

  it('jwt와 토큰, link와 매핑은 같은 낱말로 보지 않는다(오탐 방지)', () => {
    expect(keys('jwt')).not.toEqual(keys('토큰'));
    expect(keys('link')).not.toEqual(keys('매핑'));
  });
});

describe('candidateTasks', () => {
  it('완료되지 않은 리프 Task만 후보로 삼는다', () => {
    const ids = candidateTasks(tasks).map((t) => t.id);
    expect(ids).not.toContain('auth'); // 상위
    expect(ids).not.toContain('dash'); // 상위
    expect(ids).not.toContain('ai'); // 완료
    expect(ids).toContain('oauth');
    expect(ids).toContain('stalled');
  });

  it('미시작 리프 Task도 후보다', () => {
    const ids = candidateTasks([task('a', '알림 설정', null, TaskStatus.NOT_STARTED)]).map((t) => t.id);
    expect(ids).toEqual(['a']);
  });
});

describe('findContentMatch — 관련 있는 PR은 추천한다', () => {
  it.each([
    ['한국어 제목', 'feat: GitHub OAuth 콜백 처리와 로그인 흐름 연결', 'oauth'],
    ['영어 제목(한·영 대응)', 'feat(auth): implement GitHub OAuth login flow', 'oauth'],
    ['영어 제목 + 대응', 'fix: refresh token rotation for JWT access', 'jwt'],
    ['조사가 붙은 한국어', '회원 탈퇴를 처리하면 세션을 지운다', 'withdraw'],
    ['활용형("초대하는")', '프로젝트에 팀원을 초대하는 기능', 'invite'],
    ['영어 초대', 'feat: invite members to project', 'invite'],
    ['같은 낱말이 여러 Task에 있어도 더 많이 겹치는 쪽', 'feat: 팀원별 업무량 차트 강조', 'workload'],
    ['Conventional Commits 범위도 내용으로 본다', 'feat(discord): 일일 요약 메시지 전송', 'discord'],
    ['다크 테마', 'feat: 다크 테마 전환 버튼', 'dark'],
    ['의미 있는 낱말이 하나뿐인 Task는 PR 제목에 있으면 추천', 'feat: issue/pr mapping dropdown', 'mapping'],
  ])('%s', (_label, title, expected) => {
    expect(match(title)?.taskId).toBe(expected);
  });

  it('근거 낱말을 Task 제목에 쓰인 모양으로 돌려준다', () => {
    expect(match('feat(auth): implement GitHub OAuth login flow')).toEqual({
      taskId: 'oauth',
      score: 1,
      matchedTerms: ['GitHub', 'OAuth', '로그인', '흐름'],
    });
  });

  it('본문만으로도 충분히 겹치면 추천하되 제목보다 약하게 센다', () => {
    const fromBody = match('update', 'Discord 일일 요약을 매일 9시에 전송합니다.');
    expect(fromBody?.taskId).toBe('discord');
    expect(fromBody?.score).toBe(BODY_WEIGHT);
    expect(match('feat: Discord 일일 요약 전송')?.score).toBe(1);
  });
});

describe('findContentMatch — 무관하거나 애매하면 추천하지 않는다', () => {
  it.each([
    ['무관한 PR', 'chore: bump eslint to v9'],
    ['의존성 업데이트', 'chore(deps): update next to 16.3.4'],
    ['흔한 낱말만 겹침', 'feat: 화면 구현 및 기능 추가'],
    ['여러 Task에 흔한 낱말 하나(GitHub)', 'docs: GitHub README 정리'],
    ['낱말 하나만 겹침(로그인)', 'fix: 로그인 버그 수정'],
    ['두 Task가 똑같이 겹침(차트)', 'fix: 차트 툴팁 위치'],
    ['두 Task가 똑같이 겹침(Discord)', 'fix: Discord 오류'],
    ['완료된 Task와만 겹침', 'feat: LLM API 연동 모듈 구현'],
    ['상위 Task와만 겹침', '회원 인증 및 프로젝트 관리 정리'],
    ['link는 매핑으로 보지 않음', 'fix: broken link in README'],
    ['디자인 토큰은 JWT 토큰이 아님', 'style: 디자인 토큰 색 정리'],
    ['사전에 없는 영어 번역(workload)', 'feat: add workload bar chart'],
    ['겹치는 낱말 없음', 'fix: session expiry handling'],
  ])('%s', (_label, title) => {
    expect(match(title)).toBeNull();
  });

  it('PR 템플릿의 제목 줄·체크박스만 있는 본문은 근거가 되지 않는다', () => {
    expect(match('Update README', '## 변경 사항\n- [ ] 테스트\n## 관련 Issue\n없음')).toBeNull();
  });

  it('코드 블록·링크 주소 안의 낱말은 보지 않는다', () => {
    expect(
      match('chore: logs', '```\nDiscord 일일 요약 전송 실패 Dashboard 진행률 차트\n```\nhttps://example.com/discord/일일/요약'),
    ).toBeNull();
  });

  it('1위와 2위 점수가 MIN_MARGIN 안쪽이면 추천하지 않는다', () => {
    const twins = [task('a', '알림 설정 저장'), task('b', '알림 설정 불러오기')];
    const [first, second] = scoreTasks({ title: '알림 설정' }, twins);
    expect(first.score - second.score).toBeLessThan(MIN_MARGIN);
    expect(findContentMatch({ title: '알림 설정' }, twins)).toBeNull();
    // 한쪽을 더 분명히 가리키면 추천한다
    expect(findContentMatch({ title: '알림 설정 저장 버튼' }, twins)?.taskId).toBe('a');
  });

  it('후보 Task가 없거나 PR이 비어 있으면 null', () => {
    expect(findContentMatch({ title: 'feat: Discord 일일 요약' }, [])).toBeNull();
    expect(findContentMatch({ title: '', body: null }, tasks)).toBeNull();
    expect(
      findContentMatch({ title: 'Discord 일일 요약 전송' }, [task('x', 'Discord 일일 요약 전송', null, TaskStatus.DONE)]),
    ).toBeNull();
  });
});

describe('scoreTasks', () => {
  it('점수 높은 순으로 내역을 돌려준다(추천 여부는 판단하지 않는다)', () => {
    const scores = scoreTasks({ title: 'fix: 로그인 버그 수정' }, tasks);
    expect(scores.map((s) => s.taskId)).toEqual(['login-ui', 'oauth']);
    expect(scores[0].score).toBeGreaterThan(scores[1].score);
    expect(scores[0].matchedCount).toBe(1);
  });

  it('같은 입력이면 항상 같은 결과다', () => {
    const pull = { title: 'feat(auth): implement GitHub OAuth login flow', body: '로그인 콜백' };
    expect(scoreTasks(pull, tasks)).toEqual(scoreTasks(pull, tasks));
  });
});
