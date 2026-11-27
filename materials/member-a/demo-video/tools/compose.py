"""GitVide 시연 영상 합성: 녹화 프레임 + 줌/커서/자막 + 문구 카드 + 모바일 장면 → mp4"""
import json
import math
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

BASE = Path(__file__).parent
REC = BASE / "rec"
W, H = 1920, 1080
FPS = 30
GREEN = (22, 163, 74)
INK = (17, 24, 39)
GRAY = (107, 114, 128)
BG = (255, 255, 255)
NOTO = "C:/Windows/Fonts/NotoSansKR-VF.ttf"


@lru_cache(None)
def font(size, weight="Bold"):
    f = ImageFont.truetype(NOTO, size)
    try:
        f.set_variation_by_name(weight)
    except Exception:
        pass
    return f


def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def ease_out(x):
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


# ---------------------------------------------------------------- 커서 이미지
def make_cursor(scale=1.0):
    s = int(44 * scale)
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    k = s / 24
    pts = [(3, 2), (10.5, 21), (13.1, 13.6), (21, 11)]
    pts = [(x * k, y * k) for x, y in pts]
    sh = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    ImageDraw.Draw(sh).polygon([(x + 1.5, y + 2.5) for x, y in pts], fill=(0, 0, 0, 90))
    sh = sh.filter(ImageFilter.GaussianBlur(2))
    im = Image.alpha_composite(im, sh)
    d = ImageDraw.Draw(im)
    d.polygon(pts, fill=(17, 17, 17, 255), outline=(255, 255, 255, 255), width=max(2, int(2 * scale)))
    return im


CURSOR = make_cursor(1.0)


# ---------------------------------------------------------------- 녹화 클립
class Session:
    def __init__(self, name):
        self.dir = REC / name
        m = json.loads((self.dir / "meta.json").read_text(encoding="utf-8"))
        self.w, self.h = m["width"], m["height"]
        self.frames = m["frames"]
        self.times = [f["t"] for f in self.frames]
        self.events = m["events"]
        self.marks = {e["name"]: e["t"] for e in self.events if e["type"] == "mark"}
        self._cache = (None, None)

    def frame_at(self, t):
        lo, hi = 0, len(self.times) - 1
        if t <= self.times[0]:
            idx = 0
        else:
            while lo < hi:
                mid = (lo + hi + 1) // 2
                if self.times[mid] <= t:
                    lo = mid
                else:
                    hi = mid - 1
            idx = lo
        if self._cache[0] != idx:
            im = Image.open(self.dir / f"f{self.frames[idx]['i']:05d}.jpg").convert("RGB")
            self._cache = (idx, im)
        return self._cache[1]

    def zoom_rect(self, t):
        full = [0.0, 0.0, float(self.w), float(self.h)]
        cur = full
        for e in self.events:
            if e["type"] != "zoom" or e["t"] > t:
                continue
            target = e["rect"] or full
            k = ease((t - e["t"]) / e["dur"])
            cur = [a + (b - a) * k for a, b in zip(cur, target)]
        return cur

    def cursor_pos(self, t):
        pos = None
        for e in self.events:
            if e["type"] != "cursor" or e["t"] > t:
                continue
            k = ease((t - e["t"]) / e["dur"])
            pos = [a + (b - a) * k for a, b in zip(e["from"], e["to"])]
        return pos

    def caption(self, t, t0):
        cur, since, top = None, None, False
        for e in self.events:
            if e["type"] == "caption" and t0 - 0.05 <= e["t"] <= t:
                cur, since, top = e["text"], e["t"], e.get("top", False)
        return cur, since, top


def render_clip(sess, start, end, out, mobile=None):
    """sess의 [start, end] 구간을 30fps 프레임으로 out(callback)에 보냄"""
    n = int((end - start) * FPS)
    for i in range(n):
        t = start + i / FPS
        rel = i / FPS
        src = sess.frame_at(t)
        if mobile:
            frame = mobile(sess, src, t, rel, end - start)
        else:
            frame = app_frame(sess, src, t, start)
        # 앞뒤 0.25초 흰 화면으로 페이드
        a = min(1.0, rel / 0.25, (end - start - rel) / 0.25)
        if a < 1:
            frame = Image.blend(Image.new("RGB", (W, H), BG), frame, max(0.0, a))
        out(frame)


