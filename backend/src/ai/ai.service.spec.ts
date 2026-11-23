import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { AiService } from './ai.service';
import {
  PROJECT_DESCRIPTION_DRAFT_INSTRUCTIONS,
  ProjectDescriptionContentEmptyError,
  ProjectDescriptionEmptyResponseError,
} from './project-description-draft';
import {
  REPOSITORY_DOCUMENT_INSTRUCTIONS,
  REPOSITORY_TASK_INSTRUCTIONS,
  RepositoryAnalysisInput,
  RepositoryContentEmptyError,
} from './repository-task-draft';
import {
  TASK_ISSUE_INSTRUCTIONS,
  TaskIssueAiDraftInput,
  TaskIssueAiEmptyResponseError,
} from './task-issue-ai-draft';

jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const ENV: Record<string, string> = {
  OPENAI_API_KEY: 'test-api-key',
  OPENAI_MODEL: 'test-model',
};

const parseMock = jest.fn();

const taskTreeFixture = {
  tasks: [
    {
      title: '사용자 인증 구현',
      children: [
        {
          title: 'GitHub OAuth 연동',
          children: [],
        },
        {
          title: 'JWT 인증 처리',
          children: [],
        },
      ],
    },
    {
      title: '프로젝트 관리 구현',
      children: [
        {
          title: '프로젝트 생성',
          children: [],
        },
        {
          title: '팀원 초대',
          children: [],
        },
      ],
    },
  ],
};

