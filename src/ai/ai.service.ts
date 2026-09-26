import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { z } from 'zod/v4';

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

    const response = await this.openai.responses.parse({
      model: this.model,

      instructions: [
        'You are a software project planning assistant.',
        'Break the project description into a practical hierarchical task tree.',
        'Each task title must be concise, specific, and actionable.',
        'Use child tasks when a task should be divided into smaller implementation units.',
        'Do not include explanations outside the task tree.',
        'Do not invent requirements that are unrelated to the project description.',
      ].join(' '),

      input: description,

      text: {
        format: zodTextFormat(TaskTreeSchema, 'task_tree'),
      },
    });

    if (response.status !== 'completed') {
      throw new Error(`AI response was not completed: ${response.status}`);
    }

    if (!response.output_parsed) {
      throw new Error('AI response could not be parsed as a Task Tree');
    }

    return response.output_parsed;
  }
}