import { TaskStatus } from '@prisma/client';
import { findStalledTasks, linkActivityAt, STALLED_AFTER_DAYS, StalledTaskInput } from './stalled-tasks';

/**
 * 정체 판정 기준의 경계 조건과 연결 항목 활동 시각(11회차 B, backend/docs/stalled-task-criteria.md).
 * 기본 동작(대상·사유·정렬)은 discord.spec.ts의 기존 테스트가 확인한다.
 */
const NOW = new Date('2026-11-15T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const task = (overrides: Partial<StalledTaskInput> = {}): StalledTaskInput => ({
  id: 't',
  parentId: null,
  title: 't',
  status: TaskStatus.IN_PROGRESS,
  updatedAt: ago(10 * DAY),
  linkUpdatedAts: [],
  ...overrides,
});

describe('findStalledTasks 경계 조건 (기존 기준 유지)', () => {
  it('임계값은 3일이다', () => {
    expect(STALLED_AFTER_DAYS).toBe(3);
  });

  it.each([
    ['정확히 3일', 3 * DAY, true, 3],
    ['3일에서 1ms 모자람', 3 * DAY - 1, false, 2],
    ['2일 23시간 59분', 3 * DAY - 60_000, false, 2],
    ['3일 1ms', 3 * DAY + 1, true, 3],
  ])('연결이 있고 마지막 활동이 %s 전이면 정체=%s (idleDays %s)', (_label, idleMs, stalled, idleDays) => {
    const result = findStalledTasks(
      [task({ updatedAt: ago(idleMs), linkUpdatedAts: [ago(idleMs)] })],
      NOW,
    );
    expect(result).toEqual(stalled ? [{ id: 't', title: 't', reason: 'NO_RECENT_UPDATE', idleDays }] : []);
    if (!stalled) expect(Math.floor(idleMs / DAY)).toBe(idleDays);
  });

  it('Task와 연결 항목 중 가장 늦은 시각을 마지막 활동으로 본다', () => {
    const result = findStalledTasks(
      [task({ updatedAt: ago(9 * DAY), linkUpdatedAts: [ago(8 * DAY), ago(DAY), ago(7 * DAY)] })],
      NOW,
    );
    expect(result).toEqual([]);
  });

  it('Task가 최근에 바뀌었으면 연결 항목이 오래돼도 정체가 아니다', () => {
    expect(findStalledTasks([task({ updatedAt: ago(DAY), linkUpdatedAts: [ago(9 * DAY)] })], NOW)).toEqual([]);
  });

  it('연결이 없으면 일수와 상관없이 NO_LINK이고(기존 기준), 일수는 Task 변경 시각부터 센다', () => {
    expect(findStalledTasks([task({ updatedAt: ago(1000), linkUpdatedAts: [] })], NOW)).toEqual([
      { id: 't', title: 't', reason: 'NO_LINK', idleDays: 0 },
    ]);
    expect(findStalledTasks([task({ updatedAt: ago(5 * DAY), linkUpdatedAts: [] })], NOW)).toEqual([
      { id: 't', title: 't', reason: 'NO_LINK', idleDays: 5 },
    ]);
  });

  it('진행 중이 아니거나 하위가 있는 Task는 대상이 아니다', () => {
    const result = findStalledTasks(
      [
        task({ id: 'todo', status: TaskStatus.NOT_STARTED }),
        task({ id: 'done', status: TaskStatus.DONE }),
        task({ id: 'parent' }),
        task({ id: 'child', parentId: 'parent', updatedAt: ago(DAY), linkUpdatedAts: [ago(DAY)] }),
      ],
      NOW,
    );
    expect(result).toEqual([]);
  });
});

