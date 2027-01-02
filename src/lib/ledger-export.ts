import ExcelJS from "exceljs";

// 장부 엑셀 파일(.xlsx)을 만드는 순수 함수 모음. DB 조회는 API 라우트에서 하고,
// 여기서는 넘겨받은 데이터로 워크북만 만든다(테스트하기 쉽게).

export type ExportEntry = {
  id: string;
  posted_on: string; // 이체일(통장 반영일)
  occurred_on: string; // 청구일(사용일)
  kind: string;
  kind_label: string;
  direction: "in" | "out";
  category_id?: string | null;
  category_path: string | null;
  description: string;
  memo: string | null;
  amount: number | string;
  signed_amount: number | string;
  running_balance: number | string;
  created_by: string | null;
};

export type LedgerWorkbookInput = {
  ledgerName: string;
  year: number;
  start: string;
  end: string;
  openingBalance: number;
  entries: ExportEntry[];
  // 보고서 집계 대상(counts_in_report = true)인 거래 유형 코드
  reportedKinds: Set<string>;
  // 장부의 항목 트리 (category_paths). 없으면 거래의 항목 경로로 트리를 만든다.
  categories?: ExportCategory[];
  // created_by → 이름
  creatorNames: Map<string, string>;
  // transaction id → "#1, #2"
  receiptNumbers: Map<string, string>;
};

export const SHEET1_COLUMNS = [
  "청구일",
  "입력자",
  "이체일",
  "구분",
  "항목",
  "내용",
  "수입",
  "지출",
  "잔액",
  "메모",
  "증빙번호",
] as const;

export type ExportCategory = {
  id: string;
  parent_id: string | null;
  name: string;
  depth: number;
  sort_path?: string[];
};

export const SHEET2_COLUMNS = ["항목", "예산수령", "회비", "기타수입", "환불", "수입 합계", "지출", "잔액", "집행률"] as const;

const NUMBER_FORMAT = "#,##0";
const HEADER_FILL = "FFE8EEEB";
const THIN: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FFBFC8C3" } };
const BORDER: Partial<ExcelJS.Borders> = { top: THIN, left: THIN, bottom: THIN, right: THIN };

// 엑셀에서 수식으로 해석될 수 있는 사용자 입력 앞에 ' 를 붙여 글자로 고정한다.
export function safeText(value: string | null | undefined): string {
  const s = value ?? "";
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

// 파일 이름에 쓸 수 없는 문자를 지운다.
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim();
  return cleaned || "장부";
}

type Totals = { income: number; expense: number };

function addAmount(t: Totals, e: ExportEntry) {
  if (e.direction === "in") t.income += Number(e.amount);
  else t.expense += Number(e.amount);
}

