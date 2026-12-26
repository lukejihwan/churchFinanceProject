"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getLedgerContext, LEDGER_COOKIE } from "@/lib/ledger";

export type NewLedgerState = { error?: string };

const LEDGER_NAME_MAX = 50;

function friendly(message: string): string {
  if (message.includes("전체 관리자 또는 회계담당만")) {
    return "새 장부는 전체 관리자 또는 회계담당만 만들 수 있습니다.";
  }
  if (message.includes("장부 이름을 입력")) return "장부 이름을 입력하세요.";
  if (message.includes("ledgers_name_check")) return "장부 이름을 입력하세요.";
  if (message.includes("Could not find the function") || message.includes("schema cache")) {
    return "새 장부 만들기 기능이 아직 DB에 적용되지 않았습니다. 관리자에게 문의하세요.";
  }
  return `장부를 만들지 못했습니다: ${message}`;
}

// 새 장부(부서)를 만들고, 만든 장부로 바로 전환한다.
export async function createLedger(_prev: NewLedgerState, formData: FormData): Promise<NewLedgerState> {
  const ctx = await getLedgerContext();
  if (!ctx.canCreateLedger) {
    return { error: "새 장부는 전체 관리자 또는 회계담당만 만들 수 있습니다." };
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "장부 이름을 입력하세요." };
  if (name.length > LEDGER_NAME_MAX) return { error: `장부 이름은 ${LEDGER_NAME_MAX}자까지 입력할 수 있습니다.` };

  const supabase = await createClient();
  // 권한·이름 검사는 DB 함수가 다시 한다. 회계연도 시작 월은 DB 기본값(12)을 쓴다.
  const { data: newId, error } = await supabase.rpc("create_ledger", { p_name: name });
  if (error || !newId) {
    return { error: friendly(error?.message ?? "알 수 없는 오류") };
  }

  // 장부 전환(selectLedger)과 같은 쿠키 이름·옵션으로 새 장부를 선택한다.
  const cookieStore = await cookies();
  cookieStore.set(LEDGER_COOKIE, String(newId), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
  redirect("/");
}
