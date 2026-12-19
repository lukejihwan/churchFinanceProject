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

export const SHEET2_COLUMNS = ["항목", "수입 합계", "지출 합계", "차액 (수입-지출)"] as const;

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
  // 요약 정보(장부명·회계연도·이월·합계·연말 잔액)는 시트 2 맨 위에 둔다.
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

type GroupRow = { label: string } & Totals;

function groupBy(entries: ExportEntry[], keyOf: (e: ExportEntry) => string): GroupRow[] {
  const map = new Map<string, GroupRow>();
  for (const e of entries) {
    const key = keyOf(e);
    let g = map.get(key);
    if (!g) {
      g = { label: key, income: 0, expense: 0 };
      map.set(key, g);
    }
    addAmount(g, e);
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "ko"));
}

function buildSheet2(
  wb: ExcelJS.Workbook,
  input: LedgerWorkbookInput,
  totals: Totals,
  closing: number,
) {
  const ws = wb.addWorksheet("항목별 합계 요약");
  // A열은 요약 라벨("연간 총수입 (집계 대상)" 등)과 항목 경로가 잘리지 않게 넉넉히 잡는다.
  ws.columns = [{ width: 36 }, { width: 18 }, { width: 18 }, { width: 18 }];

  const { year, start } = input;
  const summary: [string, string | number][] = [
    ["장부명", safeText(input.ledgerName)],
    ["회계연도", `${year} 회계연도 (${start} ~ ${input.end})`],
    ["전년 이월 잔액", input.openingBalance],
    ["연간 총수입 (집계 대상)", totals.income],
    ["연간 총지출 (집계 대상)", totals.expense],
    ["연말 잔액", closing],
  ];
  for (const [label, value] of summary) {
    const row = ws.addRow([label, value]);
    row.getCell(1).font = { bold: true };
    if (typeof value === "number") row.getCell(2).numFmt = NUMBER_FORMAT;
  }
  ws.addRow([]);

  const title = ws.addRow([
    safeText(`${input.ledgerName} · ${year} 회계연도 (${input.start} ~ ${input.end}) 항목별 합계 요약`),
  ]);
  title.font = { bold: true, size: 13 };
  ws.mergeCells(title.number, 1, title.number, 4);
  ws.addRow([]);

  const addGroupRow = (g: GroupRow) => {
    const r = ws.rowCount + 1;
    const row = ws.addRow([
      safeText(g.label),
      g.income,
      g.expense,
      { formula: `B${r}-C${r}`, result: g.income - g.expense },
    ]);
    for (let c = 1; c <= 4; c++) row.getCell(c).border = BORDER;
    for (const c of [2, 3, 4]) row.getCell(c).numFmt = NUMBER_FORMAT;
    return row;
  };

  const addTotalRow = (label: string, first: number, last: number, totals: Totals) => {
    const hasRows = last >= first;
    const row = ws.addRow([
      label,
      hasRows ? { formula: `SUM(B${first}:B${last})`, result: totals.income } : 0,
      hasRows ? { formula: `SUM(C${first}:C${last})`, result: totals.expense } : 0,
      hasRows
        ? { formula: `SUM(D${first}:D${last})`, result: totals.income - totals.expense }
        : 0,
    ]);
    row.font = { bold: true };
    for (let c = 1; c <= 4; c++) {
      row.getCell(c).border = BORDER;
      row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F6F5" } };
    }
    for (const c of [2, 3, 4]) row.getCell(c).numFmt = NUMBER_FORMAT;
  };

  const addSection = (label: string, groups: GroupRow[], emptyNote: string, totalLabel: string) => {
    const sectionRow = ws.addRow([label]);
    sectionRow.font = { bold: true, color: { argb: "FF1F6F5C" } };
    styleHeaderRow(ws.addRow([...SHEET2_COLUMNS]), 4);
    if (groups.length === 0) {
      const note = ws.addRow([emptyNote]);
      note.font = { italic: true, color: { argb: "FF5E6A63" } };
      for (let c = 1; c <= 4; c++) note.getCell(c).border = BORDER;
    }
    const first = ws.rowCount + 1;
    const totals: Totals = { income: 0, expense: 0 };
    for (const g of groups) {
      addGroupRow(g);
      totals.income += g.income;
      totals.expense += g.expense;
    }
    const last = ws.rowCount;
    addTotalRow(totalLabel, first, last, totals);
  };

  const reported = input.entries.filter((e) => input.reportedKinds.has(e.kind));
  const excluded = input.entries.filter((e) => !input.reportedKinds.has(e.kind));

  addSection(
    "보고서 집계 대상",
    groupBy(reported, (e) => e.category_path || "(항목 미지정)"),
    "이 회계연도에는 집계 대상 거래가 없습니다.",
    "합계 (보고서 집계 대상)",
  );
  ws.addRow([]);
  addSection(
    "집계 제외 · 통과 거래",
    groupBy(excluded, (e) => `${e.kind_label} (집계 제외)`),
    "이 회계연도에는 집계 제외 거래가 없습니다.",
    "합계 (집계 제외)",
  );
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