function styleHeaderRow(row: ExcelJS.Row, count: number) {
  row.font = { bold: true };
  for (let c = 1; c <= count; c++) {
    const cell = row.getCell(c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
    cell.border = BORDER;
    cell.alignment = { horizontal: "center", vertical: "middle" };
  }
}

function buildSheet1(wb: ExcelJS.Workbook, input: LedgerWorkbookInput) {
  const { year, start } = input;
  const ws = wb.addWorksheet(`${year}년 거래 내역`);
  ws.columns = [
    { width: 12 }, // 청구일
    { width: 12 }, // 입력자
    { width: 12 }, // 이체일
    { width: 10 }, // 구분
    { width: 28 }, // 항목
    { width: 30 }, // 내용
    { width: 14 }, // 수입
    { width: 14 }, // 지출
    { width: 15 }, // 잔액
    { width: 28 }, // 메모
    { width: 12 }, // 증빙번호
  ];

  // 머리글은 맨 위 1행에 두고, 그 아래 행들을 틀 고정한다.
    styleHeaderRow(ws.addRow([...SHEET1_COLUMNS]), SHEET1_COLUMNS.length);
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const addDataRow = (values: (string | number | null)[]) => {
    const row = ws.addRow(values);
    for (let c = 1; c <= SHEET1_COLUMNS.length; c++) {
      const cell = row.getCell(c);
      cell.border = BORDER;
      cell.alignment = { vertical: "top", wrapText: c === 5 || c === 6 || c === 10 };
    }
    for (const c of [7, 8, 9]) {
      row.getCell(c).numFmt = NUMBER_FORMAT;
      row.getCell(c).alignment = { horizontal: "right", vertical: "top" };
    }
    return row;
  };

  // 첫 데이터 행: 전년 이월
  const carry = addDataRow([
    "",
    "",
    start,
    "이월",
    "",
    `${year - 1} 회계연도에서 이월`,
    null,
    null,
    input.openingBalance,
    "전년 마감 잔액",
    "",
  ]);
  carry.font = { italic: true };

  // 거래는 오래된 순으로 이어서 표시한다(월별 소계·하단 합계 없음).
  for (const e of input.entries) {
    addDataRow([
      e.occurred_on,
      safeText(e.created_by ? input.creatorNames.get(e.created_by) : ""),
      e.posted_on,
      e.kind_label,
      safeText(e.category_path),
      safeText(e.description),
      e.direction === "in" ? Number(e.amount) : null,
      e.direction === "out" ? Number(e.amount) : null,
      Number(e.running_balance),
      safeText(e.memo),
      input.receiptNumbers.get(e.id) ?? "",
    ]);
  }
}

type TreeNode = {
  key: string;
  name: string;
  children: TreeNode[];
  direct: Breakdown;
  directActive: boolean;
  active: boolean;
};

const UNASSIGNED_KEY = "__unassigned__";

// 수입을 거래 유형별로 나눈 금액과 지출
export type Breakdown = {
  budget: number; // 예산수령
  dues: number; // 회비
  other: number; // 기타수입 (예산수령·회비·환불이 아닌 들어온 금액)
  refundIn: number; // 받은 환불
  expense: number; // 나간 금액 (돌려준 환불 포함)
};

const zeroBreakdown = (): Breakdown => ({ budget: 0, dues: 0, other: 0, refundIn: 0, expense: 0 });
const incomeOf = (b: Breakdown) => b.budget + b.dues + b.other + b.refundIn;
const BREAKDOWN_KEYS = ["budget", "dues", "other", "refundIn", "expense"] as const;

function addBreakdown(t: Breakdown, e: ExportEntry) {
  const amount = Number(e.amount);
  if (e.direction === "out") t.expense += amount;
  else if (e.kind === "budget") t.budget += amount;
  else if (e.kind === "dues") t.dues += amount;
  else if (e.kind === "refund") t.refundIn += amount;
  else t.other += amount;
}

function addBreakdownInto(t: Breakdown, src: Breakdown) {
  for (const k of BREAKDOWN_KEYS) t[k] += src[k];
}

function compareSortPath(a: string[] | undefined, b: string[] | undefined): number {
  if (!a || !b) return 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = a[i].localeCompare(b[i], "ko");
    if (c !== 0) return c;
  }
  return a.length - b.length;
}

// 항목 목록이 없으면 거래에 적힌 항목 경로("시심나/운영비/경상비")로 트리를 만든다.
function categoriesFromPaths(entries: ExportEntry[]): ExportCategory[] {
  const seen = new Map<string, ExportCategory>();
  for (const e of entries) {
    if (!e.category_path) continue;
    const parts = e.category_path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const path = parts.slice(0, i).join("/");
      if (seen.has(path)) continue;
      seen.set(path, {
        id: path,
        parent_id: i > 1 ? parts.slice(0, i - 1).join("/") : null,
        name: parts[i - 1],
        depth: i,
      });
    }
  }
  return [...seen.values()];
}

export type SummaryTreeRow = {
  name: string;
  depth: number; // 0 = 맨 위 항목
  parent: boolean; // 하위 행이 있어 하위 행의 합으로 계산하는 행
  amounts: Breakdown;
  direct: Breakdown; // 이 항목에 직접 기록된 금액
  childIndexes: number[]; // 바로 아래 행들의 위치 (parent 행만)
};
const rowIncome = (r: SummaryTreeRow) => incomeOf(r.amounts);
const rowExpense = (r: SummaryTreeRow) => r.amounts.expense;

