import { BadRequestException } from '@nestjs/common';
import {
  DRAFT_MAX_DEPTH,
  DRAFT_MAX_TASKS,
  DRAFT_TASK_TITLE_MAX_LENGTH,
} from '../ai/repository-task-draft';
import { ErrorCode } from '../common/constants/error-code';
import { MAX_ISSUE_PR_NUMBER } from '../github-link/github-link.service';
import {
  ApplyRepositoryTaskDraftDto,
  ApplyRepositoryTaskNodeDto,
} from './dto/apply-repository-task-draft.dto';

/**
 * 초안 저장 요청 검증. 사용자가 고친 값이므로 AI 초안 생성 단계(sanitizeRepositoryTaskTree)와 달리
 * 잘못된 값을 고치거나 버리지 않고, 어느 위치가 잘못됐는지 알려 주는 400 오류로 거부한다.
 * - 제목: 앞뒤 공백 제거 후 1~200자 (TasksService.requireTitle과 같은 규칙)
 * - 깊이: 최대 5단계, 넘으면 TASK_TREE_TOO_DEEP (Task 생성 API와 같은 코드)
 * - 개수: 1~80개
 * - issueNumbers: 양의 정수 배열, 트리 전체에서 한 번씩만
 * 알 수 없는 필드는 무시한다(초안 응답의 다른 필드를 그대로 붙여 보내도 된다).
 */
export function parseApplyRequest(body: unknown): ApplyRepositoryTaskDraftDto {
  if (!isPlainObject(body)) {
    throw validationError('요청 본문은 객체여야 합니다.');
  }

  const { repositoryFullName, tasks } = body;
  if (typeof repositoryFullName !== 'string' || !repositoryFullName.trim()) {
    throw validationError('repositoryFullName을 입력해 주세요.');
  }
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw validationError('tasks는 Task를 1개 이상 담은 배열이어야 합니다.');
  }

  let taskCount = 0;
  const linkedAt = new Map<number, string>();

  const parseNodes = (items: unknown[], depth: number, path: string): ApplyRepositoryTaskNodeDto[] =>
    items.map((item, index) => {
      const at = `${path}[${index}]`;
      if (!isPlainObject(item)) {
        throw validationError(`${at}는 객체여야 합니다.`);
      }
      if (depth > DRAFT_MAX_DEPTH) {
        throw new BadRequestException({
          errorCode: ErrorCode.TASK_TREE_TOO_DEEP,
          message: `Task Tree 깊이가 최대 ${DRAFT_MAX_DEPTH}단계를 초과했습니다. (${at})`,
        });
      }

      taskCount += 1;
      if (taskCount > DRAFT_MAX_TASKS) {
        throw validationError(`Task는 한 번에 최대 ${DRAFT_MAX_TASKS}개까지 저장할 수 있습니다.`);
      }

      const { title, issueNumbers, children } = item;
      if (typeof title !== 'string' || !title.trim()) {
        throw validationError(`${at}.title: Task 제목을 입력해 주세요.`);
      }
      const trimmedTitle = title.trim();
      if (trimmedTitle.length > DRAFT_TASK_TITLE_MAX_LENGTH) {
        throw validationError(
          `${at}.title: Task 제목은 ${DRAFT_TASK_TITLE_MAX_LENGTH}자 이하여야 합니다.`,
        );
      }

      if (!Array.isArray(issueNumbers)) {
        throw validationError(`${at}.issueNumbers는 배열이어야 합니다.`);
      }
      const numbers = issueNumbers.map((value, numberIndex) => {
        if (
          typeof value !== 'number' ||
          !Number.isInteger(value) ||
          value <= 0 ||
          value > MAX_ISSUE_PR_NUMBER
        ) {
          throw validationError(`${at}.issueNumbers[${numberIndex}]는 양의 정수여야 합니다.`);
        }
        const previous = linkedAt.get(value);
        if (previous !== undefined) {
          throw validationError(
            `Issue #${value}이(가) ${previous}와(과) ${at}에 중복 연결되어 있습니다. 한 Issue는 한 Task에만 연결할 수 있습니다.`,
          );
        }
        linkedAt.set(value, at);
        return value;
      });

      if (!Array.isArray(children)) {
        throw validationError(`${at}.children는 배열이어야 합니다.`);
      }

      return {
        title: trimmedTitle,
        issueNumbers: numbers,
        children: parseNodes(children, depth + 1, `${at}.children`),
      };
    });

  return {
    repositoryFullName: repositoryFullName.trim(),
    tasks: parseNodes(tasks, 1, 'tasks'),
  };
}

/** 트리 순서(부모 → 자식)로 모든 Issue 번호를 모은다 */
export function collectIssueNumbers(nodes: ApplyRepositoryTaskNodeDto[]): number[] {
  return nodes.flatMap((node) => [...node.issueNumbers, ...collectIssueNumbers(node.children)]);
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const validationError = (message: string) =>
  new BadRequestException({ errorCode: ErrorCode.VALIDATION_ERROR, message });
