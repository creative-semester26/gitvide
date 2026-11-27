// 세션 A: 로그인 → 새 프로젝트 3단계 마법사 → 만든 프로젝트의 Task Tree · AI 기능 분해
const { session } = require('./rec');
(async () => {
  const s = await session('A');
  const p = s.page;
  await s.go('/login');
  await s.startRec();

  // S1 로그인
  const card = p.getByText('GitHub로 로그인');
  const cb = await card.boundingBox();
  const zw = 760, zh = zw * 720 / 1280;
  s.zoom([cb.x + cb.width / 2 - zw / 2, Math.max(0, cb.y - 60 - zh / 2), zw, zh], 0.01);
  s.mark('S1');
  await s.wait(700);
  s.caption('GitHub 계정 하나로 바로 시작합니다');
  await s.click(p.getByText('GitHub로 로그인'), { ms: 900, after: 400 });
  await p.waitForURL('**/projects');
  s.zoom(null, 1.0);
  await s.wait(1600);
  s.caption('내 프로젝트를 한곳에서 관리해요');
  await s.moveTo(p.getByText('GitVide').nth(1), 800);
  await s.wait(1300);
  s.mark('end:S1');

  // S2 마법사
  await s.click(p.getByRole('button', { name: '새 프로젝트 만들기' }).or(p.getByRole('link', { name: '새 프로젝트 만들기' })).first(), { after: 1500 });
  s.mark('S2');
  s.caption('진행 상황을 추적할 레포를 고르고');
  await s.wait(400);
  await s.click(p.getByText('creative-semester26/front'), { after: 600 });
  await s.click(p.getByRole('button', { name: '이 레포로 시작하기' }), { after: 400 });
  s.caption('AI가 README를 읽고 프로젝트 소개를 써 줍니다');
  await s.wait(1600);
  const nameInput = p.getByLabel('프로젝트 이름');
  await s.zoomTo(nameInput.locator('xpath=ancestor::*[contains(@class,"rounded")][1]'), 10, 900);
  await s.wait(1400);
  await s.click(nameInput, { after: 150 });
  await p.keyboard.press('Control+A');
  await nameInput.pressSequentially('GitVide', { delay: 70 });
  await s.wait(700);
  const desc = p.getByLabel('프로젝트 설명');
  await s.moveTo(desc, 700);
  await s.wait(1300);
  s.zoom(null);
  s.caption('설명으로 기능별 Task를 한 번에 만들어요');
  await s.click(p.getByRole('button', { name: /설명으로 AI Task 만들기/ }), { after: 2600 });
  const list = p.getByText(/Task \d+개가 저장되었어요/).first().locator('xpath=ancestor::*[contains(@class,"rounded")][1]');
  await s.zoomTo(list, 10, 820);
  await s.wait(2600);
  s.zoom(null);
  await s.click(p.getByRole('button', { name: '다음: 초기 설정' }), { after: 900 });
  s.caption('마감일·팀원 초대·Discord 알림까지 처음에 한 번에');
  await s.wait(1200);
  await s.moveTo(p.getByRole('button', { name: '초대하기' }), 900);
  await s.wait(1600);
  s.mark('end:S2');

  // S3 Task Tree
  await s.click(p.getByRole('button', { name: 'Task Tree로 이동' }).or(p.getByRole('link', { name: 'Task Tree로 이동' })).first(), { after: 2200 });
  s.mark('S3');
  s.caption('기능 → 세부 Task가 트리로 정리돼요');
  const tree = p.getByRole('button', { name: '펼치기/접기' }).first().locator('xpath=ancestor::*[contains(@class,"rounded")][1]');
  await s.wait(800);
  const toggles = p.getByRole('button', { name: '펼치기/접기' });
  await s.click(toggles.first(), { after: 900 });
  await s.click(toggles.first(), { after: 900 });
  s.caption('필요한 Task는 바로 추가할 수 있어요');
  const dashRow = p.getByText('Dashboard', { exact: true }).last();
  await s.moveTo(dashRow, 700);
  await s.click(p.getByRole('button', { name: '"Dashboard" 하위 Task 추가' }), { after: 900 });
  const dlg = p.getByRole('dialog');
  await s.type(dlg.getByPlaceholder('예: Task Tree UI 렌더링'), 'Discord 일일 요약 알림', 60);
  await s.wait(500);
  await s.click(dlg.getByRole('button', { name: '추가', exact: true }), { after: 1300 });
  s.caption('Task를 누르면 상태·담당자·연결된 Issue를 한눈에', true);
  const created = p.getByRole('tree').getByText('Discord 일일 요약 알림').first().or(p.getByText('Discord 일일 요약 알림').first()).first();
  await s.center(created, 900);
  await s.click(created, { after: 1200 });
  const detail = p.getByText('Task 이름', { exact: true }).first().locator('xpath=ancestor::*[contains(@class,"rounded")][1]');
  const db = await detail.boundingBox();
  s.zoom([Math.max(0, db.x + db.width - 660), Math.max(0, db.y - 60), 680, 382.5]);
  await s.wait(2600);
  s.zoom(null);
  await s.wait(800);
  s.mark('end:S3');
  await s.stop();
})();
