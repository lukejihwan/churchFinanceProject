// 장부 항목 필터: 선택한 항목과 하위 항목의 거래, 합계, 누적 잔액.

export type FilterCategory = {
  id: string;
  parent_id: string | null;
  name: string;
  depth: number;
  is_active: boolean;
};

export type FilterEntry = {
  id: string;
  kind: string;
  direction: "in" | "out";
  category_id: string | null;
  signed_amount: number;
};

export const UNASSIGNED_FILTER = "none";

export function resolveCategoryFilter(
  cat: string | string[] | undefined,
  categories: FilterCategory[],
): { selected: string | null; invalid: boolean } {
  if (cat === undefined) return { selected: null, invalid: false };
  if (typeof cat === "string" && (cat === UNASSIGNED_FILTER || categories.some((c) => c.id === cat))) {
    return { selected: cat, invalid: false };
  }
  return { selected: null, invalid: true };
}

export function categoryAndDescendants(selected: string, categories: FilterCategory[]): Set<string> {
  const children = new Map<string, string[]>();
  for (const c of categories) {
    if (!c.parent_id) continue;
    const list = children.get(c.parent_id) ?? [];
    list.push(c.id);
    children.set(c.parent_id, list);
  }
  const found = new Set<string>();
  const queue = [selected];
  while (queue.length) {
    const id = queue.pop()!;
    if (found.has(id)) continue;
    found.add(id);
    for (const child of children.get(id) ?? []) queue.push(child);
  }
  return found;
}

export function filterOptionLabel(c: FilterCategory): string {
  const indent = c.depth > 1 ? "　".repeat(c.depth - 2) + "└ " : "";
  return `${indent}${c.name}${c.is_active ? "" : " (숨김)"}`;
}

export function calculateCategoryLedger<T extends FilterEntry>({
  selected,
  categories,
  entries,
  previousEntries = [],
  reportedKinds,
}: {
  selected: string;
  categories: FilterCategory[];
  // 거래는 장부와 같은 순서(이체일, 입력 시각, 고유번호)로 들어온다.
  entries: T[];
  // 같은 회계연도 안에서 선택한 기간보다 앞선 거래
  previousEntries?: T[];
  reportedKinds: ReadonlySet<string>;
}) {
  const ids = categoryAndDescendants(selected, categories);
  const matches = (e: FilterEntry) =>
    selected === UNASSIGNED_FILTER
      ? e.category_id === null && e.kind !== "transfer"
      : e.category_id !== null && ids.has(e.category_id);
  const counted = (e: FilterEntry) => e.kind !== "transfer" && reportedKinds.has(e.kind);
  const delta = (e: FilterEntry) => {
    if (!counted(e)) return 0;
    const amount = Math.abs(Number(e.signed_amount));
    return e.direction === "in" ? amount : -amount;
  };

  let opening = 0;
  for (const e of previousEntries) {
    if (matches(e)) opening += delta(e);
  }

  let income = 0;
  let expense = 0;
  let hasRefund = false;
  let running = opening;
  const balances = new Map<string, number>();
  const filtered: T[] = [];
  for (const e of entries) {
    if (!matches(e)) continue;
    filtered.push(e);
    const change = delta(e);
    if (e.direction === "in") income += change;
    else expense -= change;
    if (e.kind === "refund" && counted(e)) hasRefund = true;
    running += change;
    balances.set(e.id, running);
  }

  return {
    entries: filtered,
    income,
    expense,
    opening,
    closing: running,
    balances,
    hasRefund,
    hasChildren: ids.size > 1,
  };
}

// 기간 주소에 항목 필터와 통계로 돌아가기 정보를 붙인다.
export function withLedgerFilter(
  href: string,
  selected: string | null,
  statsYear: number | null = null,
): string {
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.delete("cat");
  params.delete("from");
  params.delete("statsYear");
  if (selected) params.set("cat", selected);
  if (statsYear !== null) {
    params.set("from", "stats");
    params.set("statsYear", String(statsYear));
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}
