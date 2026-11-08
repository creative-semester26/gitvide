import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { GithubLinkState, GithubLinkType } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { GithubIssueDto } from '../github/dto/github-issue.dto';
import { GithubService } from '../github/github.service';
import { TaskGithubLinkDto, toTaskGithubLinkDto } from '../github-link/dto/task-github-link.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import {
  buildTaskIssueDraft,
  ISSUE_BODY_MAX_LENGTH,
  ISSUE_TITLE_MAX_LENGTH,
  TaskIssueDraft,
} from './task-issue-draft';

// Task 깊이 제한(5단계)보다 넉넉하게 잡아, 데이터가 깨져 순환이 있어도 멈추게 한다
const MAX_ANCESTOR_LOOKUPS = 10;

/** POST /tasks/:taskId/github-issues 요청 본문. 생략한 값은 기본 초안으로 채운다. */
export interface CreateTaskIssueDto {
  title?: string;
  body?: string;
}

export interface CreatedTaskIssueDto {
  issue: GithubIssueDto;
  /** 만든 Issue를 이 Task에 자동으로 매핑한 결과 */
  link: TaskGithubLinkDto;
}

interface TaskRow {
  id: string;
  projectId: string;
  parentId: string | null;
  title: string;
}

/**
 * Task에서 GitHub Issue 만들기 + 자동 매핑 (10회차 팀원 A).
 * 순서: 입력 검증 → Task 확인 → 멤버·연동 저장소·GitHub 토큰 확인 → GitHub에 Issue 생성 → 매핑 저장.
 * 만든 Issue는 처음부터 OPEN 상태로 이 Task에 매핑되어 진행률·동기화 대상이 된다.
 */
@Injectable()
export class TaskIssuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccess: ProjectAccessService,
    private readonly github: GithubService,
  ) {}

  /** 화면의 미리보기·수정 단계에 채울 기본 초안. GitHub을 호출하지 않는다. */
  async preview(taskId: string, userId: string): Promise<TaskIssueDraft> {
    const task = await this.findTaskOrThrow(taskId);
    await this.projectAccess.requireMember(task.projectId, userId);
    return this.buildDraft(task);
  }

  async create(taskId: string, body: unknown, userId: string): Promise<CreatedTaskIssueDto> {
    const input = this.parseInput(body);
    const task = await this.findTaskOrThrow(taskId);
    const context = await this.github.getRepositoryContext(task.projectId, userId);

    const draft =
      input.title !== undefined && input.body !== undefined ? null : await this.buildDraft(task);
    const issue = await this.github.createIssue(context, {
      title: input.title ?? draft!.title,
      body: input.body ?? draft!.body,
    });

    // GitHub에는 이미 만들어졌으므로 저장이 실패해도 Issue는 남는다. 그때는 Issue/PR 화면에서 수동으로 매핑할 수 있다.
    const link = await this.prisma.githubLink.create({
      data: {
        projectId: task.projectId,
        taskId: task.id,
        issuePrNumber: issue.number,
        type: GithubLinkType.ISSUE,
        state: GithubLinkState.OPEN,
        lastSyncedAt: new Date(),
      },
    });
    return { issue, link: toTaskGithubLinkDto(link) };
  }

  private async buildDraft(task: TaskRow): Promise<TaskIssueDraft> {
    const [ancestorTitles, children] = await Promise.all([
      this.findAncestorTitles(task.parentId),
      this.prisma.task.findMany({
        where: { parentId: task.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { title: true },
      }),
    ]);
    return buildTaskIssueDraft({
      taskId: task.id,
      title: task.title,
      ancestorTitles,
      childTitles: children.map((child) => child.title),
    });
  }

  private async findAncestorTitles(parentId: string | null): Promise<string[]> {
    const titles: string[] = [];
    let currentId = parentId;
    while (currentId && titles.length < MAX_ANCESTOR_LOOKUPS) {
      const parent: { title: string; parentId: string | null } | null =
        await this.prisma.task.findUnique({
          where: { id: currentId },
          select: { title: true, parentId: true },
        });
      if (!parent) break;
      titles.push(parent.title);
      currentId = parent.parentId;
    }
    return titles;
  }

  private parseInput(body: unknown): { title?: string; body?: string } {
    if (body !== undefined && body !== null && (typeof body !== 'object' || Array.isArray(body))) {
      throw this.validationError('요청 형식이 올바르지 않습니다.');
    }
    const input = (body ?? {}) as Record<string, unknown>;
    return {
      title: this.optionalText(input.title, 'Issue 제목', ISSUE_TITLE_MAX_LENGTH, false),
      body: this.optionalText(input.body, 'Issue 본문', ISSUE_BODY_MAX_LENGTH, true),
    };
  }

  private optionalText(
    value: unknown,
    label: string,
    maxLength: number,
    allowEmpty: boolean,
  ): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') throw this.validationError(`${label}은(는) 문자열이어야 합니다.`);
    const trimmed = value.trim();
    if (!trimmed && !allowEmpty) throw this.validationError(`${label}을(를) 입력해 주세요.`);
    if (trimmed.length > maxLength) {
      throw this.validationError(`${label}은(는) ${maxLength}자 이하여야 합니다.`);
    }
    return trimmed;
  }

  private async findTaskOrThrow(taskId: string): Promise<TaskRow> {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, projectId: true, parentId: true, title: true },
    });
    if (!task) {
      throw new NotFoundException({
        errorCode: ErrorCode.TASK_NOT_FOUND,
        message: 'Task를 찾을 수 없습니다.',
      });
    }
    return task;
  }

  private validationError(message: string): BadRequestException {
    return new BadRequestException({ errorCode: ErrorCode.VALIDATION_ERROR, message });
  }
}