def app_frame(sess, src, t, t0):
    x, y, w, h = sess.zoom_rect(t)
    k = src.width / sess.w
    frame = src.crop((int(x * k), int(y * k), int((x + w) * k), int((y + h) * k))).resize((W, H), Image.LANCZOS)
    sc = W / w

    def m(px, py):
        return ((px - x) * sc, (py - y) * sc)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # 강조 테두리
    for e in sess.events:
        if e["type"] == "ring" and e["t"] <= t <= e["t"] + e["dur"]:
            r = t - e["t"]
            a = min(1.0, r / 0.3, (e["dur"] - r) / 0.3)
            grow = (1 - ease_out(r / 0.35)) * 14
            rx, ry, rw, rh = e["rect"]
            x0, y0 = m(rx - 8, ry - 8)
            x1, y1 = m(rx + rw + 8, ry + rh + 8)
            d.rounded_rectangle([x0 - grow, y0 - grow, x1 + grow, y1 + grow], 16, outline=(245, 158, 11, int(255 * a)), width=6)
    # 클릭 물결
    for e in sess.events:
        if e["type"] == "click" and e["t"] <= t <= e["t"] + 0.6:
            r = (t - e["t"]) / 0.6
            cx, cy = m(e["x"], e["y"])
            rad = 14 + 40 * ease_out(r)
            a = int(200 * (1 - r))
            d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(22, 163, 74, a // 3), outline=(22, 163, 74, a), width=4)
    frame = Image.alpha_composite(frame.convert("RGBA"), ov)
    # 커서
    pos = sess.cursor_pos(t)
    if pos:
        cx, cy = m(*pos)
        press = any(e["type"] == "click" and 0 <= t - e["t"] <= 0.15 for e in sess.events)
        cur = CURSOR if not press else CURSOR.resize((int(CURSOR.width * 0.86),) * 2)
        frame.alpha_composite(cur, (int(cx - 5), int(cy - 3)))
    # 자막
    text, since, top = sess.caption(t, t0)
    if text:
        frame = draw_caption(frame, text, t - since, top)
    return frame.convert("RGB")


def draw_caption(frame, text, age, top=False):
    a = ease_out(age / 0.3)
    f = font(44, "Bold")
    d = ImageDraw.Draw(frame)
    tw = d.textlength(text, font=f)
    bw, bh = tw + 80, 92
    x0 = (W - bw) / 2
    y0 = (120 if top else H - 140) + (1 - a) * 16
    box = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bd = ImageDraw.Draw(box)
    bd.rounded_rectangle([x0, y0, x0 + bw, y0 + bh], 20, fill=(17, 24, 39, int(225 * a)))
    bd.text((W / 2, y0 + bh / 2 - 3), text, font=f, fill=(255, 255, 255, int(255 * a)), anchor="mm")
    return Image.alpha_composite(frame, box)


# ---------------------------------------------------------------- 문구 카드
def draw_line(base, xy, parts, size, alpha, anchor="mm", weight="Black"):
    """parts: [(text, color)] 를 한 줄로. xy는 줄의 가운데(anchor mm) 또는 왼쪽 가운데(lm)."""
    f = font(size, weight)
    d = ImageDraw.Draw(base)
    total = sum(d.textlength(t, font=f) for t, _ in parts)
    x = xy[0] - total / 2 if anchor == "mm" else xy[0]
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    for t, c in parts:
        ld.text((x, xy[1]), t, font=f, fill=c + (int(255 * alpha),), anchor="lm")
        x += d.textlength(t, font=f)
    base.alpha_composite(layer)


def title_card(label, lines, dur=2.3, sub=None):
    """lines: [[(text,color),...], ...]"""
    frames = []
    n = int(dur * FPS)
    for i in range(n):
        t = i / FPS
        im = Image.new("RGBA", (W, H), BG + (255,))
        total_h = len(lines) * 130
        y0 = H / 2 - total_h / 2 + 65
        if label:
            a = ease_out(t / 0.4)
            draw_line(im, (W / 2, y0 - 110 + (1 - a) * 20), [(label, GREEN)], 34, a, weight="Bold")
        for j, parts in enumerate(lines):
            a = ease_out((t - 0.12 - j * 0.14) / 0.45)
            draw_line(im, (W / 2, y0 + j * 130 + (1 - a) * 40), parts, 96, a)
        if sub:
            a = ease_out((t - 0.5) / 0.4)
            draw_line(im, (W / 2, y0 + len(lines) * 130 + 10), [(sub, GRAY)], 38, a, weight="Medium")
        out_a = min(1.0, (dur - t) / 0.25)
        if out_a < 1:
            im = Image.blend(Image.new("RGBA", (W, H), BG + (255,)), im, out_a)
        frames.append(im.convert("RGB"))
    return frames


ICON = Image.open(BASE / "src" / "icon.png").convert("RGBA")


def logo(im, cx, cy, a, size=150):
    ic = ICON.resize((size, size), Image.LANCZOS)
    mask = Image.new("L", ic.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size, size], size // 5, fill=int(255 * a))
    f = font(int(size * 0.78), "Black")
    tw = ImageDraw.Draw(im).textlength("GitVide", font=f)
    x0 = int(cx - (size + 36 + tw) / 2)
    im.paste(ic, (x0, int(cy - size / 2)), mask)
    draw_line(im, (x0 + size + 36, cy - 6), [("GitVide", INK)], int(size * 0.78), a, anchor="lm")


def hook():
    frames = []
    words = ["할 일 쪼개기", "Issue 정리", "진행률 계산"]
    dur = 9.5
    for i in range(int(dur * FPS)):
        t = i / FPS
        im = Image.new("RGBA", (W, H), BG + (255,))
        if t < 3.4:
            for j, w in enumerate(words):
                a = ease_out((t - 0.2 - j * 0.45) / 0.4)
                f = font(64, "Bold")
                tw = ImageDraw.Draw(im).textlength(w, font=f)
                cx = W / 2 + (j - 1) * 520
                cy = H / 2 - 40 + (1 - a) * 30
                chip = Image.new("RGBA", (W, H), (0, 0, 0, 0))
                ImageDraw.Draw(chip).rounded_rectangle([cx - tw / 2 - 44, cy - 62, cx + tw / 2 + 44, cy + 62], 62,
                                                       fill=(243, 244, 246, int(255 * a)))
                im.alpha_composite(chip)
                draw_line(im, (cx, cy - 4), [(w, INK)], 64, a, weight="Bold")
            a = ease_out((t - 1.8) / 0.4)
            draw_line(im, (W / 2, H / 2 + 140), [("매번 손으로 하고 있나요?", GRAY)], 52, a, weight="Medium")
            if t > 3.15:
                im = Image.blend(Image.new("RGBA", (W, H), BG + (255,)), im, max(0, (3.4 - t) / 0.25))
        elif t < 6.2:
            r = t - 3.4
            a1 = ease_out(r / 0.45)
            draw_line(im, (W / 2, H / 2 - 70 + (1 - a1) * 40), [("AI가 나누고,", INK)], 110, a1)
            a2 = ease_out((r - 0.6) / 0.45)
            draw_line(im, (W / 2, H / 2 + 80 + (1 - a2) * 40), [("GitHub", GREEN), ("이 채워 줍니다", INK)], 110, a2)
            if r > 2.55:
                im = Image.blend(Image.new("RGBA", (W, H), BG + (255,)), im, max(0, (2.8 - r) / 0.25))
        else:
            r = t - 6.2
            a = ease_out(r / 0.5)
            logo(im, W / 2, H / 2 - 50 + (1 - a) * 20, a)
            a2 = ease_out((r - 0.4) / 0.5)
            draw_line(im, (W / 2, H / 2 + 110), [("AI Task 분해 + 진행도 자동화 Dashboard", GREEN)], 46, a2, weight="Bold")
            if dur - t < 0.3:
                im = Image.blend(Image.new("RGBA", (W, H), BG + (255,)), im, max(0, (dur - t) / 0.3))
        frames.append(im.convert("RGB"))
    return frames


def outro():
    frames = []
    dur = 6.5
    for i in range(int(dur * FPS)):
        t = i / FPS
        im = Image.new("RGBA", (W, H), BG + (255,))
        if t < 3.2:
            a1 = ease_out((t - 0.1) / 0.45)
            draw_line(im, (W / 2, H / 2 - 70 + (1 - a1) * 40), [("레포만 연결하면,", INK)], 104, a1)
            a2 = ease_out((t - 0.6) / 0.45)
            draw_line(im, (W / 2, H / 2 + 80 + (1 - a2) * 40), [("계획부터 ", INK), ("진행도까지.", GREEN)], 104, a2)
            if t > 2.95:
                im = Image.blend(Image.new("RGBA", (W, H), BG + (255,)), im, max(0, (3.2 - t) / 0.25))
        else:
            r = t - 3.2
            a = ease_out(r / 0.5)
            logo(im, W / 2, H / 2 - 40, a, 170)
            a2 = ease_out((r - 0.4) / 0.5)
            draw_line(im, (W / 2, H / 2 + 120), [("창의설계 9조", GRAY)], 40, a2, weight="Medium")
            a3 = ease_out((r - 0.7) / 0.5)
            draw_line(im, (W / 2, H / 2 + 185 + (1 - a3) * 12), [("유혁상 · 김민오 · 이다혜 · 구가영", GRAY)], 34, a3, weight="Regular")
        frames.append(im.convert("RGB"))
    return frames


# ---------------------------------------------------------------- 모바일 장면
def mobile_frame(sess, src, t, rel, dur):
    im = Image.new("RGBA", (W, H), (236, 253, 245, 255))
    d = ImageDraw.Draw(im)
    # 배경 장식 원
    d.ellipse([-260, 560, 640, 1460], fill=(209, 250, 229, 255))
    d.ellipse([1500, -300, 2200, 400], fill=(220, 252, 231, 255))
    # 폰
    sh = 900
    sw = int(sh * sess.w / sess.h)
    px, py = 330, (H - sh) // 2
    a = ease_out(rel / 0.5)
    py += int((1 - a) * 40)
    bez = 16
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([px - bez + 10, py - bez + 24, px + sw + bez + 10, py + sh + bez + 24], 70, fill=(6, 78, 59, 70))
    im.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(24)))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([px - bez, py - bez, px + sw + bez, py + sh + bez], 66, fill=(17, 24, 39, 255))
    scr = src.resize((sw, sh), Image.LANCZOS).convert("RGBA")
    # 탭 표시
    ov = ImageDraw.Draw(scr)
    for e in sess.events:
        if e["type"] == "click" and e["t"] <= t <= e["t"] + 0.6:
            r = (t - e["t"]) / 0.6
            cx, cy = e["x"] * sw / sess.w, e["y"] * sh / sess.h
            rad = 18 + 26 * ease_out(r)
            al = int(220 * (1 - r))
            ov.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(22, 163, 74, al // 3), outline=(22, 163, 74, al), width=4)
    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, sw, sh], 52, fill=255)
    im.paste(scr, (px, py), mask)
    # 오른쪽 문구
    tx = 1000
    a1 = ease_out((rel - 0.2) / 0.45)
    draw_line(im, (tx, 380), [("모바일", GREEN)], 38, a1, anchor="lm", weight="Bold")
    a2 = ease_out((rel - 0.35) / 0.45)
    draw_line(im, (tx, 480 + (1 - a2) * 30), [("어디서든", INK)], 100, a2, anchor="lm")
    a3 = ease_out((rel - 0.5) / 0.45)
    draw_line(im, (tx, 610 + (1 - a3) * 30), [("팀 진행 상황", GREEN), ("을", INK)], 100, a3, anchor="lm")
    draw_line(im, (tx, 740 + (1 - a3) * 30), [("한눈에", INK)], 100, a3, anchor="lm")
    return im.convert("RGB")


