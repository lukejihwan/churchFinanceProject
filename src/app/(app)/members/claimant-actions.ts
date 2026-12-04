"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getLedgerContext, isTreasurer } from "@/lib/ledger";

// 청구 항목 지정·조회 범위 변경·해제. 모두 로그인한 회계담당 권한으로 처리해
// DB 권한 규칙(자기 부서만)과 검증(같은 부서의 항목·구성원만)이 그대로 적용된다.

type Scope = "own" | "category";

function parseScope(value: FormDataEntryValue | null): Scope | null {
  return value === "own" || value === "category" ? value : null;
}

function back(memberId: string, params: { error?: string; ok?: string }): never {
  redirect(`/members/${memberId}?${new URLSearchParams(params as Record<string, string>).toString()}`);
}

async function requireTreasurer() {
  const ctx = await getLedgerContext();
  if (!isTreasurer(ctx.role)) redirect("/");
  return ctx;
}

function friendly(message: string): string {
  if (message.includes("duplicate key") || message.includes("category_claimants_category_id_user_id_key")) {
    return "이미 지정된 항목입니다. 조회 범위를 바꾸려면 아래 목록에서 바꾸세요.";
  }
  return message;
}

export async function addClaimant(formData: FormData) {
  const ctx = await requireTreasurer();
  const memberId = String(formData.get("member_id"));
  const userId = String(formData.get("user_id"));
  const categoryId = String(formData.get("category_id") ?? "");
  const scope = parseScope(formData.get("view_scope"));
  if (!categoryId) back(memberId, { error: "항목을 고르세요." });
  if (!scope) back(memberId, { error: "조회 범위를 고르세요." });

  const supabase = await createClient();
  const { error } = await supabase
    .from("category_claimants")
    .insert({ ledger_id: ctx.ledgerId, category_id: categoryId, user_id: userId, view_scope: scope });
  if (error) back(memberId, { error: friendly(error.message) });
  revalidatePath(`/members/${memberId}`);
  revalidatePath("/members");
  back(memberId, { ok: "청구 항목을 지정했습니다." });
}

export async function changeClaimantScope(formData: FormData) {
  const ctx = await requireTreasurer();
  const memberId = String(formData.get("member_id"));
  const claimantId = String(formData.get("claimant_id"));
  const scope = parseScope(formData.get("view_scope"));
  if (!scope) back(memberId, { error: "조회 범위를 고르세요." });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("category_claimants")
    .update({ view_scope: scope })
    .eq("id", claimantId)
    .eq("ledger_id", ctx.ledgerId)
    .select("id");
  if (error) back(memberId, { error: friendly(error.message) });
  if (!data?.length) back(memberId, { error: "지정 내역을 찾을 수 없습니다." });
  revalidatePath(`/members/${memberId}`);
  back(memberId, { ok: scope === "own" ? "본인 청구만 보도록 바꿨습니다." : "항목 전체 거래를 보도록 바꿨습니다." });
}

export async function removeClaimant(formData: FormData) {
  const ctx = await requireTreasurer();
  const memberId = String(formData.get("member_id"));
  const claimantId = String(formData.get("claimant_id"));

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("category_claimants")
    .delete()
    .eq("id", claimantId)
    .eq("ledger_id", ctx.ledgerId)
    .select("id");
  if (error) back(memberId, { error: friendly(error.message) });
  if (!data?.length) back(memberId, { error: "지정 내역을 찾을 수 없습니다." });
  revalidatePath(`/members/${memberId}`);
  revalidatePath("/members");
  back(memberId, { ok: "청구 항목 지정을 해제했습니다. 지금까지의 청구 기록은 남아 있습니다." });
}
