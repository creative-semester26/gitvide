import { readFileSync } from 'fs';
import { resolve } from 'path';
import { TaskStatus } from '@prisma/client';
import * as ts from 'typescript';
import { calculateProjectProgress, ProgressTaskInput } from './progress.calculator';

/**
 * 프론트 frontend/src/lib/task-tree.ts의 calcProgress·countLeafStatuses·calcTaskProgressRates와
 * 백엔드 calculateProjectProgress가 같은 Task 데이터에서 같은 값을 내는지 비교한다.
 * 프론트 파일은 고치지 않고 원본 소스를 그대로 트랜스파일해 불러온다.
 */

type FlatTask = ProgressTaskInput & Record<string, unknown>;
type TreeTask = FlatTask & { children: TreeTask[] };
interface FrontendTaskTree {
  buildTaskTree(tasks: FlatTask[]): TreeTask[];
  calcProgress(tree: TreeTask[]): number;
  countLeafStatuses(tree: TreeTask[]): Record<TaskStatus, number>;
  calcTaskProgressRates(tree: TreeTask[]): Array<{ taskId: string; progressRate: number }>;
}

const FRONTEND_TASK_TREE = resolve(__dirname, '../../../frontend/src/lib/task-tree.ts');

function loadFrontendTaskTree(): FrontendTaskTree {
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

const frontend = loadFrontendTaskTree();

const STATUSES = [TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS, TaskStatus.DONE];

const task = (id: string, parentId: string | null, status: TaskStatus): FlatTask => ({
  id,
  projectId: 'p1',
  parentId,
  title: id,
  status,
  progressRate: 0,
  assignee: null,
});

/** 같은 시드면 같은 트리를 만드는 난수(mulberry32). 실패 시 시드로 재현한다. */
function seededRandom(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 최대 5단계(서버 제한)까지 무작위 트리를 생성 순서(부모 먼저)대로 만든다. */
function randomTasks(seed: number): FlatTask[] {
  const random = seededRandom(seed);
  const count = Math.floor(random() * 40);
  const tasks: FlatTask[] = [];
  const depthById = new Map<string, number>();
  for (let i = 0; i < count; i += 1) {
    const candidates = tasks.filter((t) => depthById.get(t.id)! < 5);
    const parent = candidates.length > 0 && random() < 0.7 ? candidates[Math.floor(random() * candidates.length)] : null;
    const id = `t${i}`;
    depthById.set(id, parent ? depthById.get(parent.id)! + 1 : 1);
    tasks.push(task(id, parent?.id ?? null, STATUSES[Math.floor(random() * STATUSES.length)]));
  }
  return tasks;
}

function expectSameResult(tasks: FlatTask[]) {
  const tree = frontend.buildTaskTree(tasks);
  const backend = calculateProjectProgress(tasks);
  const counts = frontend.countLeafStatuses(tree);

  expect(backend.projectProgress).toBe(frontend.calcProgress(tree));
  expect(backend.leafCounts).toEqual({
    total: counts.NOT_STARTED + counts.IN_PROGRESS + counts.DONE,
    notStarted: counts.NOT_STARTED,
    inProgress: counts.IN_PROGRESS,
    done: counts.DONE,
  });
  expect(backend.tasks.map(({ taskId, progressRate }) => ({ taskId, progressRate }))).toEqual(
    frontend.calcTaskProgressRates(tree),
  );
}

describe('프론트 task-tree.ts와 같은 결과', () => {
  it.each<[string, FlatTask[]]>([
    ['Task 0개', []],
    ['전체 미시작', [task('a', null, 'NOT_STARTED'), task('b', null, 'NOT_STARTED')]],
    ['전체 완료', [task('p', null, 'DONE'), task('c1', 'p', 'DONE'), task('c2', 'p', 'DONE')]],
    [
      '프론트 task-tree.test.ts 집계 데이터 (67%)',
      [
        task('t1', null, 'DONE'),
        task('t1-1', 't1', 'DONE'),
        task('t1-2', 't1', 'NOT_STARTED'),
        task('t2', null, 'IN_PROGRESS'),
        task('t2-1', 't2', 'DONE'),
      ],
    ],
    [
      '진행 중 포함 · 5단계 중첩',
      [
        task('a', null, 'IN_PROGRESS'),
        task('b', 'a', 'IN_PROGRESS'),
        task('c', 'b', 'IN_PROGRESS'),
        task('d', 'c', 'IN_PROGRESS'),
        task('e', 'd', 'DONE'),
        task('e2', 'd', 'IN_PROGRESS'),
        task('x', null, 'NOT_STARTED'),
      ],
    ],
    ['부모가 없는 Task', [task('orphan', 'missing', 'DONE'), task('y', null, 'NOT_STARTED')]],
    ['반올림 12.5% → 13', Array.from({ length: 8 }, (_, i) => task(`t${i}`, null, i === 0 ? 'DONE' : 'NOT_STARTED'))],
    ['반올림 99.5% → 100', Array.from({ length: 200 }, (_, i) => task(`t${i}`, null, i === 0 ? 'NOT_STARTED' : 'DONE'))],
  ])('%s', (_label, tasks) => {
    expectSameResult(tasks);
  });

  it('무작위 트리 500개에서 모두 같다', () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      const tasks = randomTasks(seed);
      try {
        expectSameResult(tasks);
      } catch (error) {
        throw new Error(`seed ${seed}에서 다름: ${(error as Error).message}`);
      }
    }
  });
});
