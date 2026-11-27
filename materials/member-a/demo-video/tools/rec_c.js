// 세션 C: 멈춘 Task → Issue 만들기 → PR 매핑 추천 → 동기화·Dashboard → 설정 (프로젝트 1, 상태 유지)
const { session } = require('./rec');
(async () => {
  const s = await session('C');
  const p = s.page;
  await s.login();
  await s.go('/projects/1/dashboard');
  await s.startRec();

  // S4 멈춘 Task
  s.mark('S4');
  await s.wait(600);
  const stalled = p.locator('section, div').filter({ hasText: /^멈춘 Task/ }).first();
  const stalledCard = p.getByText('멈춘 Task', { exact: false }).first().locator('xpath=ancestor::*[contains(@class,"rounded")][1]');
  s.caption('진행 중인데 연결된 Issue·PR이 없는 Task를 찾아 줍니다');
  await s.zoomTo(stalledCard, 30, 900);
  await s.wait(900);
  await s.ring(stalledCard, 2200);
  await s.moveTo(p.getByText('진행률 차트 컴포넌트').first());
  await s.wait(1600);
  s.zoom(null);
  await s.wait(900);
  s.mark('end:S4');

  // 화면 밖 이동
  await s.click(p.getByRole('link', { name: 'Issue / PR' }).first(), { after: 1500 });

  // S5 Task로 Issue 만들기
  s.mark('S5');
  await s.wait(500);
  s.caption('Task를 골라 GitHub Issue를 바로 만듭니다');
  await s.click(p.getByRole('button', { name: 'Task로 Issue 만들기' }), { after: 900 });
  await s.click(p.getByRole('dialog').getByText('진행률 차트 컴포넌트', { exact: true }).last(), { after: 500 });
  await s.click(p.getByRole('button', { name: '다음', exact: true }), { after: 1000 });
  s.caption('AI가 Task 내용으로 Issue 본문을 써 줍니다');
  const dlg = p.getByRole('dialog');
  await s.click(dlg.getByRole('button', { name: /AI로 (초안 쓰기|다시 쓰기)/ }), { after: 2000 });
  await s.zoomTo(dlg, 10, 1050);
  await s.wait(600);
  await s.click(dlg.getByRole('button', { name: '미리보기' }).first(), { after: 1600 });
  await s.scrollBy(0, 10);
  s.caption('미리보기로 확인하고 만들면 Task와 바로 연결돼요');
  await s.click(dlg.getByRole('button', { name: 'GitHub에 Issue 만들기' }), { after: 1800 });
  const confirm = dlg.getByRole('button', { name: '그래도 만들기' });
  if (await confirm.count()) await s.click(confirm, { after: 1800 });
  await s.wait(800);
  s.zoom(null);
  await s.click(p.getByRole('dialog').getByRole('button', { name: '닫기' }).last(), { after: 800 });
  s.mark('end:S5');

  // S6 매핑 추천
  s.mark('S6');
  const sug = p.getByText(/추천 연결/).first().locator('xpath=ancestor::*[contains(@class,"rounded")][1]');
  s.caption('PR 내용을 보고 어느 Task의 작업인지 추천해 줍니다');
  await s.zoomTo(sug, 20, 900);
  await s.wait(800);
  const row41 = p.getByText('feat(chart): 진행률 차트 컴포넌트 색 토큰 적용').first();
  await s.moveTo(row41);
  await s.wait(900);
  const connect = p.getByRole('button', { name: '연결', exact: true });
  await s.click(connect.nth(2), { after: 1400 });
  s.caption('확인하고 [연결]만 누르면 끝');
  await s.wait(1200);
  s.zoom(null);
  await s.wait(700);
  s.mark('end:S6');

  await s.click(p.getByRole('link', { name: 'Dashboard' }).first(), { after: 1800 });

  // S7 동기화 · Dashboard
  s.mark('S7');
  s.caption('버튼 한 번으로 GitHub 상태를 가져와 진행률을 다시 계산합니다');
  const syncBtn = p.getByRole('button', { name: /GitHub 동기화/ });
  await s.zoomTo(syncBtn.locator('xpath=ancestor::div[1]/..'), 30, 1000);
  await s.wait(700);
  await s.click(syncBtn, { after: 2500 });
  s.zoom(null);
  await s.wait(600);
  s.caption('진행률이 왜 이 숫자인지 근거도 볼 수 있어요');
  await s.click(p.getByRole('button', { name: '근거 보기' }), { after: 2600 });
  await p.keyboard.press('Escape');
  await s.wait(700);
  s.caption('기능별 진행도와 팀원별 업무량을 한눈에');
  await s.center(p.getByText('기능별 진행도').first(), 1600);
  await s.wait(1200);
  await s.center(p.getByText('팀원별 업무량').first(), 1600);
  const warn = p.getByText(/팀 평균의/).first();
  await s.wait(400);
  if (await warn.count()) { s.caption('한 사람에게 일이 몰리면 먼저 알려 줘요', true); await s.ring(warn, 2200); await s.wait(2400); }
  s.mark('end:S7');

  await p.evaluate(() => window.scrollTo(0, 0));
  await s.click(p.getByRole('link', { name: '설정' }).first(), { after: 1800 });

  // S8 설정
  s.mark('S8');
  s.caption('마감일을 정하면 남은 날을 계속 보여 줘요');
  const due = p.getByText('마감일', { exact: true }).first().locator('xpath=ancestor::*[contains(@class,"rounded")][1]');
  await s.center(due, 900);
  await s.zoomTo(due, 30, 900);
  await s.wait(900);
  const dday = p.getByText(/^D-\d+/).first();
  if (await dday.count()) await s.ring(dday, 1600);
  await s.wait(1800);
  s.caption('매일 아침 9시, 팀 Discord 채널로 진행 요약을 보내요');
  const disc = p.getByText('Discord 일일 요약', { exact: true }).first().locator('xpath=ancestor::*[contains(@class,"rounded")][1]');
  s.zoom(null, 0.5);
  await s.center(disc, 1000);
  await s.zoomTo(disc, 30, 900);
  await s.wait(2800);
  s.zoom(null);
  await s.wait(900);
  s.mark('end:S8');
  await s.stop();
})();
