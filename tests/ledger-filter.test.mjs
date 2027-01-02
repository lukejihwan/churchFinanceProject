// 실행: node --test tests/ledger-filter.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

const load = (p) => import(new URL(p, import.meta.url).href);
const {
  calculateCategoryLedger,
  categoryAndDescendants,
  filterOptionLabel,
  resolveCategoryFilter,
  withLedgerFilter,
} = await load("../src/lib/ledger-filter.ts");
const { fiscalYearOfMonth, fiscalYearRange, monthRange } = await (async () => {
  const f = await load("../src/lib/fiscal-year.ts");
  const m = await load("../src/lib/format.ts");
  return { ...f, ...m };
})();

const categories = [
  { id: "edu", parent_id: null, name: "교육부", depth: 1, is_active: true },
  { id: "books", parent_id: "edu", name: "교재비", depth: 2, is_active: true },
  { id: "special", parent_id: "books", name: "특별 교재", depth: 3, is_active: false },
  { id: "snack", parent_id: "edu", name: "간식비", depth: 2, is_active: true },
  { id: "worship", parent_id: null, name: "찬양팀", depth: 1, is_active: true },
];
const reportedKinds = new Set(["budget", "dues", "income", "expense", "refund", "legacy"]);

let seq = 0;
const tx = (posted_on, cat, kind, amount) => ({
  id: "t" + ++seq,
  posted_on,
  category_id: cat,
  kind,
  direction: amount >= 0 ? "in" : "out",
  signed_amount: amount,
});

const all = [
  tx("2026-11-30", "edu", "budget", 999000), // 지난 회계연도
  tx("2026-12-01", "edu", "budget", 900000),
  tx("2026-12-05", null, "transfer", -100000),
  tx("2026-12-12", "books", "expense", -120000),
  tx("2026-12-20", "special", "expense", -80000),
  tx("2026-12-21", "worship", "expense", -40000),
  tx("2027-01-01", "books", "refund", 20000),
  tx("2027-01-01", "snack", "refund", -10000),
  tx("2027-01-02", "snack", "expense", -30000),
  tx("2027-01-03", null, "income", 5000),
  tx("2027-01-04", "edu", "legacy", 1000),
  tx("2027-01-05", "edu", "excluded", 7000),
  tx("2027-11-30", "edu", "dues", 3000),
  tx("2027-12-01", "edu", "expense", -6000), // 다음 회계연도
];

function period(range, selected = "edu") {
  return calculateCategoryLedger({
    selected,
    categories,
    entries: all.filter((e) => e.posted_on >= range.start && e.posted_on <= range.end),
    reportedKinds,
  });
}
function monthly(month, selected = "edu", startMonth = 12) {
  const range = monthRange(month);
  const fy = fiscalYearRange(fiscalYearOfMonth(month, startMonth), startMonth);
  return calculateCategoryLedger({
    selected,
    categories,
    entries: all.filter((e) => e.posted_on >= range.start && e.posted_on <= range.end),
    previousEntries: all.filter((e) => e.posted_on >= fy.start && e.posted_on < range.start),
    reportedKinds,
  });
}

test("선택한 항목과 모든 깊이의 하위 항목(숨긴 항목 포함)만 포함한다", () => {
  assert.deepEqual([...categoryAndDescendants("edu", categories)].sort(), ["books", "edu", "snack", "special"]);
  const y = period(fiscalYearRange(2027, 12));
  assert.deepEqual(
    y.entries.map((e) => e.posted_on),
    ["2026-12-01", "2026-12-12", "2026-12-20", "2027-01-01", "2027-01-01", "2027-01-02", "2027-01-04", "2027-01-05", "2027-11-30"],
  );
  assert.equal(y.hasChildren, true);
  const child = period(fiscalYearRange(2027, 12), "books");
  assert.deepEqual(child.entries.map((e) => e.category_id), ["books", "special", "books"]);
  assert.equal(child.closing, -180000);
  assert.equal(period(fiscalYearRange(2027, 12), "special").hasChildren, false);
});

