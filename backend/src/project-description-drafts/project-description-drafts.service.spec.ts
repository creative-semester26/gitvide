import { BadRequestException, HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import {
  buildProjectDescriptionDraft,
  prepareProjectDescriptionInput,
  ProjectDescriptionDraftInput,
} from '../ai/project-description-draft';
import { ErrorCode } from '../common/constants/error-code';
import { GithubTextFileError } from '../github/dto/github-text-file.dto';
import { GithubService } from '../github/github.service';
import { ProjectDescriptionDraftsService } from './project-description-drafts.service';

const context = { owner: 'team', repo: 'repo', fullName: 'team/repo', accessToken: 'token' };
const README = { path: 'README.md', htmlUrl: 'https://github.com/team/repo#readme', content: '# GitVide' };
const file = (path: string, content: string) => ({
  path,
  htmlUrl: `https://github.com/team/repo/blob/main/${path}`,
  size: content.length,
  content,
});

/** 실제 AiService 대신, 고정 응답을 실제 조립 로직(buildProjectDescriptionDraft)으로 돌려주는 가짜 */
const fakeAi = () => ({
  generateProjectDescriptionDraft: jest.fn((input: ProjectDescriptionDraftInput) =>
    Promise.resolve(
      buildProjectDescriptionDraft(
        input,
        { name: 'GitVide', description: 'AI로 Task를 분해한다.' },
        prepareProjectDescriptionInput(input),
      ),
    ),
  ),
});

describe('ProjectDescriptionDraftsService - 저장소 문서로 프로젝트 제목·설명 초안', () => {
  let github: { getRepositoryContext: jest.Mock; getReadme: jest.Mock; getRepositoryTextFile: jest.Mock };
  let ai: ReturnType<typeof fakeAi>;
  let limiter: { consume: jest.Mock };
  let service: ProjectDescriptionDraftsService;

  beforeEach(() => {
    github = {
      getRepositoryContext: jest.fn().mockResolvedValue(context),
      getReadme: jest.fn().mockResolvedValue(README),
      getRepositoryTextFile: jest.fn((_ctx, path: string) => Promise.resolve(file(path, `${path} 내용`))),
    };
    ai = fakeAi();
    limiter = { consume: jest.fn() };
    service = new ProjectDescriptionDraftsService(
      github as unknown as GithubService,
      ai as unknown as AiService,
      limiter as unknown as AiRateLimiterService,
    );
  });

  it('README만으로 초안을 만들고 쓴 자료를 함께 돌려준다', async () => {
    const result = await service.generate('project-1', 'user-1');

    expect(github.getRepositoryContext).toHaveBeenCalledWith('project-1', 'user-1');
    expect(github.getRepositoryTextFile).not.toHaveBeenCalled();
    expect(limiter.consume).toHaveBeenCalledWith('user-1');
    expect(ai.generateProjectDescriptionDraft).toHaveBeenCalledWith({
      repositoryFullName: 'team/repo',
      readme: { path: 'README.md', content: '# GitVide' },
      documents: [],
    });
    expect(result).toEqual({
      repositoryFullName: 'team/repo',
      name: 'GitVide',
      description: 'AI로 Task를 분해한다.',
      readme: { path: 'README.md', htmlUrl: README.htmlUrl, truncated: false },
      documents: [],
      skippedDocuments: [],
    });
  });

  it('고른 문서를 읽어 넘기고, 읽을 수 없는 문서는 건너뛴 이유와 함께 남긴다', async () => {
    github.getRepositoryTextFile.mockImplementation((_ctx, path: string) =>
      path === 'missing.md'
        ? Promise.reject(new GithubTextFileError('NOT_FOUND', path))
        : Promise.resolve(file(path, path === 'blank.md' ? '  ' : `${path} 내용`)),
    );

    const result = await service.generate('project-1', 'user-1', ['docs/plan.md', 'missing.md', 'blank.md']);

    expect(ai.generateProjectDescriptionDraft.mock.calls[0][0].documents).toEqual([
      { path: 'docs/plan.md', content: 'docs/plan.md 내용' },
      { path: 'blank.md', content: '  ' },
    ]);
    expect(result.documents).toEqual([
      { path: 'docs/plan.md', htmlUrl: 'https://github.com/team/repo/blob/main/docs/plan.md', truncated: false },
    ]);
    expect(result.skippedDocuments).toEqual([
      { path: 'missing.md', reason: 'NOT_FOUND' },
      { path: 'blank.md', reason: 'EMPTY' },
    ]);
  });

  it('README가 없어도 문서가 있으면 초안을 만든다', async () => {
    github.getReadme.mockResolvedValue(null);

    const result = await service.generate('project-1', 'user-1', ['docs/plan.md']);

    expect(result.readme).toBeNull();
    expect(result.documents).toHaveLength(1);
  });

  it('README도 읽을 문서도 없으면 AI 호출 제한을 쓰지 않고 400', async () => {
    github.getReadme.mockResolvedValue(null);
    github.getRepositoryTextFile.mockRejectedValue(new GithubTextFileError('TOO_LARGE', 'big.md'));

    const error = await service.generate('project-1', 'user-1', ['big.md']).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({ errorCode: ErrorCode.VALIDATION_ERROR });
    expect(limiter.consume).not.toHaveBeenCalled();
    expect(ai.generateProjectDescriptionDraft).not.toHaveBeenCalled();
  });

  it('연동 저장소가 없거나 멤버가 아니면 getRepositoryContext의 오류를 그대로 던지고 AI를 부르지 않는다', async () => {
    const notFound = new NotFoundException({ errorCode: ErrorCode.NOT_FOUND, message: '연동 저장소 없음' });
    github.getRepositoryContext.mockRejectedValue(notFound);

    await expect(service.generate('project-1', 'user-1')).rejects.toBe(notFound);
    expect(limiter.consume).not.toHaveBeenCalled();
  });

  it('문서 조회 중 저장소 전체 문제(GitHub 오류)는 건너뛰지 않고 그대로 던진다', async () => {
    const githubError = new HttpException({ errorCode: ErrorCode.GITHUB_API_ERROR, message: 'x' }, 502);
    github.getRepositoryTextFile.mockRejectedValue(githubError);

    await expect(service.generate('project-1', 'user-1', ['docs/plan.md'])).rejects.toBe(githubError);
    expect(limiter.consume).not.toHaveBeenCalled();
  });

  it('AI 호출 제한을 넘으면 429를 그대로 던지고 AI를 부르지 않는다', async () => {
    limiter.consume.mockImplementation(() => {
      throw new HttpException({ errorCode: ErrorCode.AI_RATE_LIMIT_EXCEEDED }, HttpStatus.TOO_MANY_REQUESTS);
    });

    await expect(service.generate('project-1', 'user-1')).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });
    expect(ai.generateProjectDescriptionDraft).not.toHaveBeenCalled();
  });
});
