import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService, TaskTree } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from '../tasks/tasks.service';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aiService: AiService,
    private readonly tasksService: TasksService,
    private readonly aiRateLimiter: AiRateLimiterService,
  ) {}

  /**
   * 프로젝트 설명으로 AI Task Tree를 생성하고, 생성된 Task Tree를 해당 프로젝트의
   * 실제 Task row로 저장한다 (parentId 기반 재귀 구조). 기존 Task는 건드리지 않고
   * 새 Task를 추가하는 방식이다 — 이 엔드포인트가 프로젝트의 Task를 지운다는 근거가
   * 기존 코드/기획서 어디에도 없기 때문이다.
   *
   * 응답은 기존과 동일하게 TaskTree를 그대로 반환해 프론트 호환성을 유지한다.
   */
  async generateTaskTree(projectId: string, description: string, userId: string): Promise<TaskTree> {
    if (!description?.trim()) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '프로젝트 설명을 입력해 주세요.',
      });
    }

    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    // 실제 OpenAI 호출 직전에 소비해야 한다 (검증 실패로 호출도 안 하는 요청까지 카운트하지 않기 위해).
    this.aiRateLimiter.consume(userId);

    const taskTree = await this.aiService.generateTaskTree(description);

    await this.tasksService.createTaskTree(projectId, taskTree.tasks);

    return taskTree;
  }
}