// 시트 2에 들어갈 항목 트리 행을 위에서 아래 순서로 계산한다.
export function buildSummaryTree(input: LedgerWorkbookInput): SummaryTreeRow[] {
  const byPath = !input.categories || input.categories.length === 0;
  const categories = byPath ? categoriesFromPaths(input.entries) : input.categories!;
  const byId = new Map(categories.map((c) => [c.id, c]));
  const keyOf = (e: ExportEntry): string => {
    if (byPath) return e.category_path ?? UNASSIGNED_KEY;
    if (e.category_id && byId.has(e.category_id)) return e.category_id;
    // 항목 고유번호가 없으면 경로로 찾는다.
    if (!e.category_id && e.category_path) {
      const found = categories.find((c) => c.id === e.category_path);
      if (found) return found.id;
    }
    return UNASSIGNED_KEY;
  };

  const nodes = new Map<string, TreeNode>();
  const make = (key: string, name: string): TreeNode => ({
    key, name, children: [], direct: zeroBreakdown(), directActive: false, active: false,
  });
  for (const c of categories) nodes.set(c.id, make(c.id, c.name));
  const topLevel: TreeNode[] = [];
  for (const c of categories) {
    const n = nodes.get(c.id)!;
    const parent = c.parent_id ? nodes.get(c.parent_id) : undefined;
    if (parent && parent !== n) parent.children.push(n);
    else topLevel.push(n);
  }
  if (categories.some((c) => c.sort_path)) {
    const sortOf = new Map(categories.map((c) => [c.id, c.sort_path]));
    const sortNodes = (list: TreeNode[]) => {
      list.sort((a, b) => compareSortPath(sortOf.get(a.key), sortOf.get(b.key)));
      for (const n of list) sortNodes(n.children);
    };
    sortNodes(topLevel);
  }
  const unassigned = make(UNASSIGNED_KEY, "항목 미지정");
  nodes.set(UNASSIGNED_KEY, unassigned);

  for (const e of input.entries) {
    if (!input.reportedKinds.has(e.kind)) continue;
    const n = nodes.get(keyOf(e))!;
    addBreakdown(n.direct, e);
    n.directActive = true;
  }

  // 올해 집계 대상 거래가 있는 항목과 그 상위 항목만 표시한다.
  const markActive = (n: TreeNode): boolean => {
    let active = n.directActive;
    for (const c of n.children) if (markActive(c)) active = true;
    n.active = active;
    return active;
  };
  for (const t of topLevel) markActive(t);

  const rows: SummaryTreeRow[] = [];
  const subtree = (n: TreeNode): Breakdown => {
    const t = { ...n.direct };
    for (const c of n.children) addBreakdownInto(t, subtree(c));
    return t;
  };

  function emit(n: TreeNode, depth: number, parentPath: string | null = null): number {
    const kids = n.children.filter((c) => c.active);
    const name = parentPath === null ? n.name : `${parentPath}/${n.name}`;
    const index = rows.length;
    const row: SummaryTreeRow = {
      name,
      depth,
      parent: kids.length > 0,
      amounts: kids.length > 0 ? subtree(n) : { ...n.direct },
      direct: { ...n.direct },
      childIndexes: [],
    };
    rows.push(row);
    for (const c of kids) row.childIndexes.push(emit(c, depth + 1, name));
    return index;
  }

  const addUnassigned = (rootRow: SummaryTreeRow) => {
    rootRow.childIndexes.push(rows.length);
    rows.push({
      name: unassigned.name,
      depth: 1,
      parent: false,
      amounts: { ...unassigned.direct },
      direct: { ...unassigned.direct },
      childIndexes: [],
    });
  };

  if (topLevel.length === 1 && !unassigned.directActive) {
    emit(topLevel[0], 0);
  } else {
    // 맨 위 항목이 여러 개이거나, 항목 미지정 거래를 맨 위 항목 아래에 함께 보여 줘야 하는 경우.
    // 맨 위 항목이 하나이고 항목 미지정 거래가 있으면 그 맨 위 항목 아래에 '항목 미지정'을 둔다.
    if (topLevel.length === 1) {
      const rootRow = rows[emit(topLevel[0], 0)];
      rootRow.parent = true;
      addUnassigned(rootRow);
      addBreakdownInto(rootRow.amounts, unassigned.direct);
    } else {
      const total = { ...unassigned.direct };
      for (const t of topLevel) {
        addBreakdownInto(total, subtree(t));
      }
      const rootRow: SummaryTreeRow = {
        name: input.ledgerName, depth: 0, parent: true, amounts: total,
        direct: zeroBreakdown(), childIndexes: [],
      };
      rows.push(rootRow);
      for (const t of topLevel) if (t.active) rootRow.childIndexes.push(emit(t, 1));
      if (unassigned.directActive) addUnassigned(rootRow);
    }
  }
  return rows;
}

const RATE_FORMAT = "0%";
const RED = "FFB3261E";

function formatAmountText(v: number): string {
  return (v < 0 ? "−" : "") + Math.abs(v).toLocaleString("ko-KR");
}

