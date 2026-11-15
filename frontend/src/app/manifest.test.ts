import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

/** PWA 설치 지원(11회차 D, 여유 시). 서비스 워커·오프라인·푸시는 넣지 않는다. */
describe("manifest", () => {
  it("앱 이름·시작 주소·독립 실행 방식을 정한다", () => {
    const m = manifest();
    expect(m.name).toBe("GitVide");
    expect(m.short_name).toBe("GitVide");
    expect(m.start_url).toBe("/projects");
    expect(m.display).toBe("standalone");
  });

  it("192·512px PNG 아이콘을 둔다", () => {
    const icons = manifest().icons ?? [];
    expect(icons.map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    expect(icons.every((i) => i.type === "image/png" && i.src.startsWith("/icons/"))).toBe(true);
  });
});
