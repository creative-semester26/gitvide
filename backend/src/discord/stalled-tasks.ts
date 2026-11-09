import { TaskStatus } from '@prisma/client';

/**
 * Discord 일일 요약에 쓰는 정체 Task 판정 (11회차 팀원 A).
 *
 * ⚠ 임시 기준이다. 정체 판정 기준은 팀원 B의 9회차 항목("정체 Task 판정 기준 정의")이고 아직 정해지지 않았다.
 * B가 기준을 정하면 이 함수만 바꾸거나 B의 구현으로 교체한다. 그 전까지는 PRD 설명을 그대로 옮긴다:
 * "진행 중인데 연결된 Issue/PR이 아예 없거나, N일 동안 업데이트되지 않은 Task".
 * - 리프 Task만 본다(상위 Task는 하위의 묶음이라 진행률 규칙과 같게 세지 않는다).
 * - "업데이트"는 Task 자체의 updatedAt(상태·제목·담당자 변경)과 연결 항목의 마지막 동기화 상태 변경 중 늦은 쪽이다.
 */
export const STALLED_AFTER_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface StalledTaskInput {
  id: string;
  parentId: string | null;
  title: string;
  status: TaskStatus;
  updatedAt: Date;
  /** 연결된 Issue/PR의 updatedAt(동기화로 상태가 바뀌면 갱신된다) */
  linkUpdatedAts: Date[];
}

export type StalledReason = 'NO_LINK' | 'NO_RECENT_UPDATE';

export interface StalledTask {
  id: string;
  title: string;
  reason: StalledReason;
  /** 마지막 업데이트 이후 지난 일수 (내림) */
  idleDays: number;
}

export function findStalledTasks(tasks: readonly StalledTaskInput[], now: Date): StalledTask[] {
  const parentIds = new Set(tasks.map((task) => task.parentId).filter(Boolean));
  const stalled: StalledTask[] = [];

  for (const task of tasks) {
    if (task.status !== TaskStatus.IN_PROGRESS || parentIds.has(task.id)) continue;

    const lastUpdate = Math.max(task.updatedAt.getTime(), ...task.linkUpdatedAts.map((d) => d.getTime()));
    const idleDays = Math.floor((now.getTime() - lastUpdate) / DAY_MS);

    if (task.linkUpdatedAts.length === 0) {
      stalled.push({ id: task.id, title: task.title, reason: 'NO_LINK', idleDays });
    } else if (idleDays >= STALLED_AFTER_DAYS) {
      stalled.push({ id: task.id, title: task.title, reason: 'NO_RECENT_UPDATE', idleDays });
    }
  }

  // 오래 멈춘 것부터
  return stalled.sort((a, b) => b.idleDays - a.idleDays);
}
