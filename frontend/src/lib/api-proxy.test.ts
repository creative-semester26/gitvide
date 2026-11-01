import { describe, expect, it } from "vitest";
import {
  API_PROXY_TIMEOUT_MS,
  apiProxyRewrites,
  assertApiProxyConfig,
  normalizeBackendOrigin,
} from "@/lib/api-proxy";

describe("apiProxyRewrites", () => {
  it("BACKEND_ORIGIN이 없으면 프록시를 만들지 않는다(로컬 개발·MSW 그대로)", () => {
    expect(apiProxyRewrites(undefined)).toEqual([]);
    expect(apiProxyRewrites("")).toEqual([]);
  });

  it("/api/*를 백엔드의 /*로 전달한다(백엔드에는 /api 접두사가 없다)", () => {
    expect(apiProxyRewrites("https://gitvide-api.onrender.com")).toEqual([
      { source: "/api/:path*", destination: "https://gitvide-api.onrender.com/:path*" },
    ]);
  });

  it("끝 슬래시는 떼고 출처만 쓴다", () => {
    expect(apiProxyRewrites("https://gitvide-api.onrender.com/")[0].destination).toBe(
      "https://gitvide-api.onrender.com/:path*"
    );
  });

  it("로컬에서 프록시 구조를 연습할 수 있게 localhost는 http를 허용한다", () => {
    expect(apiProxyRewrites("http://localhost:4000")[0].destination).toBe("http://localhost:4000/:path*");
    expect(apiProxyRewrites("http://127.0.0.1:4000")[0].destination).toBe("http://127.0.0.1:4000/:path*");
  });
});

describe("normalizeBackendOrigin", () => {
  it.each([
    ["gitvide-api.onrender.com", "scheme 없음"],
    ["https://gitvide-api.onrender.com/api", "경로가 붙음"],
    ["https://gitvide-api.onrender.com?x=1", "쿼리가 붙음"],
    ["https://user:pw@gitvide-api.onrender.com", "계정 정보가 붙음"],
    ["http://gitvide-api.onrender.com", "외부 주소에 http"],
    ["ftp://gitvide-api.onrender.com", "http(s)가 아님"],
  ])("%s는 거부한다 (%s)", (value) => {
    expect(() => normalizeBackendOrigin(value)).toThrow("BACKEND_ORIGIN");
  });
});

describe("assertApiProxyConfig", () => {
  it("base URL이 비었거나(MSW) 절대 주소(로컬 백엔드 직접 연결)면 통과한다", () => {
    expect(() => assertApiProxyConfig(undefined, undefined)).not.toThrow();
    expect(() => assertApiProxyConfig("", undefined)).not.toThrow();
    expect(() => assertApiProxyConfig("http://localhost:4000", undefined)).not.toThrow();
  });

  it("/api와 BACKEND_ORIGIN을 함께 설정하면 통과한다", () => {
    expect(() => assertApiProxyConfig("/api", "https://gitvide-api.onrender.com")).not.toThrow();
    expect(() => assertApiProxyConfig("/api/", "https://gitvide-api.onrender.com")).not.toThrow();
  });

  it("/api인데 BACKEND_ORIGIN이 없으면 빌드를 막는다(모든 요청이 404가 되므로)", () => {
    expect(() => assertApiProxyConfig("/api", undefined)).toThrow("BACKEND_ORIGIN");
  });

  it("프록시 경로와 다른 상대 경로는 막는다", () => {
    expect(() => assertApiProxyConfig("/backend", "https://gitvide-api.onrender.com")).toThrow("/api");
  });

  it.each([
    ["C:/Program Files/Git/api", "Windows Git Bash가 /api를 경로로 바꾼 값"],
    ["localhost:4000", "scheme 없는 주소"],
    ["api", "슬래시 없는 상대 경로"],
  ])("%s처럼 깨진 값은 막는다 (%s)", (value) => {
    expect(() => assertApiProxyConfig(value, "https://gitvide-api.onrender.com")).toThrow(
      "NEXT_PUBLIC_API_BASE_URL"
    );
  });
});

it("프록시 타임아웃은 Next 기본값(30초)보다 길다", () => {
  expect(API_PROXY_TIMEOUT_MS).toBeGreaterThan(30_000);
});
