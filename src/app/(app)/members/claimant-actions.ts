"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getLedgerContext, isTreasurer } from "@/lib/ledger";

// 구성원 한 명의 청구 항목 지정을 체크한 목록과 똑같이 맞춘다.
// 추가·삭제·조회 범위 변경은 DB 함수 set_claimant_categories 가 한 번에 처리하고,
// 권한 검사(해당 장부의 회계담당 또는 전체 관리자)도 함수 안에서 한다.
// 조회 범위 선택은 화면에서 숨겼으므로 모든 항목을 '본인 청구만'(own)으로 보낸다.

type SaveResult = { added?: number; removed?: number; changed?: number; merged?: number };

function back(memberId: string, params: Record<string, string>): never {
  redirect(`/members/${memberId}?${new URLSearchParams(params).toString()}`);
}

function summaryText(r: SaveResult): string {
  const added = r.added ?? 0;
  const removed = r.removed ?? 0;
  const merged = r.merged ?? 0;
  const parts: string[] = [];
  if (added > 0) parts.push(`${added}개 추가`);
  if (removed > 0) parts.push(`${removed}개 해제`);
  if (merged > 0) parts.push(`상위 항목으로 합치기 ${merged}개`);
  return parts.length > 0 ? `청구 항목을 저장했습니다. ${parts.join(" · ")}` : "청구 항목을 저장했습니다.";
}

export async function saveClaimantCategories(formData: FormData) {
  const ctx = await getLedgerContext();
  if (!isTreasurer(ctx.role)) redirect("/claims");

  const memberId = String(formData.get("member_id") ?? "");
  const categoryIds = [...new Set(formData.getAll("category_id").map(String).filter(Boolean))];

  const supabase = await createClient();
  const { data: member } = await supabase
    .from("ledger_members")
    .select("id, user_id, role")
    .eq("id", memberId)
    .eq("ledger_id", ctx.ledgerId)
    .maybeSingle();
  if (!member) redirect("/members?error=" + encodeURIComponent("구성원을 찾을 수 없습니다."));
  if (member.role !== "member") {
    back(member.id, { error: "회계담당은 청구 항목을 따로 지정하지 않아도 됩니다." });
  }

  const { data, error } = await supabase.rpc("set_claimant_categories", {
    p_ledger_id: ctx.ledgerId,
    p_user_id: member.user_id,
    p_items: categoryIds.map((id) => ({ category_id: id, view_scope: "own" })),
  });
  if (error) back(member.id, { error: error.message });

  revalidatePath(`/members/${member.id}`);
  revalidatePath("/members");
  back(member.id, { ok: summaryText((data ?? {}) as SaveResult) });
}