describe('AiService', () => {
  let service: AiService;

  beforeEach(() => {
    jest.clearAllMocks();

    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({
      responses: {
        parse: parseMock,
      },
    }));

    const config = {
      get: (key: string) => ENV[key],
    } as ConfigService;

    service = new AiService(config);
  });

  describe('generateTaskTree', () => {
    it('프로젝트 설명이 비어 있으면 AI를 호출하지 않고 거부한다', async () => {
      await expect(service.generateTaskTree('')).rejects.toThrow(
        'Project description is required',
      );

      expect(parseMock).not.toHaveBeenCalled();
    });

    it('공백만 있는 프로젝트 설명도 거부한다', async () => {
      await expect(service.generateTaskTree('   ')).rejects.toThrow(
        'Project description is required',
      );

      expect(parseMock).not.toHaveBeenCalled();
    });

    it('AI가 생성한 Task Tree를 파싱하여 반환한다', async () => {
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: taskTreeFixture,
      });

      const result = await service.generateTaskTree(
        'GitHub를 사용하는 개발팀을 위한 프로젝트 관리 서비스를 개발한다.',
      );

      expect(result).toEqual(taskTreeFixture);

      expect(parseMock).toHaveBeenCalledTimes(1);

      expect(parseMock).toHaveBeenCalledWith(
        expect.objectContaining({
          model: ENV.OPENAI_MODEL,
          input:
            'GitHub를 사용하는 개발팀을 위한 프로젝트 관리 서비스를 개발한다.',
          text: expect.objectContaining({
            format: expect.anything(),
          }),
        }),
      );
    });

    it('AI 응답을 Task Tree로 파싱할 수 없으면 거부한다', async () => {
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: null,
      });

      await expect(
        service.generateTaskTree('프로젝트 관리 서비스를 개발한다.'),
      ).rejects.toThrow('AI response could not be parsed as a Task Tree');
    });

    it('AI 응답이 완료되지 않으면 거부한다', async () => {
      parseMock.mockResolvedValue({
        status: 'incomplete',
        output_parsed: null,
      });

      await expect(
        service.generateTaskTree('프로젝트 관리 서비스를 개발한다.'),
      ).rejects.toThrow('AI response was not completed: incomplete');
    });

    it('공통 호출부로 옮긴 뒤에도 기존 지시문·형식 이름을 그대로 보낸다', async () => {
      parseMock.mockResolvedValue({ status: 'completed', output_parsed: taskTreeFixture });

      await service.generateTaskTree('  프로젝트 관리 서비스를 개발한다.  ');

      const request = parseMock.mock.calls[0][0];
      expect(request.instructions).toBe(
        [
          'You are a software project planning assistant.',
          'Break the project description into a practical hierarchical task tree.',
          'Each task title must be concise, specific, and actionable.',
          'Use child tasks when a task should be divided into smaller implementation units.',
          'Do not include explanations outside the task tree.',
          'Do not invent requirements that are unrelated to the project description.',
        ].join(' '),
      );
      expect(request.input).toBe('프로젝트 관리 서비스를 개발한다.');
      expect(request.text.format.name).toBe('task_tree');
    });
  });

  describe('generateRepositoryTaskDraft', () => {
    const repositoryInput = (
      overrides: Partial<RepositoryAnalysisInput> = {},
    ): RepositoryAnalysisInput => ({
      repositoryFullName: 'creative-semester26/backend',
      readme: { path: 'README.md', content: '# GitVide\n\nGitHub 기반 진행도 자동화 Dashboard' },
      issues: [
        { number: 12, title: 'OAuth 콜백 state 검증', body: 'state 검증이 빠져 있다', labels: ['bug'] },
        { number: 15, title: '진행률 차트 추가', body: '', labels: [] },
        { number: 20, title: '배포 문서 작성', body: '', labels: ['docs'] },
      ],
      ...overrides,
    });

    it('README·열린 Issue를 JSON 입력과 저장소 분석 지시문으로 보내고 초안을 돌려준다', async () => {
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: {
          tasks: [
            {
              title: '인증 안정화',
              issueNumbers: [],
              children: [{ title: 'OAuth 콜백 state 검증 추가', issueNumbers: [12], children: [] }],
            },
            { title: 'Dashboard 진행률 차트', issueNumbers: [15], children: [] },
          ],
        },
      });

      const draft = await service.generateRepositoryTaskDraft(repositoryInput());

      expect(parseMock).toHaveBeenCalledTimes(1);
      const request = parseMock.mock.calls[0][0];
      expect(request.model).toBe(ENV.OPENAI_MODEL);
      expect(request.instructions).toBe(REPOSITORY_TASK_INSTRUCTIONS);
      expect(request.text.format.name).toBe('repository_task_tree');
      expect(JSON.parse(request.input)).toMatchObject({
        repository: 'creative-semester26/backend',
        readme: { path: 'README.md', truncated: false },
        openIssues: [{ number: 12 }, { number: 15 }, { number: 20 }],
      });

      expect(draft).toEqual({
        tasks: [
          {
            title: '인증 안정화',
            issueNumbers: [],
            children: [{ title: 'OAuth 콜백 state 검증 추가', issueNumbers: [12], children: [] }],
          },
          { title: 'Dashboard 진행률 차트', issueNumbers: [15], children: [] },
        ],
        unmappedIssues: [{ number: 20, title: '배포 문서 작성' }],
        source: {
          readmeIncluded: true,
          readmeTruncated: false,
          issueCount: 3,
          omittedIssueCount: 0,
          truncatedIssueBodyCount: 0,
        },
        adjustments: {
          invalidIssueNumbers: [],
          duplicateIssueNumbers: [],
          emptyTitleCount: 0,
          truncatedTitleCount: 0,
          depthLimitedCount: 0,
          droppedTaskCount: 0,
        },
      });
    });

    it('AI 응답의 없는 Issue 번호와 중복 연결을 걸러 낸다', async () => {
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: {
          tasks: [
            { title: '인증', issueNumbers: [12, 999], children: [] },
            { title: '차트', issueNumbers: [12, 15], children: [] },
          ],
        },
      });

      const draft = await service.generateRepositoryTaskDraft(repositoryInput());

      expect(draft.tasks.map((task) => task.issueNumbers)).toEqual([[12], [15]]);
      expect(draft.adjustments).toMatchObject({
        invalidIssueNumbers: [999],
        duplicateIssueNumbers: [12],
      });
      expect(draft.unmappedIssues.map((issue) => issue.number)).toEqual([20]);
    });

    describe('선택 문서 (11회차 B)', () => {
      beforeEach(() => {
        parseMock.mockResolvedValue({
          status: 'completed',
          output_parsed: { tasks: [{ title: '인증', issueNumbers: [12], children: [] }] },
        });
      });

      it.each([
        ['documents 없음', {}],
        ['documents: []', { documents: [] }],
      ])('%s이면 기존 지시문 그대로이고 초안에 documents가 없다', async (_label, overrides) => {
        const draft = await service.generateRepositoryTaskDraft(repositoryInput(overrides));

        expect(parseMock.mock.calls[0][0].instructions).toBe(REPOSITORY_TASK_INSTRUCTIONS);
        expect(JSON.parse(parseMock.mock.calls[0][0].input)).not.toHaveProperty('documents');
        expect(draft).not.toHaveProperty('documents');
      });

      it('문서가 입력에 들어가면 문서 지침을 붙여 보내고 처리 결과를 초안에 담는다', async () => {
        const draft = await service.generateRepositoryTaskDraft(
          repositoryInput({ documents: [{ path: 'docs/plan.md', content: '로그인 기획' }] }),
        );

        const request = parseMock.mock.calls[0][0];
        expect(request.instructions).toBe(`${REPOSITORY_TASK_INSTRUCTIONS} ${REPOSITORY_DOCUMENT_INSTRUCTIONS}`);
        expect(JSON.parse(request.input).documents).toEqual([
          { path: 'docs/plan.md', content: '로그인 기획', truncated: false },
        ]);
        expect(draft.documents).toEqual({ included: [{ path: 'docs/plan.md', truncated: false }], skipped: [] });
        // 기존 응답 검증(Issue 번호·깊이·개수)은 그대로 거친다
        expect(draft.tasks).toEqual([{ title: '인증', issueNumbers: [12], children: [] }]);
      });

      it('넘긴 문서를 모두 건너뛰면 기존 지시문 그대로이고 건너뛴 이유만 담는다', async () => {
        const draft = await service.generateRepositoryTaskDraft(
          repositoryInput({ documents: [{ path: 'README.md', content: '# 중복' }] }),
        );

        expect(parseMock.mock.calls[0][0].instructions).toBe(REPOSITORY_TASK_INSTRUCTIONS);
        expect(draft.documents).toEqual({
          included: [],
          skipped: [{ path: 'README.md', reason: 'DUPLICATE_README' }],
        });
      });
    });

    it('README가 없어도 열린 Issue만으로 초안을 만든다', async () => {
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: { tasks: [{ title: '인증', issueNumbers: [12], children: [] }] },
      });

      const draft = await service.generateRepositoryTaskDraft(repositoryInput({ readme: null }));

      expect(JSON.parse(parseMock.mock.calls[0][0].input).readme).toBeNull();
      expect(draft.source.readmeIncluded).toBe(false);
    });

    it('열린 Issue가 없어도 README만으로 초안을 만든다', async () => {
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: { tasks: [{ title: 'Dashboard 구현', issueNumbers: [], children: [] }] },
      });

      const draft = await service.generateRepositoryTaskDraft(repositoryInput({ issues: [] }));

      expect(draft.tasks).toHaveLength(1);
      expect(draft.unmappedIssues).toEqual([]);
      expect(draft.source.issueCount).toBe(0);
    });

    it.each([
      ['README 없음 + Issue 없음', { readme: null, issues: [] }],
      ['빈 README + Issue 없음', { readme: { path: 'README.md', content: '  ' }, issues: [] }],
    ])('%s이면 AI를 호출하지 않고 RepositoryContentEmptyError를 던진다', async (_, overrides) => {
      await expect(
        service.generateRepositoryTaskDraft(repositoryInput(overrides)),
      ).rejects.toBeInstanceOf(RepositoryContentEmptyError);
      expect(parseMock).not.toHaveBeenCalled();
    });

    it.each([
      ['빈 tasks', { tasks: [] }],
      ['제목이 모두 빈 Task', { tasks: [{ title: ' ', issueNumbers: [12], children: [] }] }],
    ])('검증 후 남는 Task가 없으면(%s) 거부한다', async (_, output) => {
      parseMock.mockResolvedValue({ status: 'completed', output_parsed: output });

      await expect(service.generateRepositoryTaskDraft(repositoryInput())).rejects.toThrow(
        'AI response did not contain any valid task',
      );
    });

    it('AI 응답을 파싱할 수 없으면 기존과 같은 메시지로 거부한다', async () => {
      parseMock.mockResolvedValue({ status: 'completed', output_parsed: null });

      await expect(service.generateRepositoryTaskDraft(repositoryInput())).rejects.toThrow(
        'AI response could not be parsed as a Task Tree',
      );
    });

    it('AI 응답이 완료되지 않으면 기존과 같은 메시지로 거부한다', async () => {
      parseMock.mockResolvedValue({ status: 'incomplete', output_parsed: null });

      await expect(service.generateRepositoryTaskDraft(repositoryInput())).rejects.toThrow(
        'AI response was not completed: incomplete',
      );
    });
  });

  describe('generateProjectDescriptionDraft', () => {
    const descriptionInput = {
      repositoryFullName: 'team/gitvide',
      readme: { path: 'README.md', content: '# GitVide\nAI Task 분해 대시보드' },
      documents: [{ path: 'docs/plan.md', content: '기획안' }],
    };

    it('제목·설명 지시문과 JSON 입력으로 한 번 호출하고 다듬은 초안을 돌려준다', async () => {
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: { name: '"GitVide"', description: '팀을 위한 대시보드.\n- AI Task 분해' },
      });

      const draft = await service.generateProjectDescriptionDraft(descriptionInput);

      expect(parseMock).toHaveBeenCalledTimes(1);
      const request = parseMock.mock.calls[0][0];
      expect(request.instructions).toBe(PROJECT_DESCRIPTION_DRAFT_INSTRUCTIONS);
      expect(request.text.format.name).toBe('project_description_draft');
      expect(JSON.parse(request.input)).toEqual({
        repository: 'team/gitvide',
        readme: descriptionInput.readme,
        documents: descriptionInput.documents,
      });
      expect(draft).toEqual({
        name: 'GitVide',
        description: '팀을 위한 대시보드.\n- AI Task 분해',
        source: {
          readme: { path: 'README.md', truncated: false },
          documents: [{ path: 'docs/plan.md', truncated: false }],
          skipped: [],
        },
      });
    });

    it('README·문서가 모두 비어 있으면 AI를 부르지 않는다', async () => {
      await expect(
        service.generateProjectDescriptionDraft({ repositoryFullName: 'team/x', readme: null, documents: [] }),
      ).rejects.toBeInstanceOf(ProjectDescriptionContentEmptyError);
      expect(parseMock).not.toHaveBeenCalled();
    });

    it('설명이 빈 응답은 거부한다', async () => {
      parseMock.mockResolvedValue({ status: 'completed', output_parsed: { name: 'X', description: '' } });

      await expect(service.generateProjectDescriptionDraft(descriptionInput)).rejects.toBeInstanceOf(
        ProjectDescriptionEmptyResponseError,
      );
    });
  });

  describe('generateTaskIssueDraft', () => {
    const issueInput: TaskIssueAiDraftInput = {
      taskId: 'cm3task',
      title: 'JWT 재발급',
      ancestorTitles: ['인증'],
      childTitles: ['만료 처리'],
      projectName: 'GitVide',
      projectDescription: null,
      readme: { path: 'README.md', content: '토큰은 src/auth/token.service.ts에서 다룬다.' },
    };
    const issueResponse = {
      title: 'JWT 재발급 API',
      overview: 'Refresh 토큰으로 Access 토큰을 다시 발급한다.',
      todos: ['재발급 엔드포인트 추가'],
      acceptanceCriteria: ['만료 토큰으로 새 토큰을 받는다'],
      fileHints: ['src/auth/token.service.ts'],
    };

    it('Issue 초안 지시문·형식 이름과 JSON 입력으로 한 번 호출하고 조립한 초안을 돌려준다', async () => {
      parseMock.mockResolvedValue({ status: 'completed', output_parsed: issueResponse });

      const draft = await service.generateTaskIssueDraft(issueInput);

      expect(parseMock).toHaveBeenCalledTimes(1);
      const request = parseMock.mock.calls[0][0];
      expect(request.model).toBe(ENV.OPENAI_MODEL);
      expect(request.instructions).toBe(TASK_ISSUE_INSTRUCTIONS);
      expect(request.text.format.name).toBe('task_issue_draft');
      expect(JSON.parse(request.input)).toMatchObject({
        project: { name: 'GitVide', description: null },
        task: { title: 'JWT 재발급', parentTasks: ['인증'], childTasks: ['만료 처리'] },
        readme: { path: 'README.md' },
      });

      expect(draft.title).toBe('JWT 재발급 API');
      expect(draft.body).toContain('- `src/auth/token.service.ts`');
      expect(draft.body.endsWith('---\nTask: cm3task')).toBe(true);
      expect(draft.source).toEqual({ readmeIncluded: true, readmeTruncated: false });
    });

    it('AI 응답을 파싱할 수 없으면 기존과 같은 메시지로 거부한다', async () => {
      parseMock.mockResolvedValue({ status: 'completed', output_parsed: null });

      await expect(service.generateTaskIssueDraft(issueInput)).rejects.toThrow(
        'AI response could not be parsed as a Task Tree',
      );
    });

    it('AI 응답이 완료되지 않으면 거부한다', async () => {
      parseMock.mockResolvedValue({ status: 'incomplete', output_parsed: null });

      await expect(service.generateTaskIssueDraft(issueInput)).rejects.toThrow(
        'AI response was not completed: incomplete',
      );
    });

    it('쓸 내용이 없는 응답은 TaskIssueAiEmptyResponseError로 거부한다', async () => {
      parseMock.mockResolvedValue({
        status: 'completed',
        output_parsed: { ...issueResponse, overview: '', todos: [], acceptanceCriteria: [] },
      });

      await expect(service.generateTaskIssueDraft(issueInput)).rejects.toBeInstanceOf(
        TaskIssueAiEmptyResponseError,
      );
    });

    it('OpenAI 호출 오류는 그대로 전달한다', async () => {
      parseMock.mockRejectedValue(new Error('429 Rate limit reached'));

      await expect(service.generateTaskIssueDraft(issueInput)).rejects.toThrow('429 Rate limit reached');
    });
  });

  describe('configuration', () => {
    it('OPENAI_API_KEY가 없으면 서비스 생성을 거부한다', () => {
      const config = {
        get: (key: string) =>
          key === 'OPENAI_API_KEY' ? undefined : ENV[key],
      } as ConfigService;

      expect(() => new AiService(config)).toThrow(
        'OPENAI_API_KEY is not configured',
      );
    });

    it('OPENAI_MODEL이 없으면 서비스 생성을 거부한다', () => {
      const config = {
        get: (key: string) =>
          key === 'OPENAI_MODEL' ? undefined : ENV[key],
      } as ConfigService;

      expect(() => new AiService(config)).toThrow(
        'OPENAI_MODEL is not configured',
      );
    });
  });
});