describe('linkActivityAt (연결 항목의 마지막 활동 시각)', () => {
  const created = ago(5 * DAY);

  it('githubUpdatedAt이 없으면(동기화 전 기존 매핑) createdAt을 쓴다', () => {
    expect(linkActivityAt({ createdAt: created, githubUpdatedAt: null })).toBe(created);
  });

  it('GitHub 활동이 연결 이후면 githubUpdatedAt을 쓴다', () => {
    const activity = ago(DAY);
    expect(linkActivityAt({ createdAt: created, githubUpdatedAt: activity })).toBe(activity);
  });

  it('오래된 Issue를 최근에 연결했으면 연결 시각을 쓴다(연결도 활동으로 본다)', () => {
    expect(linkActivityAt({ createdAt: created, githubUpdatedAt: ago(30 * DAY) })).toBe(created);
  });

  it('GithubLink.updatedAt(동기화 시각)은 입력으로 받아도 무시한다(F1)', () => {
    const row = { createdAt: created, githubUpdatedAt: null, updatedAt: NOW, lastSyncedAt: NOW };
    expect(linkActivityAt(row)).toBe(created);
  });
});

describe('F1 회귀: 동기화만 하고 GitHub 활동이 없으면 정체가 유지된다', () => {
  const linked = (link: { createdAt: Date; githubUpdatedAt: Date | null }) =>
    task({ updatedAt: ago(5 * DAY), linkUpdatedAts: [linkActivityAt(link)] });

  it('동기화 직후(updatedAt·lastSyncedAt=지금)여도 GitHub updated_at이 5일 전이면 5일째 정체다', () => {
    const afterSync = { createdAt: ago(10 * DAY), githubUpdatedAt: ago(5 * DAY), updatedAt: NOW, lastSyncedAt: NOW };
    expect(findStalledTasks([linked(afterSync)], NOW)).toEqual([
      { id: 't', title: 't', reason: 'NO_RECENT_UPDATE', idleDays: 5 },
    ]);
  });

  it('GitHub에 활동이 생겨 다음 동기화에서 updated_at이 최근으로 바뀌면 정체에서 빠진다', () => {
    expect(findStalledTasks([linked({ createdAt: ago(10 * DAY), githubUpdatedAt: ago(DAY) })], NOW)).toEqual([]);
  });

  it('아직 동기화하지 않은 기존 매핑(githubUpdatedAt null)은 연결 시각 기준으로 판정한다', () => {
    expect(findStalledTasks([linked({ createdAt: ago(4 * DAY), githubUpdatedAt: null })], NOW)).toEqual([
      { id: 't', title: 't', reason: 'NO_RECENT_UPDATE', idleDays: 4 },
    ]);
  });
});

describe('연결이 여러 개인 Task (discord.service.ts처럼 연결마다 linkActivityAt을 적용)', () => {
  type Link = { createdAt: Date; githubUpdatedAt: Date | null };

  it.each<[string, Link[], number | null]>([
    [
      '연결 2개가 모두 오래됐으면 가장 최근 연결 활동(4일 전) 기준으로 일수를 센다',
      [
        { createdAt: ago(10 * DAY), githubUpdatedAt: ago(6 * DAY) },
        { createdAt: ago(9 * DAY), githubUpdatedAt: ago(4 * DAY) },
      ],
      4,
    ],
    [
      'githubUpdatedAt NULL 연결은 createdAt(4일 전)을 쓰고, 값이 있는 연결(8일 전)보다 늦으면 그 시각이 기준이다',
      [
        { createdAt: ago(10 * DAY), githubUpdatedAt: ago(8 * DAY) },
        { createdAt: ago(4 * DAY), githubUpdatedAt: null },
      ],
      4,
    ],
    [
      '연결 중 하나라도 최근(1일 전) 활동이 있으면 정체가 아니다',
      [
        { createdAt: ago(10 * DAY), githubUpdatedAt: ago(8 * DAY) },
        { createdAt: ago(10 * DAY), githubUpdatedAt: ago(DAY) },
      ],
      null,
    ],
  ])('%s', (_label, links, idleDays) => {
    // Task 자체는 연결 활동보다 오래되게 둬서 연결 활동 시각만으로 판정되게 한다
    const result = findStalledTasks([task({ updatedAt: ago(20 * DAY), linkUpdatedAts: links.map(linkActivityAt) })], NOW);
    expect(result).toEqual(
      idleDays === null ? [] : [{ id: 't', title: 't', reason: 'NO_RECENT_UPDATE', idleDays }],
    );
  });
});