function buildSheet2(
  wb: ExcelJS.Workbook,
  input: LedgerWorkbookInput,
  totals: Totals,
  closing: number,
) {
  void totals;
  const ws = wb.addWorksheet("항목별 합계 요약");
  // A 항목, B 예산수령, C 회비, D 기타수입, E 환불, F 수입 합계, G 지출, H 잔액, I 집행률
  ws.columns = [
    { width: 34 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 15 },
    { width: 16 }, { width: 15 }, { width: 16 }, { width: 10 },
  ];
  const LAST_COL = 9;

  const title = ws.addRow([
    safeText(`${input.ledgerName} · ${input.year} 회계연도 (${input.start} ~ ${input.end})`),
  ]);
  title.font = { bold: true, size: 13 };

  styleHeaderRow(ws.addRow([...SHEET2_COLUMNS]), SHEET2_COLUMNS.length);
  // 제목 줄과 머리글 행 아래를 고정한다.
  ws.views = [{ state: "frozen", ySplit: 2 }];

  const rows = buildSummaryTree(input);
  const excelRow = (i: number) => 3 + i;

  // 가장 긴 항목 경로가 잘리지 않도록 A열 너비를 정한다. 한글은 영문보다 넓다.
  const pathWidth = (r: SummaryTreeRow): number => {
    let width = 0;
    for (const ch of safeText(r.name)) {
      if (ch.codePointAt(0)! > 0x7e) width += 2.2;
      else if (/[A-Zmw@%]/.test(ch)) width += 1.5;
      else width += 1.1;
    }
    return Math.ceil(width * (r.parent ? 1.08 : 1)) + 3;
  };
  const widest = rows.reduce((max, r) => Math.max(max, pathWidth(r)), 34);
  ws.getColumn(1).width = Math.min(255, widest);

  rows.forEach((r, i) => {
    const n = excelRow(i);
    const kids = r.childIndexes;
    // 바로 아래 단계의 하위 항목만 더하고, 이 항목에 직접 기록된 금액은 따로 더한다.
    const sumOf = (col: string, result: number, direct: number) => {
      if (!r.parent || !kids.length) return result;
      const sum = `SUM(${kids.map((k) => `${col}${excelRow(k)}`).join(",")})`;
      const extra = direct === 0 ? "" : direct > 0 ? `+${direct}` : `${direct}`;
      return { formula: sum + extra, result };
    };
    const a = r.amounts;
    const income = incomeOf(a);
    const balance = income - a.expense;
    const row = ws.addRow([
      safeText(r.name),
      sumOf("B", a.budget, r.direct.budget),
      sumOf("C", a.dues, r.direct.dues),
      sumOf("D", a.other, r.direct.other),
      sumOf("E", a.refundIn, r.direct.refundIn),
      r.parent && kids.length
        ? sumOf("F", income, incomeOf(r.direct))
        : { formula: `SUM(B${n}:E${n})`, result: income },
      sumOf("G", a.expense, r.direct.expense),
      { formula: `F${n}-G${n}`, result: balance },
      { formula: `IF(F${n}>0,G${n}/F${n},"—")`, result: income > 0 ? a.expense / income : "—" },
    ]);
    for (let c = 1; c <= LAST_COL; c++) row.getCell(c).border = BORDER;
    for (let c = 2; c <= 8; c++) row.getCell(c).numFmt = NUMBER_FORMAT;
    row.getCell(9).numFmt = RATE_FORMAT;
    row.getCell(9).alignment = { horizontal: "right" };
    // 엑셀의 최대 열 너비를 넘는 경로는 줄을 바꿔 표시한다.
    if (pathWidth(r) > 255) row.getCell(1).alignment = { wrapText: true };
    if (r.parent) row.font = { bold: true };
    if (r.depth === 0) {
      for (let c = 1; c <= LAST_COL; c++) {
        row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F6F5" } };
      }
    }
    if (balance < 0) row.getCell(8).font = { ...(r.parent ? { bold: true } : {}), color: { argb: RED } };
  });

  if (rows.length) {
    ws.addConditionalFormatting({
      ref: `H3:H${excelRow(rows.length - 1)}`,
      rules: [{ type: "cellIs", operator: "lessThan", formulae: ["0"], priority: 1, style: { font: { color: { argb: RED } } } }],
    });
  }

  const rootBalance = rows.length ? rowIncome(rows[0]) - rowExpense(rows[0]) : 0;
  if (closing !== rootBalance) {
    let transferNet = 0;
    for (const e of input.entries) {
      if (!input.reportedKinds.has(e.kind)) transferNet += Number(e.signed_amount);
    }
    ws.addRow([]);
    const line = ws.addRow([
      `전년 이월 ${formatAmountText(input.openingBalance)} + 올해 잔액 ${formatAmountText(rootBalance)} + 이체 순액 ${formatAmountText(transferNet)} = 연말 잔액 ${formatAmountText(closing)}`,
    ]);
    line.font = { color: { argb: "FF5E6A63" } };
  }
}

export function computeLedgerTotals(
  input: Pick<LedgerWorkbookInput, "entries" | "reportedKinds" | "openingBalance">,
) {
  const totals: Totals = { income: 0, expense: 0 };
  for (const e of input.entries) {
    if (input.reportedKinds.has(e.kind)) addAmount(totals, e);
  }
  const last = input.entries[input.entries.length - 1];
  const closing = last ? Number(last.running_balance) : input.openingBalance;
  return { ...totals, closing };
}

export async function buildLedgerWorkbook(input: LedgerWorkbookInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "교회 재정 관리";
  wb.created = new Date();
  const { income, expense, closing } = computeLedgerTotals(input);
  buildSheet1(wb, input);
  buildSheet2(wb, input, { income, expense }, closing);
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