# ---------------------------------------------------------------- 조립
def main(preview=False):
    ff = subprocess.check_output([sys.executable, "-c", "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"], text=True).strip()
    out_path = BASE / ("preview.mp4" if preview else "GitVide_demo.mp4")
    proc = subprocess.Popen([ff, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                             "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out_path)],
                            stdin=subprocess.PIPE)
    count = [0]
    stills = BASE / "stills"
    stills.mkdir(exist_ok=True)

    def out(im):
        if preview and count[0] % 15:
            count[0] += 1
            return
        proc.stdin.write(im.tobytes())
        count[0] += 1

    def frames(lst):
        for f in lst:
            out(f)

    A, C, M = Session("A"), Session("C"), Session("M")

    def clip(s, name, pad_end=0.0):
        render_clip(s, s.marks[name], s.marks["end:" + name] + pad_end, out)

    plan = [
        ("hook", lambda: frames(hook())),
        ("t1", lambda: frames(title_card("01 · 시작", [[("GitHub ", GREEN), ("로그인 한 번", INK)]]))),
        ("S1", lambda: clip(A, "S1")),
        ("t2", lambda: frames(title_card("02 · 프로젝트 만들기", [[("레포만 고르면", INK)], [("AI", GREEN), ("가 소개를 써요", INK)]]))),
        ("S2", lambda: clip(A, "S2")),
        ("t3", lambda: frames(title_card("03 · AI Task 분해", [[("기능을 ", INK), ("Task 트리", GREEN), ("로", INK)]], sub="설명만 적으면 AI가 세부 Task까지 나눠요"))),
        ("S3", lambda: clip(A, "S3")),
        ("t4", lambda: frames(title_card("04 · 멈춘 Task", [[("놓친 일", GREEN), ("을 먼저 알려줘요", INK)]], sub="일주일 뒤, 팀 프로젝트 Dashboard"))),
        ("S4", lambda: clip(C, "S4")),
        ("t5", lambda: frames(title_card("05 · Issue 만들기", [[("Task", GREEN), ("에서 바로 ", INK), ("Issue", GREEN), ("로", INK)]]))),
        ("S5", lambda: clip(C, "S5")),
        ("t6", lambda: frames(title_card("06 · 자동 매핑", [[("이 PR, ", INK), ("어느 Task", GREEN), ("일까?", INK)]], sub="PR 내용과 브랜치 이름으로 AI가 찾아 줘요"))),
        ("S6", lambda: clip(C, "S6")),
        ("t7", lambda: frames(title_card("07 · 진행도 자동화", [[("버튼 하나로 ", INK), ("진행률 갱신", GREEN)]]))),
        ("S7", lambda: clip(C, "S7")),
        ("t8", lambda: frames(title_card("08 · 설정", [[("마감일", GREEN), ("과 ", INK), ("Discord 요약", GREEN), ("까지", INK)]]))),
        ("S8", lambda: clip(C, "S8")),
        ("mobile", lambda: render_clip(M, M.marks["M"], M.marks["end:M"], out, mobile=mobile_frame)),
        ("outro", lambda: frames(outro())),
    ]
    only = set(sys.argv[2:]) if len(sys.argv) > 2 else None
    for name, fn in plan:
        if only and name not in only:
            continue
        start = count[0]
        fn()
        print(f"{name}: {(count[0] - start) / FPS:.1f}s", flush=True)
    proc.stdin.close()
    proc.wait()
    print("total", count[0] / FPS, "s ->", out_path)


if __name__ == "__main__":
    main(preview=len(sys.argv) > 1 and sys.argv[1] == "preview")
