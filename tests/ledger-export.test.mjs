// 실행: node --test tests/ledger-export.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";

const load = (p) => import(new URL(p, import.meta.url).href);
const { buildLedgerWorkbook, buildSummaryTree } = await load("../src/lib/ledger-export.ts");

const rawCategories = [
  ["root", null, "시심나", 1],
  ["ops", "root", "운영비", 2],
  ["rent", "ops", "경상비", 3],
  ["cm", "ops", "CM모임", 3],
  ["event", "root", "행사비", 2],
  ["retreat", "event", "겨울수련회", 3],
  ["unused", "root", "거래 없는 항목", 2],
];
const categories = rawCategories.map(([id, parent_id, name, depth], i) => ({
  id, parent_id, name, depth, sort_path: [String(i).padStart(3, "0")],
}));

function input(transactions = [], { opening = 0, cats = categories } = {}) {
  let balance = opening;
  const entries = transactions.map(([category_id, kind, direction, amount], i) => {
    const signed = direction === "in" ? amount : -amount;
    balance += signed;
    return {
      id: `t${i + 1}`,
      posted_on: "2027-01-01",
      occurred_on: "2027-01-01",
      kind,
      kind_label: kind,
      direction,
      category_id,
      category_path: null,
      description: "",
      memo: null,
      amount,
      signed_amount: signed,
      running_balance: balance,
      created_by: null,
    };
  });
  return {
    ledgerName: "시심나",
    year: 2027,
    start: "2026-12-01",
    end: "2027-11-30",
    openingBalance: opening,
    entries,
    reportedKinds: new Set(["budget", "dues", "income", "expense", "refund"]),
    categories: cats,
    creatorNames: new Map(),
    receiptNumbers: new Map(),
  };
}

const nested = [
  ["root", "income", "in", 1394],
  ["ops", "budget", "in", 1000],
  ["ops", "expense", "out", 300],
  ["rent", "budget", "in", 200000],
  ["cm", "refund", "in", 500],
  ["retreat", "budget", "in", 4200000],
  ["retreat", "dues", "in", 300000],
  ["retreat", "expense", "out", 1350000],
];

async function workbook(data) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildLedgerWorkbook(data));
  return wb;
}
async function sheet2(data) {
  const ws = (await workbook(data)).getWorksheet("항목별 합계 요약");
  assert.ok(ws);
  return ws;
}

function rowNumber(ws, name) {
  let found = 0;
  ws.eachRow((row, n) => {
    if (n >= 3 && row.getCell(1).value === name) found = n;
  });
  assert.ok(found, `행을 찾을 수 없음: ${name}`);
  return found;
}
const labels = (ws) => {
  const out = [];
  for (let n = 3; n <= ws.rowCount; n++) {
    const v = ws.getCell(n, 1).value;
    if (v === null || v === undefined || v === "") break;
    out.push(v);
  }
  return out;
};
const cellValue = (c) => {
  const v = c.value;
  if (v && typeof v === "object" && "formula" in v) return v.result ?? 0;
  return v;
};
const values = (ws, name) => {
  const n = rowNumber(ws, name);
  return [2, 3, 4, 5, 6, 7, 8, 9].map((c) => cellValue(ws.getCell(n, c)));
};
const formula = (ws, name, col) => {
  const v = ws.getCell(`${col}${rowNumber(ws, name)}`).value;
  assert.ok(v && typeof v === "object" && typeof v.formula === "string", `${name} ${col}열이 수식이 아님`);
  return v.formula;
};
const extras = (ws, count) => {
  const out = [];
  for (let n = 3 + count; n <= ws.rowCount; n++) {
    const v = ws.getCell(n, 1).value;
    if (v !== null && v !== undefined && v !== "") out.push(v);
  }
  return out;
};

test("상위 항목은 바로 아래 하위 항목만 더하고 직접 기록된 금액을 자기 행에 포함한다", async () => {
  const data = input(nested);
  const tree = buildSummaryTree(data);
  const names = tree.map((r) => r.name);
  assert.deepEqual(names, [
    "시심나",
    "시심나/운영비",
    "시심나/운영비/경상비",
    "시심나/운영비/CM모임",
    "시심나/행사비",
    "시심나/행사비/겨울수련회",
  ]);
  const children = (name) => tree.find((r) => r.name === name).childIndexes.map((i) => names[i]);
  assert.deepEqual(children("시심나"), ["시심나/운영비", "시심나/행사비"]);
  assert.deepEqual(children("시심나/운영비"), ["시심나/운영비/경상비", "시심나/운영비/CM모임"]);

  const ws = await sheet2(data);
  assert.deepEqual(labels(ws), names);

  const expect = (parent, kids, directByCol) => {
    for (const col of ["B", "C", "D", "E", "F", "G"]) {
      const refs = kids.map((k) => `${col}${rowNumber(ws, k)}`).join(",");
      const direct = directByCol[col] ?? 0;
      assert.equal(formula(ws, parent, col), `SUM(${refs})${direct ? `+${direct}` : ""}`, `${parent} ${col}`);
    }
  };
  expect("시심나", ["시심나/운영비", "시심나/행사비"], { D: 1394, F: 1394 });
  expect("시심나/운영비", ["시심나/운영비/경상비", "시심나/운영비/CM모임"], { B: 1000, F: 1000, G: 300 });
  expect("시심나/행사비", ["시심나/행사비/겨울수련회"], {});

  // 예산수령, 회비, 기타수입, 환불, 수입 합계, 지출, 잔액
  const amounts = (name) => values(ws, name).slice(0, 7);
  assert.deepEqual(amounts("시심나/운영비"), [201000, 0, 0, 500, 201500, 300, 201200]);
  assert.deepEqual(amounts("시심나/행사비"), [4200000, 300000, 0, 0, 4500000, 1350000, 3150000]);
  assert.deepEqual(amounts("시심나"), [4401000, 300000, 1394, 500, 4702894, 1350300, 3352594]);
  assert.ok(!labels(ws).some((n) => n === "기타" || n.includes("(직접 기록)")));
});

