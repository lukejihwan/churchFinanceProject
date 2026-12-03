"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getLedgerContext, LEDGER_COOKIE } from "@/lib/ledger";

// 선택한 부서를 쿠키에 저장한다. 볼 수 없는 부서는 무시한다(권한은 DB가 다시 막는다).
export async function selectLedger(formData: FormData) {
  const id = String(formData.get("ledger_id") ?? "");
  const ctx = await getLedgerContext();
  if (ctx.ledgers.some((l) => l.id === id)) {
    const cookieStore = await cookies();
    cookieStore.set(LEDGER_COOKIE, id, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  }
  redirect("/");
}
