import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { calculateProjectProgress, ProjectProgressResult } from './progress.calculator';
import { findStalledTasks, linkActivityAt, STALLED_AFTER_DAYS, StalledTask } from '../discord/stalled-tasks';

/** GET /projects/:projectId/stalled-tasks 응답 */
export interface StalledTasksResult {
  /** 연결이 있는 Task를 정체로 보는 일수(지금은 3) */
  stalledAfterDays: number;
  /** 오래 멈춘 것부터 */
  tasks: StalledTask[];
}

/**
 * 프로젝트 진행률 계산. Dashboard API(7주차 세 번째 기능)가 이 서비스를 불러 쓴다.
 * 계산 규칙은 progress.calculator.ts에 있고, 여기서는 권한 확인과 Task 조회만 한다.
 * 읽기만 하며 Task.status·Task.progressRate·GithubLink를 바꾸지 않는다.
 */
@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccess: ProjectAccessService,
  ) {}

  async getProjectProgress(projectId: string, userId: string): Promise<ProjectProgressResult> {
    await this.projectAccess.requireMember(projectId, userId);

    const tasks = await this.prisma.task.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, parentId: true, status: true },
    });
    return calculateProjectProgress(tasks);
  }

  /**
   * Dashboard 정체 Task. Discord 일일 요약(discord.service.ts buildContent)과 같은 조회·판정을 써서
   * 화면과 요약의 결과가 같다. 읽기만 한다.
   */
  async getStalledTasks(projectId: string, userId: string, now = new Date()): Promise<StalledTasksResult> {
    await this.projectAccess.requireMember(projectId, userId);

    const tasks = await this.prisma.task.findMany({
      where: { projectId },
      select: {
        id: true,
        parentId: true,
        title: true,
        status: true,
        updatedAt: true,
        githubLinks: { select: { createdAt: true, githubUpdatedAt: true } },
      },
    });
    return {
      stalledAfterDays: STALLED_AFTER_DAYS,
      tasks: findStalledTasks(
        tasks.map(({ githubLinks, ...task }) => ({ ...task, linkUpdatedAts: githubLinks.map(linkActivityAt) })),
        now,
      ),
    };
  }
}
