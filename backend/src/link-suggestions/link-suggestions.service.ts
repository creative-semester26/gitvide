import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { GithubLinkType, LinkSuggestionStatus, Prisma } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { TaskGithubLinkDto, toTaskGithubLinkDto } from '../github-link/dto/task-github-link.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { LinkSuggestionDto, toLinkSuggestionDto } from './link-suggestion.dto';

/**
 * 매핑 자동 추천 (팀원 A, 11회차). 동기화가 PR 본문·브랜치의 Task 표기를 찾아 저장한 추천을
 * 팀원이 확인해 매핑으로 만들거나(accept) 무시한다(dismiss).
 * 조회·수락·무시는 프로젝트 멤버 누구나 할 수 있다(수동 매핑 등록과 같은 권한).
 */
@Injectable()
export class LinkSuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccess: ProjectAccessService,
  ) {}

  /** 확인을 기다리는 추천. 그 사이 손으로 매핑된 PR은 빼고, 먼저 만들어진 것부터 준다. */
  async list(projectId: string, userId: string): Promise<LinkSuggestionDto[]> {
    await this.projectAccess.requireMember(projectId, userId);

    const [rows, links] = await Promise.all([
      this.prisma.linkSuggestion.findMany({
        where: { projectId, status: LinkSuggestionStatus.PENDING },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { task: { select: { title: true } } },
      }),
      this.prisma.githubLink.findMany({
        where: { projectId, type: GithubLinkType.PR },
        select: { issuePrNumber: true },
      }),
    ]);
    const linked = new Set(links.map((link) => link.issuePrNumber));
    return rows.filter((row) => !linked.has(row.issuePrNumber)).map(toLinkSuggestionDto);
  }

  /**
   * 추천을 매핑으로 만든다. 상태는 동기화 때 본 값을 쓰고, 다음 동기화가 최신 값으로 고친다.
   * 같은 PR이 그 사이 수동으로 매핑됐으면 409(LINK_ALREADY_EXISTS)이고 추천은 목록에서 빠진다.
   */
  async accept(projectId: string, suggestionId: string, userId: string): Promise<TaskGithubLinkDto> {
    await this.projectAccess.requireMember(projectId, userId);

    let result: { link: Awaited<ReturnType<PrismaService['githubLink']['create']>> } | 'conflict';
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          const suggestion = await tx.linkSuggestion.findFirst({
            where: { id: suggestionId, projectId, status: LinkSuggestionStatus.PENDING },
          });
          if (!suggestion) throw this.suggestionNotFound();

          const existing = await tx.githubLink.findFirst({
            where: { projectId, type: GithubLinkType.PR, issuePrNumber: suggestion.issuePrNumber },
            select: { id: true },
          });
          if (existing) {
            // 이미 매핑된 PR의 추천은 의미가 없으니 목록에서 뺀다
            await tx.linkSuggestion.update({
              where: { id: suggestion.id },
              data: { status: LinkSuggestionStatus.DISMISSED },
            });
            return 'conflict' as const;
          }

          const link = await tx.githubLink.create({
            data: {
              projectId,
              taskId: suggestion.taskId,
              issuePrNumber: suggestion.issuePrNumber,
              type: GithubLinkType.PR,
              state: suggestion.githubState,
              lastSyncedAt: suggestion.updatedAt,
            },
          });
          await tx.linkSuggestion.update({
            where: { id: suggestion.id },
            data: { status: LinkSuggestionStatus.ACCEPTED },
          });
          return { link };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      // 수락과 수동 등록이 동시에 겹치면 직렬화 충돌(P2034)이 난다. 먼저 끝난 쪽이 이긴 것이므로 409로 안내한다.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw this.alreadyLinked('다른 요청이 같은 PR을 처리했습니다. 목록을 새로고침해 주세요.');
      }
      throw error;
    }

    if (result === 'conflict') {
      throw this.alreadyLinked('이미 다른 Task에 매핑된 PR입니다. 추천은 목록에서 뺐습니다.');
    }
    return toTaskGithubLinkDto(result.link);
  }

  /** 추천을 무시한다. 같은 PR은 동기화가 다시 추천하지 않는다. */
  async dismiss(projectId: string, suggestionId: string, userId: string): Promise<null> {
    await this.projectAccess.requireMember(projectId, userId);

    const { count } = await this.prisma.linkSuggestion.updateMany({
      where: { id: suggestionId, projectId, status: LinkSuggestionStatus.PENDING },
      data: { status: LinkSuggestionStatus.DISMISSED },
    });
    if (count === 0) throw this.suggestionNotFound();
    return null;
  }

  private suggestionNotFound() {
    return new NotFoundException({
      errorCode: ErrorCode.NOT_FOUND,
      message: '추천을 찾을 수 없습니다. 이미 처리됐을 수 있습니다.',
    });
  }

  private alreadyLinked(message: string) {
    return new ConflictException({ errorCode: ErrorCode.LINK_ALREADY_EXISTS, message });
  }
}
