import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { GithubLink, GithubLinkState, GithubLinkType } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';

export interface CreateGithubLinkInput {
  projectId: string;
  /** 생략하면 특정 Task에 묶이지 않은 프로젝트 단위 Issue/PR 매핑이 된다. */
  taskId?: string | null;
  issuePrNumber: number;
  type: GithubLinkType;
  state: GithubLinkState;
}

@Injectable()
export class GithubLinkService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Task(또는 프로젝트) ↔ GitHub Issue/PR 매핑을 저장한다.
   * 실제 GitHub 조회/동기화는 이 단계에서 하지 않으므로 lastSyncedAt은 비워 둔다.
   *
   * 중복 매핑(같은 번호를 여러 번 연결)은 스키마에 유니크 제약이 없어 정책이 정해지지 않았으므로
   * 여기서도 막지 않는다.
   */
  async createLink(input: CreateGithubLinkInput): Promise<GithubLink> {
    const { projectId, issuePrNumber, type, state } = input;
    const taskId = input.taskId ?? null;

    // DB 조회 전에 입력값부터 거른다 (잘못된 요청으로 쿼리를 날리지 않기 위해).
    if (!Number.isInteger(issuePrNumber) || issuePrNumber <= 0) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: 'Issue/PR 번호는 양의 정수여야 합니다.',
      });
    }

    // 아직 DTO 검증 계층이 없으므로 Prisma enum 값인지 서비스에서 확인한다.
    if (!Object.values(GithubLinkType).includes(type)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '지원하지 않는 GitHub 연결 유형입니다.',
      });
    }

    if (!Object.values(GithubLinkState).includes(state)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '지원하지 않는 GitHub 연결 상태입니다.',
      });
    }

    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    if (taskId) {
      const task = await this.prisma.task.findUnique({ where: { id: taskId } });
      if (!task) {
        throw new NotFoundException({
          errorCode: ErrorCode.TASK_NOT_FOUND,
          message: 'Task를 찾을 수 없습니다.',
        });
      }

      // 다른 프로젝트의 Task에 Issue/PR이 매핑되면 진행률이 엉뚱한 프로젝트에 반영된다.
      if (task.projectId !== projectId) {
        throw new BadRequestException({
          errorCode: ErrorCode.VALIDATION_ERROR,
          message: '해당 프로젝트에 속한 Task가 아닙니다.',
        });
      }
    }

    return this.prisma.githubLink.create({
      data: { projectId, taskId, issuePrNumber, type, state },
    });
  }

  /**
   * 프로젝트에 저장된 Issue/PR 매핑 목록을 돌려준다. DB에 저장된 값을 그대로 읽을 뿐
   * GitHub 상태를 새로 조회하지 않는다. 매핑이 없으면 빈 배열을 반환한다.
   */
  async findLinksByProject(projectId: string): Promise<GithubLink[]> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    return this.prisma.githubLink.findMany({ where: { projectId } });
  }

  /**
   * 특정 Task에 연결된 Issue/PR 매핑 목록을 돌려준다. createLink()와 같은 기준으로
   * Project/Task 존재 여부와 소속을 검증한 뒤 DB에 저장된 값만 읽는다.
   */
  async findLinksByTask(projectId: string, taskId: string): Promise<GithubLink[]> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) {
      throw new NotFoundException({
        errorCode: ErrorCode.TASK_NOT_FOUND,
        message: 'Task를 찾을 수 없습니다.',
      });
    }

    if (task.projectId !== projectId) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '해당 프로젝트에 속한 Task가 아닙니다.',
      });
    }

    return this.prisma.githubLink.findMany({ where: { projectId, taskId } });
  }
}
