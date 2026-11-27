// 시연 녹화 도우미: CDP 스크린캐스트로 프레임 저장 + 페이지 안 가짜 커서/강조 + 자막·줌 이벤트 기록
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const BASE = 'http://localhost:3123';
const OUT = path.join(__dirname, '..', 'rec');

const OVERLAY = () => {
  const install = () => {
    if (document.getElementById('demo-ov')) return;
    const st = document.createElement('style');
    st.textContent = `
      nextjs-portal, [data-nextjs-toast], #__next-build-watcher { display: none !important; }
      #demo-ov { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; }
      #demo-cur { position: fixed; left: 0; top: 0; width: 26px; height: 26px; transform: translate(-100px,-100px);
        transition: transform 600ms cubic-bezier(.4,0,.2,1); filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
      .demo-rip { position: fixed; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%;
        background: rgba(22,163,74,.35); border: 2px solid rgba(22,163,74,.9); animation: demorip 600ms ease-out forwards; }
      @keyframes demorip { from { transform: scale(.3); opacity: 1 } to { transform: scale(1.6); opacity: 0 } }
      .demo-ring { position: fixed; border: 4px solid #f59e0b; border-radius: 12px; box-shadow: 0 0 0 6px rgba(245,158,11,.18);
        animation: demoring 350ms ease-out; transition: opacity 300ms; }
      @keyframes demoring { from { transform: scale(1.08); opacity: 0 } to { transform: scale(1); opacity: 1 } }
    `;
    document.documentElement.appendChild(st);
    const ov = document.createElement('div');
    ov.id = 'demo-ov';
    ov.innerHTML = `<svg id="demo-cur" viewBox="0 0 24 24"><path d="M3 2l7.5 19 2.6-7.4L21 11z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    document.documentElement.appendChild(ov);
    const p = JSON.parse(sessionStorage.getItem('demo-cur') || 'null');
    if (p) { const c = ov.firstChild; c.style.transition = 'none'; c.style.transform = `translate(${p[0]}px,${p[1]}px)`; requestAnimationFrame(() => (c.style.transition = '')); }
  };
  window.__demo = {
    move(x, y, ms = 600) {
      const c = document.getElementById('demo-cur');
      if (!c) return;
      c.style.transitionDuration = ms + 'ms';
      c.style.transform = `translate(${x}px,${y}px)`;
      sessionStorage.setItem('demo-cur', JSON.stringify([x, y]));
    },
    ripple(x, y) {
      const r = document.createElement('div');
      r.className = 'demo-rip'; r.style.left = x + 'px'; r.style.top = y + 'px';
      document.getElementById('demo-ov').appendChild(r);
      setTimeout(() => r.remove(), 700);
    },
    ring(x, y, w, h, ms) {
      const r = document.createElement('div');
      r.className = 'demo-ring';
      Object.assign(r.style, { left: x - 8 + 'px', top: y - 8 + 'px', width: w + 16 + 'px', height: h + 16 + 'px' });
      document.getElementById('demo-ov').appendChild(r);
      setTimeout(() => { r.style.opacity = '0'; setTimeout(() => r.remove(), 320); }, ms);
    },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
  new MutationObserver(() => install()).observe(document.documentElement, { childList: true });
};

async function session(name, { width = 1280, height = 720, dpr = 1.5, mobile = false } = {}) {
  const dir = path.join(OUT, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--force-device-scale-factor=' + dpr, '--hide-scrollbars'] });
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, colorScheme: 'light', locale: 'ko-KR',
    isMobile: mobile, hasTouch: mobile,
  });
  await ctx.addInitScript(() => localStorage.setItem('theme', 'light'));
  await ctx.addInitScript(OVERLAY);
  const page = await ctx.newPage();
  const frames = [];
  const events = [];
  let cdp = null;
  let n = 0;
  const now = () => Date.now() / 1000;

  const s = {
    page,
    async login() {
      await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
      await page.getByText('GitHub로 로그인').click();
      await page.waitForURL('**/projects');
      await page.waitForTimeout(800);
    },
    async go(p) {
      await page.goto(BASE + p, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1200);
    },
    async startRec() {
      cdp = await ctx.newCDPSession(page);
      cdp.on('Page.screencastFrame', async (f) => {
        const i = n++;
        fs.writeFileSync(path.join(dir, `f${String(i).padStart(5, '0')}.jpg`), Buffer.from(f.data, 'base64'));
        frames.push({ i, t: f.metadata.timestamp });
        try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch {}
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: width * dpr, maxHeight: height * dpr });
      // 첫 프레임 확보용으로 커서를 살짝 움직임
      await page.evaluate(() => document.body.style.setProperty('outline', '0px solid transparent'));
      await page.waitForTimeout(400);
    },
    mark(name) { events.push({ type: 'mark', name, t: now() }); },
    caption(text, top = false) { events.push({ type: 'caption', text, top, t: now() }); },
    zoom(rect, dur = 0.8) { events.push({ type: 'zoom', rect, dur, t: now() }); }, // rect: [x,y,w,h] CSS px or null
    async zoomTo(locator, pad = 40, minW = 760) {
      const b = await locator.boundingBox();
      let w = Math.max(b.width + pad * 2, minW);
      let h = w * height / width;
      if (b.height + pad * 2 > h) { h = b.height + pad * 2; w = h * width / height; }
      w = Math.min(w, width); h = Math.min(h, height);
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const x = Math.max(0, Math.min(width - w, cx - w / 2));
      const y = Math.max(0, Math.min(height - h, cy - h * 0.42));
      this.zoom([x, y, w, h]);
    },
    async center(locator, ms = 1000) {
      await locator.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      await page.waitForTimeout(ms);
    },
    async wait(ms) { await page.waitForTimeout(ms); },
    cur: [width * 0.55, height * 0.6],
    async moveXY(x, y, ms = 650) {
      events.push({ type: 'cursor', t: now(), from: this.cur, to: [x, y], dur: ms / 1000 });
      this.cur = [x, y];
      await page.mouse.move(x, y);
      await page.waitForTimeout(ms + 120);
    },
    async moveTo(locator, ms = 650) {
      await locator.scrollIntoViewIfNeeded();
      const b = await locator.boundingBox();
      const x = b.x + Math.min(b.width / 2, 60), y = b.y + b.height / 2;
      await this.moveXY(x, y, ms);
      return [x, y];
    },
    async click(locator, { ms = 650, after = 500 } = {}) {
      const [x, y] = await this.moveTo(locator, ms);
      events.push({ type: 'click', t: now(), x, y });
      await page.mouse.click(x, y);
      await page.waitForTimeout(after);
    },
    async type(locator, text, delay = 55) {
      await this.click(locator, { after: 200 });
      await locator.pressSequentially(text, { delay });
    },
    async ring(locator, ms = 1800) {
      const b = await locator.boundingBox();
      events.push({ type: 'ring', t: now(), rect: [b.x, b.y, b.width, b.height], dur: ms / 1000 });
    },
    async scrollBy(dy, ms = 900) {
      await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'smooth' }), dy);
      await page.waitForTimeout(ms);
    },
    async stop() {
      await page.waitForTimeout(200);
      const end = now();
      if (cdp) await cdp.send('Page.stopScreencast');
      await page.waitForTimeout(300);
      fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ width, height, dpr, frames, events, end }, null, 1));
      await browser.close();
      console.log(name, 'frames', frames.length, 'dur', (end - frames[0].t).toFixed(1), 'fps', (frames.length / (end - frames[0].t)).toFixed(1));
    },
  };
  return s;
}

module.exports = { session };
