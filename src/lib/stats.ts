// 항목별 통계 계산. DB 함수 public.category_stats 가 돌려준 "항목에 직접 기록된" 금액을
// 항목 트리에 맞춰 하위 항목까지 합산한다.

export type StatsRow = {
  category_id: string | null;
  fiscal_year: number;
  budget_in: number | string;
  dues_in: number | string;
  other_in: number | string;
  refund_out: number | string;
  expense_out: number | string;
  refund_in: number | string;
  pending_out: number | string;
  first_fiscal_year: number;
};

export type StatsCategory = {
  id: string;
  parent_id: string | null;
  name: string;
  depth: number;
  is_active: boolean;
};

// 한 항목(하위 항목 포함)의 금액
export type StatsAmounts = {
  budgetIn: number; // 예산수령
  duesIn: number; // 회비
  otherIn: number; // 기타수입
  refundOut: number; // 돌려준 환불 (나간 환불)
  expenseOut: number; // 완료된 지출
  refundIn: number; // 돌려받은 환불 (들어온 환불)
  pending: number; // 처리 대기
  income: number; // 예산수령 + 회비 + 기타수입 − 돌려준 환불
  spent: number; // 완료된 지출 − 돌려받은 환불
  balance: number; // 수입 − 지출
};

export type StatsNode = StatsAmounts & {
  id: string;
  name: string;
  depth: number;
  hidden: boolean;
  unassigned: boolean;
  children: StatsNode[];
};

export const UNASSIGNED_ID = "__unassigned__";

const zero = (): StatsAmounts => ({
  budgetIn: 0, duesIn: 0, otherIn: 0, refundOut: 0, expenseOut: 0, refundIn: 0, pending: 0,
  income: 0, spent: 0, balance: 0,
});

function finish(a: StatsAmounts): StatsAmounts {
  a.income = a.budgetIn + a.duesIn + a.otherIn - a.refundOut;
  a.spent = a.expenseOut - a.refundIn;
  a.balance = a.income - a.spent;
  return a;
}

const KEYS = ["budgetIn", "duesIn", "otherIn", "refundOut", "expenseOut", "refundIn", "pending"] as const;

function addInto(target: StatsAmounts, src: StatsAmounts) {
  for (const k of KEYS) target[k] += src[k];
}

function hasActivity(a: StatsAmounts): boolean {
  return KEYS.some((k) => a[k] !== 0);
}

export function buildStatsTree(
  categories: StatsCategory[],
  rows: StatsRow[],
): { roots: StatsNode[]; total: StatsAmounts } {
  const own = new Map<string, StatsAmounts>();
  let unassigned: StatsAmounts | null = null;
  for (const r of rows) {
    const a = zero();
    a.budgetIn = Number(r.budget_in);
    a.duesIn = Number(r.dues_in);
    a.otherIn = Number(r.other_in);
    a.refundOut = Number(r.refund_out);
    a.expenseOut = Number(r.expense_out);
    a.refundIn = Number(r.refund_in);
    a.pending = Number(r.pending_out);
    if (r.category_id === null) unassigned = a;
    else own.set(r.category_id, a);
  }

  const nodes = new Map<string, StatsNode>();
  for (const c of categories) {
    const a = own.get(c.id) ?? zero();
    nodes.set(c.id, {
      ...a,
      id: c.id,
      name: c.name,
      depth: c.depth - 1,
      hidden: !c.is_active,
      unassigned: false,
      children: [],
    });
  }
  const roots: StatsNode[] = [];
  for (const c of categories) {
    const n = nodes.get(c.id)!;
    const parent = c.parent_id ? nodes.get(c.parent_id) : undefined;
    if (parent) parent.children.push(n);
    else roots.push(n);
  }

  // 하위 항목 합산. 숨긴 항목은 자기 자신이나 하위에 거래가 있을 때만 남긴다.
  function roll(n: StatsNode): { node: StatsNode | null; amounts: StatsAmounts } {
    const kept: StatsNode[] = [];
    for (const ch of n.children) {
      const r = roll(ch);
      if (r.node) kept.push(r.node);
      addInto(n, r.amounts);
    }
    n.children = kept;
    finish(n);
    const visible = !n.hidden || hasActivity(n) || kept.length > 0;
    return { node: visible ? n : null, amounts: n };
  }

  const out: StatsNode[] = [];
  const total = zero();
  for (const r of roots) {
    const res = roll(r);
    if (res.node) out.push(res.node);
    addInto(total, res.amounts);
  }
  if (unassigned && hasActivity(unassigned)) {
    finish(unassigned);
    out.push({
      ...unassigned,
      id: UNASSIGNED_ID,
      name: "항목 미지정",
      depth: 0,
      hidden: false,
      unassigned: true,
      children: [],
    });
    addInto(total, unassigned);
  }
  finish(total);
  return { roots: out, total };
}

// 집행률 = 지출 ÷ 수입. 수입이 0원 이하이면 계산하지 않는다(null).
export function executionRate(a: { income: number; spent: number }): number | null {
  if (a.income <= 0) return null;
  return a.spent / a.income;
}

export function isOverBudget(a: { balance: number }): boolean {
  return a.balance < 0;
}

export function hasNoIncome(a: { income: number; spent: number }): boolean {
  return a.income <= 0 && a.spent > 0;
}
