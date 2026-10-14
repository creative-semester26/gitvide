import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { AiService, TaskNode, TaskTree } from './ai.service';
import { DEMO_PROJECT_DESCRIPTIONS } from './fixtures/demo-project-descriptions';

/**
 * 4주차 시연용 케이스 3건이 실제로 generateTaskTree() 흐름(호출 -> 파싱 -> Task Tree 반환)을
 * 타는지 검증한다. 비용 발생을 막기 위해 실제 OpenAI를 호출하지 않고, 케이스별로 그럴듯한
 * Task Tree를 mock 응답으로 준비해 구조를 검증한다.
 * 실제 API로 확인하는 방법은 fixtures/demo-project-descriptions.ts 상단 주석을 참고할 것.
 */
jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const ENV: Record<string, string> = {
  OPENAI_API_KEY: 'test-api-key',
  OPENAI_MODEL: 'test-model',
};

const parseMock = jest.fn();

const demoTaskTreeFixtures: Record<string, TaskTree> = {
  '웹 서비스 - 팀 프로젝트 관리 도구': {
    tasks: [
      {
        title: 'GitHub OAuth 로그인 구현',
        children: [
          { title: '인가 요청 및 콜백 처리', children: [] },
          { title: 'JWT 발급 및 세션 관리', children: [] },
        ],
      },
      {
        title: '프로젝트/팀원 관리 기능 구현',
        children: [
          { title: '프로젝트 생성 API', children: [] },
          { title: '팀원 초대 API', children: [] },
        ],
      },
    ],
  },
  '모바일 앱 - 개인 습관 트래커': {
    tasks: [
      {
        title: '습관 등록/체크 기능 구현',
        children: [
          { title: '습관 CRUD 화면', children: [] },
          { title: '일일 체크 기록 저장', children: [] },
        ],
      },
      {
        title: '오프라인 동기화 처리',
        children: [{ title: '로컬 저장소 설계', children: [] }],
      },
    ],
  },
  '데이터/AI 프로젝트 - 리뷰 감성 분석 파이프라인': {
    tasks: [
      {
        title: '리뷰 데이터 수집 및 정제',
        children: [{ title: '크롤링/수집 스크립트 작성', children: [] }],
      },
      {
        title: '감성 분석 모델 구축',
        children: [
          { title: '분류 모델 학습', children: [] },
          { title: '기간별 집계 리포트 생성', children: [] },
        ],
      },
    ],
  },
};

/** TaskNode 재귀 구조가 실제로 유효한지 (title은 비어있지 않은 문자열, children은 배열) 확인한다. */
function isValidTaskNode(node: TaskNode): boolean {
  if (typeof node.title !== 'string' || node.title.trim().length === 0) {
    return false;
  }
  if (!Array.isArray(node.children)) {
    return false;
  }
  return node.children.every(isValidTaskNode);
}

describe('AiService - 4주차 시연용 케이스', () => {
  let service: AiService;

  beforeEach(() => {
    jest.clearAllMocks();

    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({
      responses: { parse: parseMock },
    }));

    const config = { get: (key: string) => ENV[key] } as ConfigService;
    service = new AiService(config);
  });

  it('시연용 케이스가 3건 이상 준비되어 있다', () => {
    expect(DEMO_PROJECT_DESCRIPTIONS.length).toBeGreaterThanOrEqual(3);
  });

  it.each(DEMO_PROJECT_DESCRIPTIONS)(
    '$name 설명으로 유효한 Task Tree를 생성한다',
    async ({ name, description }) => {
      const fixture = demoTaskTreeFixtures[name];
      expect(fixture).toBeDefined();

      parseMock.mockResolvedValue({ status: 'completed', output_parsed: fixture });

      const result = await service.generateTaskTree(description);

      expect(result.tasks.length).toBeGreaterThan(0);
      expect(result.tasks.every(isValidTaskNode)).toBe(true);
      expect(parseMock).toHaveBeenCalledWith(expect.objectContaining({ input: description }));
    },
  );

  it('서로 다른 성격의 프로젝트 3종(웹/모바일/데이터-AI)을 다룬다', () => {
    const names = DEMO_PROJECT_DESCRIPTIONS.map((demo) => demo.name);
    expect(names.some((name) => name.includes('웹'))).toBe(true);
    expect(names.some((name) => name.includes('모바일'))).toBe(true);
    expect(names.some((name) => name.includes('데이터') || name.includes('AI'))).toBe(true);
  });
});
