import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { z } from 'zod/v4';
import {
  AnalyzedIssue,
  buildRepositoryTaskInstructions,
  prepareRepositoryAnalysis,
  RepositoryAnalysisInput,
  RepositoryDocumentsSource,
  RepositoryDraftAdjustments,
  RepositoryDraftSource,
  RepositoryTaskNode,
  RepositoryTaskTreeSchema,
  sanitizeRepositoryTaskTree,
} from './repository-task-draft';
import {
  buildProjectDescriptionDraft,
  prepareProjectDescriptionInput,
  PROJECT_DESCRIPTION_DRAFT_INSTRUCTIONS,
  ProjectDescriptionDraft,
  ProjectDescriptionDraftInput,
  ProjectDescriptionResponseSchema,
} from './project-description-draft';
import {
  buildTaskIssueAiDraft,
  prepareTaskIssueAiInput,
  TASK_ISSUE_INSTRUCTIONS,
  TaskIssueAiDraft,
  TaskIssueAiDraftInput,
  TaskIssueAiResponseSchema,
} from './task-issue-ai-draft';

/**
 * AI가 생성하는 Task Tree의 한 노드.
 *
 * 현재 DB의 Task.parentId 구조와 프론트의 재귀 트리 렌더링 구조를
 * 고려하여 children 안에 다시 Task를 가질 수 있도록 정의한다.
 */
export type TaskNode = {
  title: string;
  children: TaskNode[];
};

/**
 * 재귀형 Task Tree 스키마.
 */
const TaskNodeSchema: z.ZodType<TaskNode> = z.lazy(() =>
  z.object({
    title: z.string(),
    children: z.array(TaskNodeSchema),
  }),
);

/**
 * OpenAI Structured Outputs의 최상위 응답은 object 형태로 정의한다.
 */
const TaskTreeSchema = z.object({
  tasks: z.array(TaskNodeSchema),
});

export type TaskTree = z.infer<typeof TaskTreeSchema>;

const PROJECT_DESCRIPTION_INSTRUCTIONS = [
  'You are a software project planning assistant.',
  'Break the project description into a practical hierarchical task tree.',
  'Each task title must be concise, specific, and actionable.',
  'Use child tasks when a task should be divided into smaller implementation units.',
  'Do not include explanations outside the task tree.',
  'Do not invent requirements that are unrelated to the project description.',
].join(' ');

/**
 * 저장소 기반 Task Tree 초안. DB에 저장하지 않은 상태로 돌려준다.
 * 사용자가 확인·수정한 뒤 별도 단계에서 Task와 Issue 매핑으로 저장한다.
 */
export interface RepositoryTaskDraft {
  tasks: RepositoryTaskNode[];
  /** 모델에 넘겼지만 어떤 Task에도 연결되지 않은 열린 Issue */
  unmappedIssues: AnalyzedIssue[];
  /** 모델에 넘긴 자료의 범위(잘림 여부 포함) */
  source: RepositoryDraftSource;
  /** 응답 검증에서 고치거나 버린 내용 */
  adjustments: RepositoryDraftAdjustments;
  /** 선택 문서 처리 결과(11회차 B). 입력에 documents를 넘겼을 때만 있다 */
  documents?: RepositoryDocumentsSource;
}

