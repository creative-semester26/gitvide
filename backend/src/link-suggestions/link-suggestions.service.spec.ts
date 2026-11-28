import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  GithubLinkState,
  GithubLinkType,
  LinkSuggestionReason,
  LinkSuggestionStatus,
  MemberRole,
} from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { LinkSuggestionsService } from './link-suggestions.service';

type Suggestion = {
  id: string;
  projectId: string;
  taskId: string;
  issuePrNumber: number;
  title: string;
  htmlUrl: string;
  author: string | null;
  authorAssociation: string | null;
  headRepoIsFork: boolean;
  branch: string | null;
  githubState: GithubLinkState;
  reason: LinkSuggestionReason;
  /** 12회차 B. 기존 픽스처는 생략(컬럼 기본값 빈 배열과 같게 본다) */
  matchedTerms?: string[];
  status: LinkSuggestionStatus;
  createdAt: Date;
  updatedAt: Date;
};

describe('LinkSuggestionsService - 매핑 자동 추천', () => {
  let suggestions: Suggestion[];
  let links: Array<Record<string, any>>;
  let access: { requireMember: jest.Mock };
  let service: LinkSuggestionsService;

  const suggestion = (id: string, number: number, extra: Partial<Suggestion> = {}): Suggestion => ({
    id,
    projectId: 'project-1',
    taskId: 'task-1',
    issuePrNumber: number,
    title: `PR ${number}`,
    htmlUrl: `https://github.com/team/repo/pull/${number}`,
    author: 'yujin',
    authorAssociation: 'MEMBER',
    headRepoIsFork: false,
    branch: 'task/task-1-login',
    githubState: GithubLinkState.OPEN,
    reason: LinkSuggestionReason.BRANCH,
    status: LinkSuggestionStatus.PENDING,
    createdAt: new Date(`2026-11-1${number % 10}T00:00:00Z`),
    updatedAt: new Date('2026-11-15T00:00:00Z'),
    ...extra,
  });

  beforeEach(() => {
    suggestions = [];
    links = [];
    access = { requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER) };

    const matches = (item: Record<string, any>, where: Record<string, any>) =>
      Object.entries(where).every(([key, value]) => item[key] === value);
    const prisma: Record<string, any> = {
      linkSuggestion: {
        findMany: jest.fn(({ where }) =>
          Promise.resolve(
            suggestions
              .filter((item) => matches(item, where))
              .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
              .map((item) => ({ ...item, task: { title: `Task for ${item.taskId}` } })),
          ),
        ),
        findFirst: jest.fn(({ where }) => Promise.resolve(suggestions.find((item) => matches(item, where)) ?? null)),
        update: jest.fn(({ where, data }) => {
          const target = suggestions.find((item) => item.id === where.id)!;
          Object.assign(target, data);
          return Promise.resolve(target);
        }),
        updateMany: jest.fn(({ where, data }) => {
          const targets = suggestions.filter((item) => matches(item, where));
          targets.forEach((item) => Object.assign(item, data));
          return Promise.resolve({ count: targets.length });
        }),
      },
      githubLink: {
        findMany: jest.fn(({ where }) => Promise.resolve(links.filter((item) => matches(item, where)))),
        findFirst: jest.fn(({ where }) => Promise.resolve(links.find((item) => matches(item, where)) ?? null)),
        create: jest.fn(({ data }) => {
          const link = { id: `link-${links.length + 1}`, ...data };
          links.push(link);
          return Promise.resolve(link);
        }),
      },
      $transaction: jest.fn((callback: (tx: unknown) => unknown) => callback(prisma)),
    };
    service = new LinkSuggestionsService(
      prisma as unknown as PrismaService,
      access as unknown as ProjectAccessService,
    );
  });

  describe('list', () => {
    it('확인 대기 중인 추천만 먼저 만들어진 순서로 주고, Task 제목과 작성자 정보를 함께 준다', async () => {
      suggestions.push(
        suggestion('s2', 12, { createdAt: new Date('2026-11-12T00:00:00Z') }),
        suggestion('s1', 11, { createdAt: new Date('2026-11-11T00:00:00Z'), headRepoIsFork: true, authorAssociation: 'NONE' }),
        suggestion('s3', 13, { status: LinkSuggestionStatus.DISMISSED }),
        suggestion('s4', 14, { status: LinkSuggestionStatus.ACCEPTED }),
      );

      const result = await service.list('project-1', 'user-1');

      expect(access.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
      expect(result.map((item) => item.id)).toEqual(['s1', 's2']);
      expect(result[0]).toEqual({
        id: 's1',
        itemType: 'pr',
        githubItemNumber: 11,
        title: 'PR 11',
        htmlUrl: 'https://github.com/team/repo/pull/11',
        author: 'yujin',
        authorAssociation: 'NONE',
        headRepoIsFork: true,
        branch: 'task/task-1-login',
        githubState: GithubLinkState.OPEN,
        taskId: 'task-1',
        taskTitle: 'Task for task-1',
        reason: LinkSuggestionReason.BRANCH,
        // 12회차 B: CONTENT 근거 낱말. 표기 기반 추천·컬럼 이전 데이터는 빈 배열
        matchedTerms: [],
      });
    });

    it('내용 기반(CONTENT) 추천은 근거 낱말을 함께 준다', async () => {
      suggestions.push(
        suggestion('s1', 11, {
          reason: LinkSuggestionReason.CONTENT,
          branch: 'feature/oauth',
          matchedTerms: ['GitHub', 'OAuth', '로그인'],
        }),
      );

      const [item] = await service.list('project-1', 'user-1');

      expect(item).toMatchObject({ reason: LinkSuggestionReason.CONTENT, matchedTerms: ['GitHub', 'OAuth', '로그인'] });
    });

    it('그 사이 손으로 매핑된 PR의 추천은 빼고, 다른 프로젝트 추천은 주지 않는다', async () => {
      suggestions.push(suggestion('s1', 11), suggestion('s2', 12), suggestion('s3', 13, { projectId: 'project-2' }));
      links.push({ id: 'l1', projectId: 'project-1', type: GithubLinkType.PR, issuePrNumber: 11, taskId: 'task-9' });

      const result = await service.list('project-1', 'user-1');

      expect(result.map((item) => item.id)).toEqual(['s2']);
    });

    it('프로젝트 멤버가 아니면 거절한다', async () => {
      access.requireMember.mockRejectedValue(
        new ForbiddenException({ errorCode: ErrorCode.PROJECT_ACCESS_DENIED }),
      );

      await expect(service.list('project-1', 'outsider')).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('accept', () => {
    it('추천을 매핑으로 만들고(동기화 때 본 상태 유지) 추천을 수락 처리한다', async () => {
      suggestions.push(suggestion('s1', 11, { githubState: GithubLinkState.MERGED }));

      const result = await service.accept('project-1', 's1', 'user-1');

      expect(result).toMatchObject({
        projectId: 'project-1',
        taskId: 'task-1',
        itemType: 'pr',
        githubItemNumber: 11,
        githubState: GithubLinkState.MERGED,
      });
      expect(links).toHaveLength(1);
      expect(suggestions[0].status).toBe(LinkSuggestionStatus.ACCEPTED);
      await expect(service.list('project-1', 'user-1')).resolves.toEqual([]);
    });

    it('내용 기반(CONTENT) 추천도 같은 방식으로 수락해 매핑 하나를 만든다', async () => {
      suggestions.push(
        suggestion('s1', 11, { reason: LinkSuggestionReason.CONTENT, matchedTerms: ['OAuth', '로그인'] }),
      );

      const result = await service.accept('project-1', 's1', 'user-1');

      expect(result).toMatchObject({ taskId: 'task-1', itemType: 'pr', githubItemNumber: 11 });
      expect(links).toHaveLength(1);
      expect(suggestions[0].status).toBe(LinkSuggestionStatus.ACCEPTED);
    });

    it('이미 처리된 추천·없는 추천·다른 프로젝트의 추천은 404 NOT_FOUND', async () => {
      suggestions.push(
        suggestion('done', 11, { status: LinkSuggestionStatus.ACCEPTED }),
        suggestion('foreign', 12, { projectId: 'project-2' }),
      );

      for (const id of ['done', 'foreign', 'missing']) {
        await expect(service.accept('project-1', id, 'user-1')).rejects.toMatchObject({
          response: { errorCode: ErrorCode.NOT_FOUND },
        });
      }
      expect(links).toEqual([]);
    });

    it('그 사이 같은 PR이 수동으로 매핑됐으면 409 LINK_ALREADY_EXISTS이고 추천은 목록에서 빠진다', async () => {
      suggestions.push(suggestion('s1', 11));
      links.push({ id: 'l1', projectId: 'project-1', type: GithubLinkType.PR, issuePrNumber: 11, taskId: 'task-9' });

      await expect(service.accept('project-1', 's1', 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.LINK_ALREADY_EXISTS },
      });
      await expect(service.accept('project-1', 's1', 'user-1')).rejects.toBeInstanceOf(NotFoundException);
      expect(links).toHaveLength(1);
      expect(links[0].taskId).toBe('task-9');
    });

    it('같은 추천을 연달아 수락하면 두 번째는 404이고 매핑은 하나만 남는다', async () => {
      suggestions.push(suggestion('s1', 11));

      await service.accept('project-1', 's1', 'user-1');
      await expect(service.accept('project-1', 's1', 'user-1')).rejects.toBeInstanceOf(NotFoundException);
      expect(links).toHaveLength(1);
    });

    it('동시 요청의 직렬화 충돌은 409로 안내한다', async () => {
      suggestions.push(suggestion('s1', 11));
      const { Prisma } = jest.requireActual('@prisma/client');
      (service as any).prisma.$transaction = jest.fn().mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('conflict', { code: 'P2034', clientVersion: 'test' }),
      );

      await expect(service.accept('project-1', 's1', 'user-1')).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('dismiss', () => {
    it('추천을 무시 처리하고 목록에서 뺀다', async () => {
      suggestions.push(suggestion('s1', 11), suggestion('s2', 12));

      await expect(service.dismiss('project-1', 's1', 'user-1')).resolves.toBeNull();

      expect(suggestions[0].status).toBe(LinkSuggestionStatus.DISMISSED);
      expect(links).toEqual([]);
      const rest = await service.list('project-1', 'user-1');
      expect(rest.map((item) => item.id)).toEqual(['s2']);
    });

    it('이미 처리된 추천·없는 추천은 404 NOT_FOUND', async () => {
      suggestions.push(suggestion('s1', 11, { status: LinkSuggestionStatus.DISMISSED }));

      await expect(service.dismiss('project-1', 's1', 'user-1')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.NOT_FOUND },
      });
      await expect(service.dismiss('project-1', 'missing', 'user-1')).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
