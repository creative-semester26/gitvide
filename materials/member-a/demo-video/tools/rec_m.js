// 세션 M: 모바일 Dashboard 5초 조작
const { session } = require('./rec');
(async () => {
  const s = await session('M', { width: 390, height: 844, dpr: 2, mobile: true });
  const p = s.page;
  await s.login();
  await s.go('/projects/1/dashboard');
  await s.startRec();
  s.mark('M');
  await s.wait(700);
  await p.evaluate(() => window.scrollBy({ top: 620, behavior: 'smooth' }));
  await s.wait(1300);
  await p.evaluate(() => window.scrollBy({ top: 520, behavior: 'smooth' }));
  await s.wait(900);
  await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await s.wait(700);
  const menu = p.getByRole('button', { name: '메뉴 열기' });
  const b = await menu.boundingBox();
  s.page; // tap
  require('fs');
  await s.click(menu, { ms: 10, after: 900 });
  await s.click(p.getByRole('link', { name: 'Task Tree' }).last(), { ms: 10, after: 900 });
  s.mark('end:M');
  await s.stop();
})();
