import { apiGet } from "@/lib/api";
import type { Member } from "@/lib/domains/member";

/**
 * 팀 구성원 조회. 현재 팀 구성은 프로젝트와 무관하게 고정 4인이라
 * 프로젝트 비종속 경로(`/api/members`)를 쓴다. 프로젝트별 담당 현황(assignedCount·
 * completionRate)이 필요하면 projectApi.members()를 대신 쓴다.
 */
export const memberApi = {
  list() {
    return apiGet<Member[]>("/api/members");
  },
};
