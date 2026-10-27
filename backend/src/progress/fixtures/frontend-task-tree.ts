import { readFileSync } from 'fs';
import { resolve } from 'path';
import { TaskStatus } from '@prisma/client';
import * as ts from 'typescript';
import { ProgressTaskInput } from '../progress.calculator';

/**
 * 프론트 frontend/src/lib/task-tree.ts 원본을 테스트에서 불러온다. 프론트 파일은 고치지 않고
 * 그대로 트랜스파일해 쓰므로, 프론트 계산 규칙이 바뀌면 비교 테스트가 바로 실패한다.
 */

export type FlatTask = ProgressTaskInput & Record<string, unknown>;
export type TreeTask = FlatTask & { children: TreeTask[] };
export interface FrontendTaskTree {
  buildTaskTree(tasks: FlatTask[]): TreeTask[];
  calcProgress(tree: TreeTask[]): number;
  countLeafStatuses(tree: TreeTask[]): Record<TaskStatus, number>;
  calcTaskProgressRates(tree: TreeTask[]): Array<{ taskId: string; progressRate: number }>;
}

const FRONTEND_TASK_TREE = resolve(__dirname, '../../../../frontend/src/lib/task-tree.ts');

export function loadFrontendTaskTree(): FrontendTaskTree {
  const { outputText } = ts.transpileModule(readFileSync(FRONTEND_TASK_TREE, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
  });
  // 진행률 함수가 쓰지 않는 값 import(@/lib/domains/task의 상태 전이 표)는 빈 값으로 대신한다.
  const fakeRequire = (name: string) => {
    if (name === '@/lib/domains/task') return { ALLOWED_STATUS_TRANSITIONS: {} };
    throw new Error(`frontend task-tree.ts가 예상하지 못한 모듈을 불러온다: ${name}`);
  };
  const module = { exports: {} as FrontendTaskTree };
  new Function('require', 'module', 'exports', outputText)(fakeRequire, module, module.exports);
  return module.exports;
}

/**
 * 프론트 목 API GET /api/projects/:id/progress 응답(frontend/src/mocks/db.ts의 db.projects.progress)을
 * 같은 식으로 만든다. 목 DB 모듈은 화면용 목 데이터까지 끌고 와서 직접 불러오지 않는다.
 */
export function frontendMockProgress(frontend: FrontendTaskTree, tasks: FlatTask[]) {
  const tree = frontend.buildTaskTree(tasks);
  return { projectProgress: frontend.calcProgress(tree), tasks: frontend.calcTaskProgressRates(tree) };
}
