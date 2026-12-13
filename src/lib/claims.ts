export type ClaimStatus = "pending" | "approved" | "completed" | "rejected";

export const CLAIM_STATUS: Record<ClaimStatus, { label: string; className: string }> = {
  pending: { label: "승인 대기", className: "border border-line text-muted" },
  approved: { label: "이체 대기", className: "bg-accent-soft text-accent" },
  completed: { label: "완료", className: "bg-accent text-accent-fg" },
  rejected: { label: "반려", className: "bg-danger/10 text-danger" },
};
