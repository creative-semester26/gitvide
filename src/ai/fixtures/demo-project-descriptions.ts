/**
 * 4주차 시연용 케이스 (기획서: "시연용 케이스 3건 이상 준비").
 *
 * 서로 다른 성격의 소프트웨어 프로젝트 설명 3건을 고정해 두고,
 * generateTaskTree()가 실제로 그럴듯한 Task Tree를 만들어내는지 확인하는 데 쓴다.
 *
 * 여기 있는 것은 "입력값" 고정 fixture다. 실제 OpenAI 응답은 매번 달라질 수 있으므로
 * 단위 테스트(ai.service.demo.spec.ts)에서는 mock 응답으로 파싱/구조 검증만 하고,
 * 이 설명들로 실제 API가 잘 동작하는지 확인하려면 아래 "수동 확인 방법"을 따른다.
 *
 * 수동 확인 방법 (비용이 실제로 발생하므로 CI/단위 테스트에는 포함하지 않는다):
 *   1. .env에 유효한 OPENAI_API_KEY / OPENAI_MODEL을 설정한다.
 *   2. `npm run start:dev`로 서버를 띄운다.
 *   3. 로그인해서 얻은 accessToken과 실제 존재하는 projectId로 아래 요청을 각 케이스마다 보낸다.
 *
 *      POST /projects/:projectId/task-generations
 *      Authorization: Bearer <accessToken>
 *      { "description": "<DEMO_PROJECT_DESCRIPTIONS[i].description>" }
 *
 *   4. 응답 TaskTree와, 해당 프로젝트의 Task 테이블에 parentId 기반으로 잘 저장됐는지 확인한다.
 */
export interface DemoProjectDescription {
  /** 시연 발표 시 구분용 이름 (API 파라미터는 아님). */
  name: string;
  description: string;
}

export const DEMO_PROJECT_DESCRIPTIONS: DemoProjectDescription[] = [
  {
    name: '웹 서비스 - 팀 프로젝트 관리 도구',
    description:
      'GitHub 저장소와 연동해 팀의 개발 Task를 관리하는 웹 서비스를 만든다. ' +
      '사용자는 GitHub 계정으로 로그인하고, 프로젝트를 생성해 팀원을 초대할 수 있다. ' +
      '프로젝트 설명을 입력하면 AI가 Task 목록을 자동으로 생성해주고, ' +
      'GitHub Issue/PR과 Task를 연결해 진행률을 대시보드에서 확인할 수 있어야 한다.',
  },
  {
    name: '모바일 앱 - 개인 습관 트래커',
    description:
      '사용자가 매일의 습관(운동, 독서, 물 마시기 등)을 등록하고 체크하는 iOS/Android 모바일 앱을 만든다. ' +
      '습관별로 알림을 보내고, 연속 달성 일수를 계산해 통계 화면에서 그래프로 보여준다. ' +
      '오프라인 상태에서도 기록할 수 있어야 하고, 온라인 복귀 시 서버와 동기화해야 한다.',
  },
  {
    name: '데이터/AI 프로젝트 - 리뷰 감성 분석 파이프라인',
    description:
      '온라인 쇼핑몰에 쌓인 상품 리뷰 텍스트를 수집해 긍정/부정/중립으로 자동 분류하는 파이프라인을 구축한다. ' +
      '원본 리뷰 데이터를 정제하고, 감성 분석 모델을 학습 또는 파인튜닝하며, ' +
      '분류 결과를 기간별/상품별로 집계해 운영팀이 볼 수 있는 리포트를 생성해야 한다.',
  },
];
