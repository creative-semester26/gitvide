import { GithubLinkState, TaskStatus } from '@prisma/client';
import { calculateProjectProgress, ProgressTaskInput, toProgressRate } from './progress.calculator';

const { NOT_STARTED, IN_PROGRESS, DONE } = TaskStatus;

const task = (id: string, parentId: string | null, status: TaskStatus = NOT_STARTED): ProgressTaskInput => ({
  id,
  parentId,
  status,
});

/** taskId → progressRate 표. 결과 배열 순서와 상관없이 값만 볼 때 쓴다. */
const ratesOf = (tasks: ProgressTaskInput[]) =>
  Object.fromEntries(calculateProjectProgress(tasks).tasks.map((t) => [t.taskId, t.progressRate]));

describe('calculateProjectProgress', () => {
  describe('기본 경우', () => {
    it('Task가 0개면 0%이고 리프도 0개다', () => {
      expect(calculateProjectProgress([])).toEqual({
        projectProgress: 0,
        leafCounts: { total: 0, notStarted: 0, inProgress: 0, done: 0 },
        tasks: [],
      });
    });

    it('전체 미시작이면 0%', () => {
      const result = calculateProjectProgress([task('a', null), task('b', null), task('c', null)]);
      expect(result.projectProgress).toBe(0);
      expect(result.leafCounts).toEqual({ total: 3, notStarted: 3, inProgress: 0, done: 0 });
    });

    it('전체 완료면 100%', () => {
      const result = calculateProjectProgress([
        task('p', null, DONE),
        task('p-1', 'p', DONE),
        task('p-2', 'p', DONE),
      ]);
      expect(result.projectProgress).toBe(100);
      expect(result.leafCounts).toEqual({ total: 2, notStarted: 0, inProgress: 0, done: 2 });
    });

    it('일부 완료면 완료 리프 비율이다', () => {
      const result = calculateProjectProgress([
        task('a', null, DONE),
        task('b', null, NOT_STARTED),
        task('c', null, DONE),
        task('d', null, NOT_STARTED),
      ]);
      expect(result.projectProgress).toBe(50);
    });

    it('진행 중 Task는 미완료로 센다 (부분 가중치 없음)', () => {
      const result = calculateProjectProgress([
        task('a', null, IN_PROGRESS),
        task('b', null, IN_PROGRESS),
        task('c', null, DONE),
        task('d', null, NOT_STARTED),
      ]);
      expect(result.leafCounts).toEqual({ total: 4, notStarted: 1, inProgress: 2, done: 1 });
      expect(result.projectProgress).toBe(25);
    });

    it('모두 진행 중이면 0%', () => {
      expect(calculateProjectProgress([task('a', null, IN_PROGRESS)]).projectProgress).toBe(0);
    });
  });

  describe('부모·자식 Task (리프만 집계)', () => {
    it('부모 상태와 상관없이 리프만 센다 — 프론트 task-tree.test.ts와 같은 데이터', () => {
      const result = calculateProjectProgress([
        task('t1', null, DONE),
        task('t1-1', 't1', DONE),
        task('t1-2', 't1', NOT_STARTED),
        task('t2', null, IN_PROGRESS),
        task('t2-1', 't2', DONE),
      ]);
      expect(result.leafCounts).toEqual({ total: 3, notStarted: 1, inProgress: 0, done: 2 });
      expect(result.projectProgress).toBe(67);
    });

    it('DONE 부모를 따로 세지 않는다 (부모를 세면 3/4=75%가 되어 중복 집계)', () => {
      const result = calculateProjectProgress([
        task('p', null, DONE),
        task('c1', 'p', DONE),
        task('c2', 'p', DONE),
        task('x', null, NOT_STARTED),
      ]);
      expect(result.leafCounts.total).toBe(3);
      expect(result.projectProgress).toBe(67);
    });

    it('NOT_STARTED 부모라도 하위 리프가 완료면 그 부모는 100%다', () => {
      expect(ratesOf([task('p', null, NOT_STARTED), task('c', 'p', DONE)])).toEqual({ p: 100, c: 100 });
    });

    it('DONE 리프는 100, 미완료 리프는 0, 상위는 하위 리프 비율', () => {
      const result = calculateProjectProgress([
        task('t1', null, IN_PROGRESS),
        task('t1-1', 't1', DONE),
        task('t1-2', 't1', NOT_STARTED),
        task('t2', null, DONE),
      ]);
      expect(result.tasks).toEqual([
        { taskId: 't1', parentId: null, isLeaf: false, leafCount: 2, doneLeafCount: 1, progressRate: 50 },
        { taskId: 't1-1', parentId: 't1', isLeaf: true, leafCount: 1, doneLeafCount: 1, progressRate: 100 },
        { taskId: 't1-2', parentId: 't1', isLeaf: true, leafCount: 1, doneLeafCount: 0, progressRate: 0 },
        { taskId: 't2', parentId: null, isLeaf: true, leafCount: 1, doneLeafCount: 1, progressRate: 100 },
      ]);
    });
  });

  describe('여러 단계로 중첩된 Task Tree', () => {
    // a ─┬ a1 ─┬ a1x ─ a1x-i (DONE)
    //    │     └ a1y (NOT_STARTED)
    //    └ a2 (DONE)
    // b ─ b1 ─ b2 ─ b3 ─ b4 (5단계, IN_PROGRESS)
    const tree = [
      task('a', null, IN_PROGRESS),
      task('a1', 'a', IN_PROGRESS),
      task('a1x', 'a1', IN_PROGRESS),
      task('a1x-i', 'a1x', DONE),
      task('a1y', 'a1', NOT_STARTED),
      task('a2', 'a', DONE),
      task('b', null, IN_PROGRESS),
      task('b1', 'b', IN_PROGRESS),
      task('b2', 'b1', IN_PROGRESS),
      task('b3', 'b2', IN_PROGRESS),
      task('b4', 'b3', IN_PROGRESS),
    ];

    it('가장 깊은 Task만 리프로 센다', () => {
      const result = calculateProjectProgress(tree);
      expect(result.tasks.filter((t) => t.isLeaf).map((t) => t.taskId)).toEqual(['a1x-i', 'a1y', 'a2', 'b4']);
      expect(result.leafCounts).toEqual({ total: 4, notStarted: 1, inProgress: 1, done: 2 });
      expect(result.projectProgress).toBe(50);
    });

    it('상위 Task 진행률은 바로 아래 자식 평균이 아니라 하위 리프 전체 기준이다', () => {
      // a의 리프는 a1x-i(DONE)·a1y·a2(DONE) 3개 → 67. 자식 평균((50+100)/2=75)이 아니다.
      expect(ratesOf(tree)).toMatchObject({ a: 67, a1: 50, a1x: 100, b: 0, b3: 0 });
    });

    it('결과는 트리 순서(부모 → 자식, 형제는 입력 순서)다', () => {
      const shuffled = [tree[10], tree[3], tree[0], tree[5], tree[1], tree[6], tree[2], tree[9], tree[4], tree[7], tree[8]];
      const ids = calculateProjectProgress(shuffled).tasks.map((t) => t.taskId);
      // 루트는 입력에서 먼저 나온 a가 앞, a의 자식은 입력 순서(a2 → a1)
      expect(ids).toEqual(['a', 'a2', 'a1', 'a1x', 'a1x-i', 'a1y', 'b', 'b1', 'b2', 'b3', 'b4']);
    });

    it('입력 순서가 달라도 진행률 값은 같다', () => {
      const reversed = [...tree].reverse();
      expect(calculateProjectProgress(reversed).projectProgress).toBe(50);
      expect(ratesOf(reversed)).toEqual(ratesOf(tree));
    });
  });

  describe('GitHub 매핑과 Task 상태', () => {
    type WithLinks = ProgressTaskInput & { githubLinks: Array<{ state: GithubLinkState }> };
    const linked = (t: ProgressTaskInput, ...states: GithubLinkState[]): WithLinks => ({
      ...t,
      githubLinks: states.map((state) => ({ state })),
    });

    it('완료 판정은 Task 상태만 본다 — MERGED·CLOSED가 매핑돼도 NOT_STARTED면 미완료', () => {
      const result = calculateProjectProgress([
        linked(task('merged-but-not-started', null, NOT_STARTED), GithubLinkState.MERGED),
        linked(task('closed-but-in-progress', null, IN_PROGRESS), GithubLinkState.CLOSED),
        linked(task('open-but-done', null, DONE), GithubLinkState.OPEN),
        task('unlinked-done', null, DONE),
      ]);
      expect(result.leafCounts).toEqual({ total: 4, notStarted: 1, inProgress: 1, done: 2 });
      expect(result.projectProgress).toBe(50);
    });

    it('매핑 유무·개수와 상관없이 같은 Task 상태면 같은 결과다', () => {
      const plain = [task('p', null, IN_PROGRESS), task('c1', 'p', DONE), task('c2', 'p', NOT_STARTED)];
      const withLinks = [
        linked(plain[0], GithubLinkState.OPEN),
        linked(plain[1], GithubLinkState.OPEN, GithubLinkState.CLOSED, GithubLinkState.MERGED),
        linked(plain[2], GithubLinkState.MERGED, GithubLinkState.MERGED),
      ];
      expect(calculateProjectProgress(withLinks)).toEqual(calculateProjectProgress(plain));
    });
  });

  describe('반올림·경계값', () => {
    it.each([
      [0, 3, 0],
      [1, 3, 33], // 33.33…
      [2, 3, 67], // 66.66…
      [1, 8, 13], // 12.5 → 올림
      [3, 8, 38], // 37.5 → 올림
      [5, 8, 63], // 62.5 → 올림
      [1, 200, 1], // 0.5 → 1
      [1, 201, 0], // 0.497…
      [199, 200, 100], // 99.5 → 100
      [200, 201, 100], // 99.50… → 100
      [399, 401, 100], // 99.50… → 100
      [397, 400, 99], // 99.25
      [3, 3, 100],
      [0, 0, 0],
    ])('%i / %i → %i', (done, total, expected) => {
      expect(toProgressRate(done, total)).toBe(expected);
    });

    it('완료가 1건이라도 남아 있으면 반올림으로 100%가 될 수 있다 (프론트와 같은 규칙)', () => {
      const tasks = Array.from({ length: 200 }, (_, i) => task(`t${i}`, null, i === 0 ? NOT_STARTED : DONE));
      expect(calculateProjectProgress(tasks).projectProgress).toBe(100);
    });

    it('결과는 항상 0~100 정수다', () => {
      for (let total = 1; total <= 50; total += 1) {
        for (let done = 0; done <= total; done += 1) {
          const rate = toProgressRate(done, total);
          expect(Number.isInteger(rate)).toBe(true);
          expect(rate).toBeGreaterThanOrEqual(0);
          expect(rate).toBeLessThanOrEqual(100);
        }
      }
    });
  });

  describe('비정상 데이터', () => {
    it('부모가 목록에 없는 Task(다른 프로젝트 부모 포함)는 최상위로 보고 유실시키지 않는다', () => {
      const result = calculateProjectProgress([task('orphan', 'other-project-task', DONE), task('x', null)]);
      expect(result.tasks.map((t) => [t.taskId, t.isLeaf])).toEqual([
        ['orphan', true],
        ['x', true],
      ]);
      expect(result.projectProgress).toBe(50);
    });

    it('같은 id가 두 번 들어오면 한 번만 센다', () => {
      const result = calculateProjectProgress([task('a', null, DONE), task('a', null, DONE), task('b', null)]);
      expect(result.leafCounts.total).toBe(2);
      expect(result.tasks).toHaveLength(2);
    });

    it('순환 참조가 있어도 멈추지 않는다', () => {
      const result = calculateProjectProgress([task('a', 'b'), task('b', 'a'), task('c', null, DONE)]);
      expect(result.projectProgress).toBe(100);
    });

    it('입력 배열을 바꾸지 않는다', () => {
      const input = [task('p', null), task('c', 'p', DONE)];
      const snapshot = JSON.parse(JSON.stringify(input));
      calculateProjectProgress(input);
      expect(input).toEqual(snapshot);
    });
  });
});