@Injectable()
export class AiService {
  private readonly openai: OpenAI;
  private readonly model: string;

  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('OPENAI_API_KEY');
    const model = this.config.get<string>('OPENAI_MODEL');

    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is not configured');
    }

    if (!model) {
      throw new Error('OPENAI_MODEL is not configured');
    }

    this.openai = new OpenAI({ apiKey });
    this.model = model;
  }

  async generateTaskTree(projectDescription: string): Promise<TaskTree> {
    const description = projectDescription.trim();

    if (!description) {
      throw new Error('Project description is required');
    }

    return this.parseTaskTree(TaskTreeSchema, 'task_tree', PROJECT_DESCRIPTION_INSTRUCTIONS, description);
  }

  /**
   * 연결 저장소의 README와 열린 Issue로 Task Tree 초안을 만든다. DB에는 저장하지 않는다.
   * - README·Issue가 모두 비어 있으면 AI를 호출하지 않고 RepositoryContentEmptyError를 던진다.
   * - README·Issue 본문은 길이를 제한한 뒤 JSON 데이터로만 넘긴다(본문 속 지시문은 따르지 않도록 지시).
   * - 응답의 제목·깊이·Issue 번호를 검증하고, 같은 Issue는 한 Task에만 남긴다.
   * 권한 확인과 AI 호출 제한(AiRateLimiterService)은 호출하는 쪽에서 먼저 한다.
   */
  async generateRepositoryTaskDraft(input: RepositoryAnalysisInput): Promise<RepositoryTaskDraft> {
    const prepared = prepareRepositoryAnalysis(input);

    const tree = await this.parseTaskTree(
      RepositoryTaskTreeSchema,
      'repository_task_tree',
      // 문서가 입력에 들어갔을 때만 문서 지침이 붙는다. 없으면 REPOSITORY_TASK_INSTRUCTIONS 그대로
      buildRepositoryTaskInstructions(prepared),
      prepared.input,
    );

    const { tasks, unmappedIssues, adjustments } = sanitizeRepositoryTaskTree(
      tree.tasks,
      prepared.issues,
    );
    if (tasks.length === 0) {
      throw new Error('AI response did not contain any valid task');
    }

    const draft: RepositoryTaskDraft = { tasks, unmappedIssues, source: prepared.source, adjustments };
    if (prepared.documents) draft.documents = prepared.documents;
    return draft;
  }

  /**
   * Task 하나로 GitHub Issue 제목·본문 초안을 만든다(11회차 팀원 B). DB 저장·GitHub 호출은 하지 않는다.
   * - Task·README·프로젝트 설명은 길이를 제한한 뒤 JSON 데이터로만 넘긴다(그 안의 지시문은 따르지 않도록 지시).
   * - 세부 작업·상위 작업 절과 마지막 `Task: <taskId>` 줄은 AI가 아니라 서버가 실제 값으로 채운다.
   * - 쓸 내용이 없는 응답은 TaskIssueAiEmptyResponseError.
   * 권한 확인과 AI 호출 제한(AiRateLimiterService)은 호출하는 쪽에서 먼저 한다.
   */
  async generateTaskIssueDraft(input: TaskIssueAiDraftInput): Promise<TaskIssueAiDraft> {
    const prepared = prepareTaskIssueAiInput(input);
    const response = await this.parseTaskTree(
      TaskIssueAiResponseSchema,
      'task_issue_draft',
      TASK_ISSUE_INSTRUCTIONS,
      prepared.input,
    );
    return buildTaskIssueAiDraft(input, response, prepared);
  }

  /**
   * 연결 저장소의 README·선택 문서로 프로젝트 제목·설명 초안을 만든다(12회차 팀원 A). DB에는 저장하지 않는다.
   * - README·문서가 모두 비어 있으면 AI를 호출하지 않고 ProjectDescriptionContentEmptyError를 던진다.
   * - 문서 내용은 길이를 제한한 뒤 JSON 데이터로만 넘긴다(그 안의 지시문은 따르지 않도록 지시).
   * - 설명이 빈 응답은 ProjectDescriptionEmptyResponseError. 제목이 비면 저장소 이름으로 채운다.
   * 권한 확인과 AI 호출 제한(AiRateLimiterService)은 호출하는 쪽에서 먼저 한다.
   */
  async generateProjectDescriptionDraft(
    input: ProjectDescriptionDraftInput,
  ): Promise<ProjectDescriptionDraft> {
    const prepared = prepareProjectDescriptionInput(input);
    const response = await this.parseTaskTree(
      ProjectDescriptionResponseSchema,
      'project_description_draft',
      PROJECT_DESCRIPTION_DRAFT_INSTRUCTIONS,
      prepared.input,
    );
    return buildProjectDescriptionDraft(input, response, prepared);
  }

  /** OpenAI Structured Outputs로 Task Tree를 받는다. 두 생성 방식이 같은 호출·응답 검사를 쓴다. */
  private async parseTaskTree<S extends z.ZodType>(
    schema: S,
    formatName: string,
    instructions: string,
    input: string,
  ): Promise<z.infer<S>> {
    const response = await this.openai.responses.parse({
      model: this.model,
      instructions,
      input,
      text: {
        format: zodTextFormat(schema, formatName),
      },
    });

    if (response.status !== 'completed') {
      throw new Error(`AI response was not completed: ${response.status}`);
    }

    if (!response.output_parsed) {
      throw new Error('AI response could not be parsed as a Task Tree');
    }

    return response.output_parsed as z.infer<S>;
  }
}
