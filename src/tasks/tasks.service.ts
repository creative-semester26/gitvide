import { BadRequestException, Injectable } from '@nestjs/common';
import { Task } from '@prisma/client';
import { TaskNode } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';

/**
 * AI가 반환하는 Task Tree는 이론상 무한히 깊어질 수 있다.
 * DB에 재귀 삽입하기 전 방어적으로 깊이를 제한한다 (4주차 기준 합리적인 값).
 */
const MAX_TASK_TREE_DEPTH = 5;

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * AI가 생성한 Task Tree를 프로젝트의 실제 Task row로 저장한다.
   * 최상위 노드는 parentId = null, 자식 노드는 방금 생성된 부모의 id를 parentId로 갖는다.
   * status/progressRate/assigneeId는 Prisma 기본값을 그대로 쓰고 AI가 지정하지 않는다.
   *
   * 트리 전체를 하나의 트랜잭션으로 묶어서, 중간에 실패하면 일부 Task만 남지 않도록 한다.
   */
  async createTaskTree(projectId: string, tasks: TaskNode[]): Promise<Task[]> {
    return this.prisma.$transaction(async (tx) => {
      const created: Task[] = [];

      const insertNode = async (node: TaskNode, parentId: string | null, depth: number) => {
        if (depth > MAX_TASK_TREE_DEPTH) {
          throw new BadRequestException({
            errorCode: ErrorCode.TASK_TREE_TOO_DEEP,
            message: `Task Tree 깊이가 최대 ${MAX_TASK_TREE_DEPTH}단계를 초과했습니다.`,
          });
        }

        const task = await tx.task.create({
          data: {
            projectId,
            parentId,
            title: node.title,
          },
        });
        created.push(task);

        for (const child of node.children) {
          await insertNode(child, task.id, depth + 1);
        }
      };

      for (const node of tasks) {
        await insertNode(node, null, 1);
      }

      return created;
    });
  }
}
