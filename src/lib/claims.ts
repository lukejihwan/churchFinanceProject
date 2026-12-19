export type ClaimStatus = "pending" | "approved" | "completed" | "rejected";

export const CLAIM_STATUS: Record<ClaimStatus, { label: string; className: string }> = {
  pending: { label: "처리 대기", className: "border border-line text-muted" },
  approved: { label: "이체 대기", className: "bg-accent-soft text-accent" },
  completed: { label: "완료", className: "bg-accent text-accent-fg" },
  rejected: { label: "반려", className: "bg-danger/10 text-danger" },
};

// 1단계 처리 흐름에서 대기 상태로 다루는 값 (기존 approved 데이터도 누락 없이 포함)
export function isPendingClaimStatus(status: ClaimStatus): boolean {
  return status === "pending" || status === "approved";
}
