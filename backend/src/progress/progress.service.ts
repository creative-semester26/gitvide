import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { calculateProjectProgress, ProjectProgressResult } from './progress.calculator';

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
}
