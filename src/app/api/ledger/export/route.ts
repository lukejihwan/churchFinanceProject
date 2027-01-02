import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { LEDGER_COOKIE, isTreasurer, type Role } from "@/lib/ledger";
import {
  currentFiscalYear,
  fiscalYearRange,
  normalizeStartMonth,
} from "@/lib/fiscal-year";
import { getCategoryPaths } from "@/lib/ledger";
import {
  buildLedgerWorkbook,
  safeFileName,
  type ExportEntry,
} from "@/lib/ledger-export";

export const dynamic = "force-dynamic";

const ENTRY_COLUMNS =
  "id, posted_on, occurred_on, kind, kind_label, direction, category_id, category_path, description, memo, amount, signed_amount, running_balance, created_by";
const PAGE_SIZE = 1000;
const IN_CHUNK = 200;

function jsonError(status: number, message: string) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// 회계담당(또는 전체 관리자)만 쓸 수 있는 회계연도 장부 엑셀 다운로드.
// 화면용 권한 함수와 달리 HTML 화면으로 보내지 않고 JSON 오류(401/403)를 돌려준다.
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return jsonError(401, "로그인이 필요합니다.");

  // 지금 선택한 부서(장부)를 화면과 같은 규칙(쿠키 → 볼 수 있는 첫 부서)으로 정한다.
  const [{ data: superRow }, { data: memberships }, { data: visible, error: ledgersError }] =
    await Promise.all([
      supabase.from("super_admins").select("user_id").eq("user_id", userId).maybeSingle(),
      supabase.from("ledger_members").select("role, ledger_id").eq("user_id", userId),
      supabase
        .from("ledgers")
        .select("id, name, fiscal_year_start_month")
        .order("created_at"),
    ]);
  if (ledgersError) return jsonError(500, "장부 정보를 불러오지 못했습니다.");

  const ledgers = (visible ?? []) as { id: string; name: string; fiscal_year_start_month: number }[];
  if (ledgers.length === 0) return jsonError(403, "볼 수 있는 장부가 없습니다.");
  const wanted = (await cookies()).get(LEDGER_COOKIE)?.value;
  const ledger = ledgers.find((l) => l.id === wanted) ?? ledgers[0];

  const isSuperAdmin = Boolean(superRow);
  const memberRole = (memberships ?? []).find((m) => m.ledger_id === ledger.id)?.role as Role | undefined;
  const role: Role = isSuperAdmin ? "super_admin" : (memberRole ?? "member");
  if (!isTreasurer(role)) return jsonError(403, "회계담당만 엑셀을 내려받을 수 있습니다.");

  const startMonth = normalizeStartMonth(ledger.fiscal_year_start_month);
  const yearParam = request.nextUrl.searchParams.get("year");
  if (yearParam !== null && !/^\d{4}$/.test(yearParam)) {
    return jsonError(400, "연도 형식이 올바르지 않습니다.");
  }
  const year = yearParam !== null ? Number(yearParam) : currentFiscalYear(startMonth);
  if (year < 1) return jsonError(400, "연도 형식이 올바르지 않습니다.");
  const { start, end } = fiscalYearRange(year, startMonth);

  try {
    // 거래 유형: 보고서 집계 대상 여부 (비활성 유형도 과거 거래에 쓰였을 수 있어 모두 읽는다)
    const kindsRes = await supabase.from("transaction_kinds").select("code, counts_in_report");
    if (kindsRes.error) throw kindsRes.error;
    const reportedKinds = new Set(
      (kindsRes.data ?? []).filter((k) => k.counts_in_report).map((k) => k.code as string),
    );

    // 전년 이월 잔액: 회계연도 시작 전 마지막 거래의 누적 잔액
    const openingRes = await supabase
      .from("ledger_entries")
      .select("running_balance")
      .eq("ledger_id", ledger.id)
      .lt("posted_on", start)
      .order("posted_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (openingRes.error) throw openingRes.error;
    const openingBalance = Number(openingRes.data?.running_balance ?? 0);

    // 회계연도 안의 모든 거래 (1,000건 제한에 잘리지 않도록 페이지 단위로 읽는다)
    const entries: ExportEntry[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("ledger_entries")
        .select(ENTRY_COLUMNS)
        .eq("ledger_id", ledger.id)
        .gte("posted_on", start)
        .lte("posted_on", end)
        .order("posted_on", { ascending: true })
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      const rows = (data ?? []) as ExportEntry[];
      entries.push(...rows);
      if (rows.length < PAGE_SIZE) break;
    }

    // 입력자 이름
    const creatorNames = new Map<string, string>();
    const creatorIds = [...new Set(entries.map((e) => e.created_by).filter((id): id is string => Boolean(id)))];
    for (const ids of chunk(creatorIds, IN_CHUNK)) {
      const { data, error } = await supabase.from("profiles").select("id, name").in("id", ids);
      if (error) throw error;
      for (const p of data ?? []) creatorNames.set(p.id as string, (p.name as string) ?? "");
    }

    // 증빙번호
    const receiptLists = new Map<string, number[]>();
    const entryIds = entries.map((e) => e.id);
    for (const ids of chunk(entryIds, IN_CHUNK)) {
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from("receipts")
          .select("transaction_id, receipt_no")
          .in("transaction_id", ids)
          .order("receipt_no", { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        const rows = data ?? [];
        for (const r of rows) {
          const list = receiptLists.get(r.transaction_id as string) ?? [];
          list.push(Number(r.receipt_no));
          receiptLists.set(r.transaction_id as string, list);
        }
        if (rows.length < PAGE_SIZE) break;
      }
    }
    const receiptNumbers = new Map<string, string>();
    for (const [txId, list] of receiptLists) {
      receiptNumbers.set(txId, list.sort((a, b) => a - b).map((n) => `#${n}`).join(", "));
    }

    // 시트 2의 항목 트리 (숨긴 항목 포함, 항목 화면과 같은 순서)
    const categories = await getCategoryPaths(ledger.id);

    const buffer = await buildLedgerWorkbook({
      categories,
      ledgerName: ledger.name,
      year,
      start,
      end,
      openingBalance,
      entries,
      reportedKinds,
      creatorNames,
      receiptNumbers,
    });

    const downloadName = `${safeFileName(ledger.name)}_${year}년_회계장부.xlsx`;
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="ledger_${year}.xlsx"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("ledger export failed", err);
    return jsonError(500, "엑셀 파일을 만들지 못했습니다.");
  }
}