test("받은 환불은 수입, 돌려준 환불은 지출이며 연도 시작은 0원이다", () => {
  const y = period(fiscalYearRange(2027, 12));
  assert.equal(y.opening, 0);
  assert.equal(y.income, 900000 + 20000 + 1000 + 3000);
  assert.equal(y.expense, 120000 + 80000 + 10000 + 30000);
  assert.equal(y.closing, 684000);
  assert.equal(y.hasRefund, true);
  assert.deepEqual(
    y.entries.map((e) => y.balances.get(e.id)),
    [900000, 780000, 700000, 720000, 710000, 680000, 681000, 681000, 684000],
  );
  assert.equal(y.balances.get(y.entries.at(-1).id), y.closing);
});

test("월별 보기는 같은 회계연도의 이전 달 잔액을 이어받고 연도별 보기와 같다", () => {
  const first = monthly("2026-12");
  assert.equal(first.opening, 0);
  assert.equal(first.closing, 700000);

  const jan = monthly("2027-01");
  assert.equal(jan.opening, 700000);
  assert.equal(jan.income, 21000);
  assert.equal(jan.expense, 40000);
  assert.equal(jan.closing, jan.opening + jan.income - jan.expense);
  assert.equal(jan.closing, 681000);

  const y = period(fiscalYearRange(2027, 12));
  for (const m of ["2026-12", "2027-01", "2027-11"]) {
    for (const [id, value] of monthly(m).balances) assert.equal(value, y.balances.get(id));
  }
});

test("다음 회계연도에는 이전 회계연도 잔액을 이월하지 않고 음수도 표시한다", () => {
  const next = monthly("2027-12");
  assert.equal(next.opening, 0);
  assert.equal(next.closing, -6000);
  assert.equal(period(fiscalYearRange(2028, 12)).closing, -6000);

  // 1월 시작 회계연도에서는 12월 거래를 1월로 넘기지 않는다.
  const calendar = monthly("2027-01", "edu", 1);
  assert.equal(calendar.opening, 0);
  assert.equal(calendar.closing, -19000);
});

test("거래가 없는 달의 합계는 0원이고 잔액은 시작 잔액을 유지한다", () => {
  const empty = monthly("2027-03");
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.income, 0);
  assert.equal(empty.expense, 0);
  assert.equal(empty.opening, 681000);
  assert.equal(empty.closing, 681000);
  assert.equal(empty.hasRefund, false);
});

test("항목 미지정은 이체를 제외하고, 이체는 어떤 필터에도 합산하지 않는다", () => {
  const none = period(fiscalYearRange(2027, 12), "none");
  assert.deepEqual(none.entries.map((e) => e.kind), ["income"]);
  assert.equal(none.income, 5000);
  const stray = tx("2026-12-02", "edu", "transfer", -500);
  const result = calculateCategoryLedger({
    selected: "edu",
    categories,
    entries: [stray],
    reportedKinds: new Set([...reportedKinds, "transfer"]),
  });
  assert.equal(result.income, 0);
  assert.equal(result.expense, 0);
  assert.equal(result.closing, 0);
});

test("주소의 항목 값을 검사하고 기간 주소에 필터를 유지한다", () => {
  assert.deepEqual(resolveCategoryFilter(undefined, categories), { selected: null, invalid: false });
  assert.deepEqual(resolveCategoryFilter("special", categories), { selected: "special", invalid: false });
  assert.deepEqual(resolveCategoryFilter("none", categories), { selected: "none", invalid: false });
  for (const bad of ["", "bad", "other-ledger", ["edu", "books"], ["edu"]]) {
    assert.deepEqual(resolveCategoryFilter(bad, categories), { selected: null, invalid: true });
  }
  assert.equal(withLedgerFilter("/?m=2027-01", "edu"), "/?m=2027-01&cat=edu");
  assert.equal(withLedgerFilter("/?m=2027-01&cat=edu", null), "/?m=2027-01");
  assert.equal(
    withLedgerFilter("/?view=year&year=2027", "edu", 2026),
    "/?view=year&year=2027&cat=edu&from=stats&statsYear=2026",
  );
  assert.equal(filterOptionLabel(categories[0]), "교육부");
  assert.equal(filterOptionLabel(categories[1]), "└ 교재비");
  assert.equal(filterOptionLabel(categories[2]), "　└ 특별 교재 (숨김)");
});

test("숫자 문자열 금액도 올바르게 합산한다", () => {
  const e = { ...tx("2026-12-02", "edu", "budget", 100), signed_amount: "100" };
  const result = calculateCategoryLedger({ selected: "edu", categories, entries: [e], reportedKinds });
  assert.equal(result.income, 100);
  assert.equal(result.closing, 100);
});
