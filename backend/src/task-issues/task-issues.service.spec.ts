import { ForbiddenException } from '@nestjs/common';
import { GithubLinkState, GithubLinkType, MemberRole } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { buildTaskIssueDraft } from './task-issue-draft';
import { TaskIssuesService } from './task-issues.service';

const context = { owner: 'team', repo: 'repo', fullName: 'team/repo', accessToken: 'token' };

describe('buildTaskIssueDraft', () => {
  it('할 일·세부 작업·상위 작업·완료 조건과 Task 표기를 담는다', () => {
    const draft = buildTaskIssueDraft({
      taskId: 'cm3task',
      title: 'JWT 재발급',
      ancestorTitles: ['인증', '백엔드'],
      childTitles: ['만료 처리', '회전'],
    });

    expect(draft.title).toBe('JWT 재발급');
    expect(draft.body).toContain('## 할 일\n\n- JWT 재발급');
    expect(draft.body).toContain('- [ ] 만료 처리\n- [ ] 회전');
    // 가까운 부모부터 받은 목록을 최상위 → 부모 순으로 보여 준다
    expect(draft.body).toContain('백엔드 › 인증');
    expect(draft.body.endsWith('Task: cm3task')).toBe(true);
  });

  it('하위·상위가 없으면 해당 절을 넣지 않는다', () => {
    const { body } = buildTaskIssueDraft({ taskId: 't', title: 'x', ancestorTitles: [], childTitles: [] });
    expect(body).not.toContain('세부 작업');
    expect(body).not.toContain('상위 작업');
  });
});

describe('TaskIssuesService - Task에서 GitHub Issue 만들기', () => {
  const rows: Record<string, { id: string; projectId: string; parentId: string | null; title: string }> = {
    root: { id: 'root', projectId: 'project-1', parentId: null, title: '인증' },
    task: { id: 'task', projectId: 'project-1', parentId: 'root', title: 'JWT 재발급' },
  };
  let prisma: {
    task: { findUnique: jest.Mock; findMany: jest.Mock };
    githubLink: { create: jest.Mock };
  };
  let access: { requireMember: jest.Mock };
  let github: { getRepositoryContext: jest.Mock; createIssue: jest.Mock };
  let service: TaskIssuesService;

  beforeEach(() => {
    prisma = {
      task: {
        findUnique: jest.fn(({ where }) => Promise.resolve(rows[where.id] ?? null)),
        findMany: jest.fn().mockResolvedValue([{ title: '만료 처리' }]),
      },
      githubLink: {
        create: jest.fn(({ data }) =>
          Promise.resolve({ id: 'link-1', createdAt: new Date(), updatedAt: new Date(), ...data }),
        ),
      },
    };
    access = { requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER) };
    github = {
      getRepositoryContext: jest.fn().mockResolvedValue(context),
      createIssue: jest.fn(({}, input) =>
        Promise.resolve({
          number: 77,
          title: input.title,
          state: GithubLinkState.OPEN,
          htmlUrl: 'https://github.com/team/repo/issues/77',
          assignees: [],
        }),
      ),
    };
    service = new TaskIssuesService(
      prisma as unknown as PrismaService,
      access as unknown as ProjectAccessService,
      github as unknown as GithubService,
    );
  });

  it('입력이 없으면 기본 초안으로 Issue를 만들고 그 Task에 OPEN 상태로 매핑한다', async () => {
    const result = await service.create('task', undefined, 'user-1');

    expect(github.getRepositoryContext).toHaveBeenCalledWith('project-1', 'user-1');
    const [, input] = github.createIssue.mock.calls[0];
    expect(input.title).toBe('JWT 재발급');
    expect(input.body).toContain('인증');
    expect(input.body).toContain('- [ ] 만료 처리');
    expect(input.body).toContain('Task: task');

    expect(prisma.githubLink.create).toHaveBeenCalledWith({
      data: {
        projectId: 'project-1',
        taskId: 'task',
        issuePrNumber: 77,
        type: GithubLinkType.ISSUE,
        state: GithubLinkState.OPEN,
        lastSyncedAt: expect.any(Date),
      },
    });
    expect(result.issue.number).toBe(77);
    expect(result.link).toMatchObject({
      taskId: 'task',
      itemType: 'issue',
      githubItemNumber: 77,
      githubState: GithubLinkState.OPEN,
    });
  });

  it('사용자가 고친 제목·본문을 그대로(앞뒤 공백 제거) 보낸다. 빈 본문도 허용한다', async () => {
    await service.create('task', { title: '  새 제목 ', body: '' }, 'user-1');

    expect(github.createIssue).toHaveBeenCalledWith(context, { title: '새 제목', body: '' });
    // 둘 다 받았으면 초안을 만들지 않는다
    expect(prisma.task.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['빈 제목', { title: '  ' }],
    ['숫자 제목', { title: 1 }],
    ['너무 긴 제목', { title: 'a'.repeat(257) }],
    ['너무 긴 본문', { body: 'a'.repeat(60_001) }],
    ['배열 본문', []],
  ])('%s은(는) GitHub 호출 전에 VALIDATION_ERROR', async (_label, body) => {
    await expect(service.create('task', body, 'user-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.VALIDATION_ERROR },
    });
    expect(github.createIssue).not.toHaveBeenCalled();
  });

  it('없는 Task는 TASK_NOT_FOUND', async () => {
    await expect(service.create('nope', {}, 'user-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.TASK_NOT_FOUND },
    });
  });

  it('멤버·저장소 확인이 실패하면 Issue를 만들지 않는다', async () => {
    github.getRepositoryContext.mockRejectedValue(
      new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
    );
    await expect(service.create('task', {}, 'outsider')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED },
    });
    expect(github.createIssue).not.toHaveBeenCalled();
  });

  it('GitHub이 거절하면 매핑을 저장하지 않는다', async () => {
    github.createIssue.mockRejectedValue(
      new ForbiddenException({ errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE }),
    );
    await expect(service.create('task', {}, 'user-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE },
    });
    expect(prisma.githubLink.create).not.toHaveBeenCalled();
  });

  it('미리보기는 멤버 확인 후 초안만 돌려주고 GitHub을 부르지 않는다', async () => {
    const draft = await service.preview('task', 'user-1');

    expect(access.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
    expect(draft.title).toBe('JWT 재발급');
    expect(github.getRepositoryContext).not.toHaveBeenCalled();
    expect(github.createIssue).not.toHaveBeenCalled();
  });
});
