import { Injectable, NotFoundException } from '@nestjs/common';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import { TaskIssueAiDraft } from '../ai/task-issue-ai-draft';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';

// Task 깊이 제한(5단계)보다 넉넉하게 잡아, 데이터가 깨져 순환이 있어도 멈추게 한다(task-issues와 같은 값)
const MAX_ANCESTOR_LOOKUPS = 10;

/**
 * Task에서 AI로 GitHub Issue 초안 만들기 (11회차 팀원 B).
 * 1. Task 확인 (없으면 404 TASK_NOT_FOUND)
 * 2. 프로젝트 멤버·연동 저장소·요청자 GitHub 토큰 확인 (GithubService.getRepositoryContext)
 *    Issue를 만들려면 어차피 연동 저장소가 있어야 하므로 POST /tasks/:taskId/github-issues와 같은 조건이다.
 * 3. 상위·하위 Task 제목, 프로젝트 이름·설명을 읽고 README를 조회한다(README가 없으면 null로 진행)
 * 4. AI 호출 제한(AiRateLimiterService)을 소비한 뒤 AiService.generateTaskIssueDraft 호출
 * 5. 초안을 그대로 돌려준다.
 *
 * 읽기만 한다: DB에 쓰지 않고 GitHub Issue도 만들지 않는다. 실제 생성은 팀원 A의 POST /tasks/:taskId/github-issues가 한다.
 * 조회·확인을 AI 호출 제한보다 먼저 하므로 그 단계에서 실패한 요청은 호출 횟수를 쓰지 않는다.
 */
@Injectable()
export class TaskIssueAiDraftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubService,
    private readonly ai: AiService,
    private readonly aiRateLimiter: AiRateLimiterService,
  ) {}

  async generate(taskId: string, userId: string): Promise<TaskIssueAiDraft> {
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

    const context = await this.github.getRepositoryContext(task.projectId, userId);

    const [ancestorTitles, children, project, readme] = await Promise.all([
      this.findAncestorTitles(task.parentId),
      this.prisma.task.findMany({
        where: { parentId: task.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { title: true },
      }),
      this.prisma.project.findUnique({
        where: { id: task.projectId },
        select: { name: true, description: true },
      }),
      this.github.getReadme(context),
    ]);
    // getRepositoryContext 통과 직후 삭제된 경우
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    this.aiRateLimiter.consume(userId);

    return this.ai.generateTaskIssueDraft({
      taskId: task.id,
      title: task.title,
      ancestorTitles,
      childTitles: children.map((child) => child.title),
      projectName: project.name,
      projectDescription: project.description,
      readme: readme ? { path: readme.path, content: readme.content } : null,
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
}
