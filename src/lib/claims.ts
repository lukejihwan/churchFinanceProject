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

// 영수증 표시는 저장된 사유가 아니라 실제로 붙어 있는 영수증 수로 정한다.
// 저장된 사유는 영수증을 나중에 추가해도 처음 기록으로 DB에 남는다.
//   - 영수증이 1장 이상이면 사유가 남아 있어도 "영수증 N장"
//   - 영수증이 없고 사유가 있으면 "영수증 없음"
//   - 영수증이 없고 사유도 없으면(예: 마지막 영수증을 지운 경우) "영수증 없음 · 사유 미입력" 경고
export type ReceiptState = { kind: "has" | "none" | "missing_reason"; label: string };

export function receiptState(receiptCount: number, noReceiptReason: string | null): ReceiptState {
  if (receiptCount > 0) return { kind: "has", label: `영수증 ${receiptCount}장` };
  if (noReceiptReason?.trim()) return { kind: "none", label: "영수증 없음" };
  return { kind: "missing_reason", label: "영수증 없음 · 사유 미입력" };
}
