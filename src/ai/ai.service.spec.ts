import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { AiService } from './ai.service';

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