test("항목 칸은 들여쓰기 없이 전체 경로를 표시하고 상위 항목은 굵게, 트리는 지정된 순서를 따른다", async () => {
  const ws = await sheet2(input(nested));
  assert.equal(ws.getCell("A1").value, "시심나 · 2027 회계연도 (2026-12-01 ~ 2027-11-30)");
  const parents = new Set(["시심나", "시심나/운영비", "시심나/행사비"]);
  for (const name of labels(ws)) {
    const cell = ws.getCell(rowNumber(ws, name), 1);
    assert.equal(cell.alignment?.indent ?? 0, 0, name);
    if (parents.has(name)) assert.equal(ws.getRow(rowNumber(ws, name)).font?.bold, true, name);
    else assert.notEqual(ws.getRow(rowNumber(ws, name)).font?.bold ?? false, true, name);
  }
  assert.equal(ws.views[0].state, "frozen");
  assert.equal(ws.views[0].ySplit, 2);

  const reordered = categories.map((c) =>
    c.id === "event" ? { ...c, sort_path: ["000", "1"] } :
    c.id === "ops" ? { ...c, sort_path: ["000", "2"] } : c,
  );
  const ws2 = await sheet2(input([
    ["rent", "budget", "in", 10],
    ["retreat", "budget", "in", 20],
  ], { cats: reordered }));
  assert.deepEqual(labels(ws2), ["시심나", "시심나/행사비", "시심나/행사비/겨울수련회", "시심나/운영비", "시심나/운영비/경상비"]);
});

test("수입은 거래 유형별로 나누고 받은 환불은 수입, 돌려준 환불은 지출이다", async () => {
  const ws = await sheet2(input([
    ["cm", "budget", "in", 1000],
    ["cm", "dues", "in", 200],
    ["cm", "income", "in", 30],
    ["cm", "refund", "in", 4],
    ["cm", "expense", "out", 100],
    ["cm", "refund", "out", 50],
    ["unused", "transfer", "out", 500],
  ]));
  const name = "시심나/운영비/CM모임";
  const n = rowNumber(ws, name);
  assert.deepEqual(values(ws, name).slice(0, 7), [1000, 200, 30, 4, 1234, 150, 1084]);
  assert.equal(formula(ws, name, "F"), `SUM(B${n}:E${n})`);
  assert.equal(formula(ws, name, "H"), `F${n}-G${n}`);
  assert.equal(formula(ws, name, "I"), `IF(F${n}>0,G${n}/F${n},"—")`);
  assert.equal(values(ws, name)[7], 150 / 1234);
  assert.deepEqual(labels(ws), ["시심나", "시심나/운영비", name]);
});

test("환불 열은 받은 환불이 없어도 항상 표시된다", async () => {
  const header = ["항목", "예산수령", "회비", "기타수입", "환불", "수입 합계", "지출", "잔액", "집행률"];
  for (const data of [
    input([]),
    input([["rent", "budget", "in", 100]]),
    input([["rent", "refund", "out", 100]]),
    input([["rent", "refund", "in", 100]]),
  ]) {
    const ws = await sheet2(data);
    assert.deepEqual(ws.getRow(2).values.slice(1), header);
    if (!data.entries.some((e) => e.kind === "refund" && e.direction === "in")) {
      for (const name of labels(ws)) assert.equal(values(ws, name)[3], 0);
    }
  }
});

