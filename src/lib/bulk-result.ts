/**
 * AI 분해 결과처럼 여러 건을 한 번에 저장할 때, 일부만 성공한 경우를 다루기 위한 순수 함수.
 * Promise.all은 한 건만 실패해도 성공한 건을 버리므로 allSettled 결과를 여기서 나눈다.
 */
export type SettledSplit<T> = { created: T[]; errors: unknown[] };

export function splitSettled<T>(
  results: PromiseSettledResult<T>[]
): SettledSplit<T> {
  const created: T[] = [];
  const errors: unknown[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") created.push(result.value);
    else errors.push(result.reason);
  }
  return { created, errors };
}

/** 부분 실패 안내 문구. 전부 성공하면 null이라 토스트를 띄우지 않아도 된다. */
export function describePartialFailure(
  createdCount: number,
  failedCount: number
): string | null {
  if (failedCount === 0) return null;
  if (createdCount === 0) return `Task ${failedCount}개를 추가하지 못했어요`;
  return `${createdCount + failedCount}개 중 ${createdCount}개만 추가했어요. 실패한 ${failedCount}개는 다시 시도해주세요`;
}
