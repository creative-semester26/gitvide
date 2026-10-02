import { TaskStatus } from '@prisma/client';

export interface CreateTaskDto {
  title: string;
  /** 생략하거나 null이면 최상위 Task가 된다. */
  parentId?: string | null;
  assigneeId?: string | null;
}

export interface UpdateTaskDto {
  title?: string;
  /** null이면 최상위 Task로 옮긴다. */
  parentId?: string | null;
  /** null이면 담당자를 해제한다. */
  assigneeId?: string | null;
}

export interface UpdateTaskStatusDto {
  status: TaskStatus;
}