test("수입 합계가 0 이하이면 집행률은 —, 음수 잔액은 빨간색이다", async () => {
  const ws = await sheet2(input([
    ["rent", "expense", "out", 1000],
    ["cm", "income", "in", 2000],
    ["cm", "expense", "out", 500],
  ]));
  const expenseOnly = values(ws, "시심나/운영비/경상비");
  assert.equal(expenseOnly[4], 0);
  assert.equal(expenseOnly[6], -1000);
  assert.equal(expenseOnly[7], "—");
  const n = rowNumber(ws, "시심나/운영비/경상비");
  assert.equal(formula(ws, "시심나/운영비/경상비", "I"), `IF(F${n}>0,G${n}/F${n},"—")`);
  assert.equal(ws.getCell(`H${n}`).font.color.argb, "FFB3261E");
  assert.equal(values(ws, "시심나/운영비/CM모임")[7], 0.25);

  const conditional = ws.conditionalFormattings.find((c) => String(c.ref).startsWith("H3:"));
  assert.ok(conditional);

  const empty = await sheet2(input([]));
  assert.deepEqual(labels(empty), ["시심나"]);
  assert.deepEqual(values(empty, "시심나"), [0, 0, 0, 0, 0, 0, 0, "—"]);
});

test("연말 잔액이 맨 위 항목의 잔액과 다를 때만 차이 설명 줄을 쓴다", async () => {
  const base = [
    ["rent", "budget", "in", 10000],
    ["rent", "expense", "out", 3000],
  ];
  const count = 3;

  const normal = await sheet2(input(base));
  assert.deepEqual(extras(normal, count), []);

  const transfer = await sheet2(input([...base, [null, "transfer", "out", 2000]]));
  assert.deepEqual(extras(transfer, count), [
    "전년 이월 0 + 올해 잔액 7,000 + 이체 순액 −2,000 = 연말 잔액 5,000",
  ]);
  assert.equal(values(transfer, "시심나")[6], 7000);

  const carry = await sheet2(input(base, { opening: 1000 }));
  assert.deepEqual(extras(carry, count), [
    "전년 이월 1,000 + 올해 잔액 7,000 + 이체 순액 0 = 연말 잔액 8,000",
  ]);

  const offset = await sheet2(input([
    ...base,
    [null, "transfer", "out", 2000],
    [null, "transfer", "in", 2000],
  ]));
  assert.deepEqual(extras(offset, count), []);
});

test("항목 미지정 거래가 있어도 맨 위 항목의 직접 금액은 한 번만 더한다", async () => {
  const ws = await sheet2(input([
    ["root", "income", "in", 100],
    [null, "income", "in", 20],
  ]));
  assert.deepEqual(labels(ws), ["시심나", "항목 미지정"]);
  assert.equal(formula(ws, "시심나", "D"), `SUM(D${rowNumber(ws, "항목 미지정")})+100`);
  assert.equal(values(ws, "시심나")[4], 120);
});

test("맨 위 항목이 여러 개이면 장부 이름 아래에 각 항목의 전체 경로를 표시한다", async () => {
  const ws = await sheet2(input([
    ["rent", "budget", "in", 100],
    ["second", "expense", "out", 40],
    [null, "income", "in", 20],
  ], {
    cats: [...categories, { id: "second", parent_id: null, name: "두번째", depth: 1, sort_path: ["100"] }],
  }));
  assert.deepEqual(labels(ws), ["시심나", "시심나", "시심나/운영비", "시심나/운영비/경상비", "두번째", "항목 미지정"]);
  assert.equal(ws.getCell("D3").value.formula, "SUM(D4,D7,D8)");
  assert.deepEqual(["F", "G", "H"].map((c) => cellValue(ws.getCell(`${c}3`))), [120, 40, 80]);
});

test("항목 목록이 없으면 거래에 적힌 경로로 트리를 만든다", async () => {
  const data = input([
    [null, "budget", "in", 100],
    [null, "expense", "out", 30],
  ], { cats: [] });
  data.entries[0].category_path = "시심나/운영비";
  data.entries[1].category_path = "시심나/운영비/경상비";
  const ws = await sheet2(data);
  assert.deepEqual(labels(ws), ["시심나", "시심나/운영비", "시심나/운영비/경상비"]);
  assert.equal(formula(ws, "시심나/운영비", "B"), `SUM(B${rowNumber(ws, "시심나/운영비/경상비")})+100`);
  assert.deepEqual(values(ws, "시심나").slice(4, 7), [100, 30, 70]);
});

test("A열은 긴 항목 경로에 맞춰 넓어지고 시트 1의 열은 그대로다", async () => {
  const long = "아주 긴 이름의 세부 항목으로 열 너비를 확인하는 항목";
  const data = input([["long", "budget", "in", 100]], {
    cats: [...categories, { id: "long", parent_id: "cm", name: long, depth: 4, sort_path: ["999"] }],
  });
  const wb = await workbook(data);
  const ws = wb.getWorksheet("항목별 합계 요약");
  assert.equal(labels(ws).at(-1), `시심나/운영비/CM모임/${long}`);
  assert.ok(ws.getColumn(1).width > 34);
  assert.deepEqual(wb.worksheets[0].getRow(1).values.slice(1), [
    "청구일", "입력자", "이체일", "구분", "항목", "내용", "수입", "지출", "잔액", "메모", "증빙번호",
  ]);
});
