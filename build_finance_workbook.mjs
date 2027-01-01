import fs from "node:fs/promises";
import { Workbook, SpreadsheetFile } from "@oai/artifact-tool";

const outputDir = "C:/Users/cloud/Desktop/Cyber KTV Claude/outputs/monthly_finance_planner_transfers";
const currency = '"$"#,##0;[Red]("$"#,##0);-';
const percent = '0%;[Red](0%);-';
const navy = "#17365D";
const blue = "#1F4E78";
const teal = "#0F766E";
const paleBlue = "#D9EAF7";
const paleTeal = "#DDEBF7";
const paleGreen = "#E2F0D9";
const paleGold = "#FFF2CC";
const paleRed = "#FCE4D6";
const gray = "#F3F6F8";

function title(sheet, text, range) {
  const r = sheet.getRange(range);
  r.merge(); r.values = [[text]];
  r.format = { fill: navy, font: { bold: true, color: "#FFFFFF", size: 16 }, horizontalAlignment: "left", verticalAlignment: "center" };
  r.format.rowHeight = 28;
}
function section(sheet, text, range) {
  const r = sheet.getRange(range);
  r.merge(); r.values = [[text]];
  r.format = { fill: blue, font: { bold: true, color: "#FFFFFF" }, horizontalAlignment: "left" };
}
function header(sheet, range) {
  const r = sheet.getRange(range);
  r.format = { fill: blue, font: { bold: true, color: "#FFFFFF" }, horizontalAlignment: "center", verticalAlignment: "center", wrapText: true, borders: { preset: "outside", style: "thin", color: "#A6A6A6" } };
  r.format.rowHeight = 26;
}
function linked(range) { range.format.font = { color: "#008000" }; }

const wb = Workbook.create();
const summary = wb.worksheets.add("Summary");
const dashboard = wb.worksheets.add("Dashboard & Analytics");
const cashflow = wb.worksheets.add("Monthly Cashflow");
const records = wb.worksheets.add("Data Records");
[summary, dashboard, cashflow, records].forEach(s => { s.showGridLines = false; });

// Data Records: editable source of truth
title(records, "Personal Finance Data Records", "A1:U1");
records.getRange("A2:H2").merge(); records.getRange("A2").values = [["Editable transaction records — use the Type, Category, and Account dropdowns. For transfers, select both From Account and Transfer To."]];
records.getRange("A2").format = { fill: paleGold, font: { italic: true, color: "#7F6000" } };
records.getRange("A3:H3").values = [["Date", "Type", "Category", "Description", "Amount", "From Account", "Transfer To", "Notes"]]; header(records, "A3:H3");

const months = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1));
const expenseMap = [
  ["Housing", "Rent", 1500], ["Food", "Groceries", 520], ["Transport", "Transport & fuel", 220],
  ["Utilities", "Utilities", 180], ["Lifestyle", "Dining & leisure", 260]
];
const tx = [];
months.forEach((m, i) => {
  tx.push([new Date(2026, i, 1), "Income", "Salary", "Primary salary", 4800, "DBS Multiplier", "", "Sample income"]);
  tx.push([new Date(2026, i, 15), "Income", "Freelance", "Freelance project", i % 3 === 0 ? 650 : 350, "DBS Multiplier", "", "Sample income"]);
  expenseMap.forEach((x, j) => tx.push([new Date(2026, i, 3 + j * 4), "Expense", x[0], x[1], x[2] + (i % 4) * (j + 4), "OCBC 365 Card", "", "Sample expense"]));
  tx.push([new Date(2026, i, 20), "Savings", "Emergency Fund", "Automatic transfer", 500, "DBS Savings", "", "Goal contribution"]);
  tx.push([new Date(2026, i, 25), "Savings", "Travel Fund", "Automatic transfer", 200, "DBS Savings", "", "Goal contribution"]);
  tx.push([new Date(2026, i, 28), "Debt Payment", "Student Loan", "Monthly payment", 350, "DBS Multiplier", "", "Debt reduction"]);
  tx.push([new Date(2026, i, 30), "Transfer", "Account Transfer", "Monthly cash transfer", 300, "DBS Multiplier", "Cash Wallet", "Transfer between accounts"]);
});
records.getRange(`A4:H${tx.length + 3}`).values = tx;
records.getRange(`A4:A${tx.length + 3}`).format.numberFormat = "yyyy-mm-dd";
records.getRange(`E4:E${tx.length + 3}`).format.numberFormat = currency;
records.getRange(`A4:H${tx.length + 3}`).format.font = { color: "#0000FF" };
records.getRange(`A3:H${tx.length + 3}`).format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" };
records.getRange(`A3:H${tx.length + 3}`).format.autofitColumns();
records.getRange(`A4:H${tx.length + 3}`).format.rowHeight = 18;
records.getRange(`B4:B${tx.length + 3}`).dataValidation = { rule: { type: "list", values: ["Income", "Expense", "Savings", "Debt Payment", "Transfer"] } };
records.getRange("B4:B1000").dataValidation = { rule: { type: "list", values: ["Income", "Expense", "Savings", "Debt Payment", "Transfer"] } };

section(records, "Goals (editable targets, formula-driven progress)", "I3:M3");
records.getRange("I4:M4").values = [["Goal", "Target Amount", "Saved to Date", "Target Date", "Progress"]]; header(records, "I4:M4");
records.getRange("I5:J7").values = [["Emergency Fund", 15000], ["Travel Fund", 3000], ["Retirement", 10000]];
records.getRange("L5:L7").values = [[new Date(2026, 12, 31), new Date(2026, 9, 30), new Date(2027, 11, 31)]];
records.getRange("K5:K7").formulas = [[`=SUMIFS($E$4:$E$1000,$B$4:$B$1000,"Savings",$C$4:$C$1000,I5)`],[`=SUMIFS($E$4:$E$1000,$B$4:$B$1000,"Savings",$C$4:$C$1000,I6)`],[`=SUMIFS($E$4:$E$1000,$B$4:$B$1000,"Savings",$C$4:$C$1000,I7)`]];
records.getRange("M5:M7").formulas = [["=IFERROR(K5/J5,0)"],["=IFERROR(K6/J6,0)"],["=IFERROR(K7/J7,0)"]];
records.getRange("I5:J7").format.font = { color: "#0000FF" };
linked(records.getRange("K5:K7")); linked(records.getRange("M5:M7"));
records.getRange("J5:K7").format.numberFormat = currency; records.getRange("L5:L7").format.numberFormat = "mmm yyyy"; records.getRange("M5:M7").format.numberFormat = percent;
records.getRange("I4:M7").format.borders = { preset: "all", style: "thin", color: "#D9E2F3" };
records.getRange("M5:M7").conditionalFormats.add("dataBar", { color: "#70AD47", gradient: true });

section(records, "Debt Register", "O3:U3");
records.getRange("O4:U4").values = [["Debt", "Starting Balance", "Current Balance", "Monthly Payment", "APR", "Est. Months Left", "Status"]]; header(records, "O4:U4");
records.getRange("O5:P6").values = [["Student Loan", 18000], ["Credit Card", 3200]];
records.getRange("R5:S6").values = [[350, 0.052], [150, 0.199]];
records.getRange("Q5:Q6").formulas = [[`=P5-SUMIFS($E$4:$E$1000,$B$4:$B$1000,"Debt Payment",$C$4:$C$1000,O5)`],[`=P6-SUMIFS($E$4:$E$1000,$B$4:$B$1000,"Debt Payment",$C$4:$C$1000,O6)`]];
records.getRange("T5:T6").formulas = [["=IFERROR(ROUNDUP(Q5/R5,0),0)"],["=IFERROR(ROUNDUP(Q6/R6,0),0)"]];
records.getRange("U5:U6").formulas = [["=IF(Q5<=0,\"Paid Off\",\"Active\")"],["=IF(Q6<=0,\"Paid Off\",\"Active\")"]];
records.getRange("O5:P6").format.font = { color: "#0000FF" }; records.getRange("R5:S6").format.font = { color: "#0000FF" };
linked(records.getRange("Q5:Q6")); linked(records.getRange("T5:U6"));
records.getRange("P5:R6").format.numberFormat = currency; records.getRange("S5:S6").format.numberFormat = "0.0%"; records.getRange("T5:T6").format.numberFormat = "#,##0";
records.getRange("O4:U6").format.borders = { preset: "all", style: "thin", color: "#D9E2F3" };
section(records, "Account Setup (add account names here)", "I10:M10");
records.getRange("I11:M11").values = [["Account Name", "Institution", "Account Type", "Opening Balance", "Status"]]; header(records, "I11:M11");
records.getRange("I12:M15").values = [["DBS Multiplier", "DBS", "Checking", 2500, "Active"], ["DBS Savings", "DBS", "Savings", 3000, "Active"], ["OCBC 365 Card", "OCBC", "Credit Card", -1200, "Active"], ["Cash Wallet", "Cash", "Cash", 150, "Active"]];
records.getRange("I12:M30").format.font = { color: "#0000FF" };
records.getRange("L12:L30").format.numberFormat = currency;
records.getRange("I11:M30").format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" };
records.getRange("K12:K30").dataValidation = { rule: { type: "list", values: ["Checking", "Savings", "Credit Card", "Cash", "Investment", "Other"] } };
records.getRange("M12:M30").dataValidation = { rule: { type: "list", values: ["Active", "Inactive"] } };
records.getRange("F4:F1000").dataValidation = { rule: { type: "list", formula1: "$I$12:$I$30" } };
records.getRange("G4:G1000").dataValidation = { rule: { type: "list", formula1: "$I$12:$I$30" } };
records.getRange("I32:M32").merge(); records.getRange("I32").values = [["Add a new account on the next blank row. It will appear in the Account dropdown for new records."]]; records.getRange("I32").format = { fill: paleGold, font: { italic: true, color: "#7F6000" }, wrapText: true };
section(records, "Category Setup (customize transaction categories)", "I35:M35");
records.getRange("I36:J36").values = [["Category", "Used For"]]; header(records, "I36:J36");
records.getRange("I37:J54").values = [
  ["Salary", "Income"], ["Freelance", "Income"], ["Interest", "Income"],
  ["Housing", "Expense"], ["Food", "Expense"], ["Transport", "Expense"], ["Utilities", "Expense"], ["Lifestyle", "Expense"], ["Healthcare", "Expense"], ["Insurance", "Expense"], ["Education", "Expense"], ["Gifts", "Expense"],
  ["Emergency Fund", "Savings"], ["Travel Fund", "Savings"], ["Retirement", "Savings"],
  ["Student Loan", "Debt Payment"], ["Credit Card", "Debt Payment"], ["Account Transfer", "Transfer"]
];
records.getRange("I37:J60").format.font = { color: "#0000FF" };
records.getRange("I36:J60").format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" };
records.getRange("J37:J60").dataValidation = { rule: { type: "list", values: ["Income", "Expense", "Savings", "Debt Payment"] } };
records.getRange("C4:C1000").dataValidation = { rule: { type: "list", formula1: "$I$37:$I$60" } };
records.getRange("I62:M62").merge(); records.getRange("I62").values = [["Add categories in the blank rows above. They will appear in the Category dropdown for new transactions."]]; records.getRange("I62").format = { fill: paleGold, font: { italic: true, color: "#7F6000" }, wrapText: true };
records.getRange("I1:U20").format.columnWidth = 15;
records.getRange("A:A").format.columnWidth = 13; records.getRange("B:B").format.columnWidth = 14; records.getRange("C:C").format.columnWidth = 17; records.getRange("D:D").format.columnWidth = 22; records.getRange("E:E").format.columnWidth = 13; records.getRange("F:F").format.columnWidth = 18; records.getRange("G:G").format.columnWidth = 18; records.getRange("H:H").format.columnWidth = 22;
records.freezePanes.freezeRows(3);

// Monthly Cashflow
title(cashflow, "Monthly Cashflow Plan", "A1:H1");
cashflow.getRange("A2:H2").merge(); cashflow.getRange("A2").values = [["All results pull from Data Records. Add transactions there to update this schedule automatically."]]; cashflow.getRange("A2").format = { fill: paleGold, font: { italic: true, color: "#7F6000" } };
cashflow.getRange("A4:H4").values = [["Month", "Income", "Expenses", "Savings", "Debt Payments", "Net Cashflow", "Savings Rate", "Expense Ratio"]]; header(cashflow, "A4:H4");
cashflow.getRange("A5:A16").values = months.map(x => [x]); cashflow.getRange("A5:A16").format.numberFormat = "mmm yyyy";
for (let r = 5; r <= 16; r++) {
  cashflow.getRange(`B${r}:H${r}`).formulas = [[
    `=SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$B$4:$B$1000,"Income",'Data Records'!$A$4:$A$1000,">="&A${r},'Data Records'!$A$4:$A$1000,"<"&EDATE(A${r},1))`,
    `=SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$B$4:$B$1000,"Expense",'Data Records'!$A$4:$A$1000,">="&A${r},'Data Records'!$A$4:$A$1000,"<"&EDATE(A${r},1))`,
    `=SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$B$4:$B$1000,"Savings",'Data Records'!$A$4:$A$1000,">="&A${r},'Data Records'!$A$4:$A$1000,"<"&EDATE(A${r},1))`,
    `=SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$B$4:$B$1000,"Debt Payment",'Data Records'!$A$4:$A$1000,">="&A${r},'Data Records'!$A$4:$A$1000,"<"&EDATE(A${r},1))`,
    `=B${r}-C${r}-D${r}-E${r}`, `=IFERROR(D${r}/B${r},0)`, `=IFERROR(C${r}/B${r},0)`
  ]];
}
cashflow.getRange("A17:H17").values = [["Year Total", null, null, null, null, null, null, null]];
cashflow.getRange("B17:H17").formulas = [["=SUM(B5:B16)", "=SUM(C5:C16)", "=SUM(D5:D16)", "=SUM(E5:E16)", "=SUM(F5:F16)", "=IFERROR(D17/B17,0)", "=IFERROR(C17/B17,0)"]];
cashflow.getRange("A17:H17").format = { fill: paleBlue, font: { bold: true }, borders: { preset: "doubleBottom", style: "thin", color: blue } };
linked(cashflow.getRange("B5:H17"));
cashflow.getRange("B5:F17").format.numberFormat = currency; cashflow.getRange("G5:H17").format.numberFormat = percent;
cashflow.getRange("F5:F16").conditionalFormats.add("cellIs", { operator: "lessThan", formula: 0, format: { fill: paleRed, font: { color: "#9C0006" } } });
cashflow.getRange("A4:H17").format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" };
cashflow.getRange("A:H").format.columnWidth = 16; cashflow.getRange("A:A").format.columnWidth = 14; cashflow.freezePanes.freezeRows(4);

// Summary
title(summary, "Personal Finance Summary • 2026", "A1:H1");
summary.getRange("A2:H2").merge(); summary.getRange("A2").values = [["Green text = linked formula • Blue text = editable input in Data Records • Sample figures are included for illustration."]]; summary.getRange("A2").format = { fill: paleGold, font: { italic: true, color: "#7F6000" } };
summary.getRange("A4:B4").values = [["Annual Income", null]]; summary.getRange("D4:E4").values = [["Annual Expenses", null]]; summary.getRange("G4:H4").values = [["Net Cashflow", null]];
summary.getRange("A5:B5").values = [["Savings Contributions", null]]; summary.getRange("D5:E5").values = [["Debt Payments", null]]; summary.getRange("G5:H5").values = [["Savings Rate", null]];
summary.getRange("B4").formulas = [["='Monthly Cashflow'!B17"]]; summary.getRange("E4").formulas = [["='Monthly Cashflow'!C17"]]; summary.getRange("H4").formulas = [["='Monthly Cashflow'!F17"]]; summary.getRange("B5").formulas = [["='Monthly Cashflow'!D17"]]; summary.getRange("E5").formulas = [["='Monthly Cashflow'!E17"]]; summary.getRange("H5").formulas = [["='Monthly Cashflow'!G17"]];
for (const r of ["A4:B5", "D4:E5", "G4:H5"]) { summary.getRange(r).format = { fill: gray, borders: { preset: "outside", style: "thin", color: "#A6A6A6" } }; }
summary.getRange("A4:H5").format.font = { bold: true }; linked(summary.getRange("B4:B5")); linked(summary.getRange("E4:E5")); linked(summary.getRange("H4:H5"));
summary.getRange("B4:B5").format.numberFormat = currency; summary.getRange("E4:E5").format.numberFormat = currency; summary.getRange("H4").format.numberFormat = currency; summary.getRange("H5").format.numberFormat = percent;
section(summary, "Goals at a Glance", "A8:D8"); summary.getRange("A9:D9").values = [["Goal", "Target", "Saved", "Progress"]]; header(summary, "A9:D9");
summary.getRange("A10:D12").formulas = [["='Data Records'!I5", "='Data Records'!J5", "='Data Records'!K5", "='Data Records'!M5"], ["='Data Records'!I6", "='Data Records'!J6", "='Data Records'!K6", "='Data Records'!M6"], ["='Data Records'!I7", "='Data Records'!J7", "='Data Records'!K7", "='Data Records'!M7"]]; linked(summary.getRange("A10:D12")); summary.getRange("B10:C12").format.numberFormat = currency; summary.getRange("D10:D12").format.numberFormat = percent; summary.getRange("D10:D12").conditionalFormats.add("dataBar", { color: "#70AD47", gradient: true });
section(summary, "Debt Snapshot", "F8:H8"); summary.getRange("F9:H9").values = [["Debt", "Current Balance", "Months Left"]]; header(summary, "F9:H9"); summary.getRange("F10:H11").formulas = [["='Data Records'!O5", "='Data Records'!Q5", "='Data Records'!T5"], ["='Data Records'!O6", "='Data Records'!Q6", "='Data Records'!T6"]]; linked(summary.getRange("F10:H11")); summary.getRange("G10:G11").format.numberFormat = currency;
summary.getRange("A9:D12").format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" }; summary.getRange("F9:H11").format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" };
summary.getRange("A:H").format.columnWidth = 17; summary.getRange("A:A").format.columnWidth = 20; summary.freezePanes.freezeRows(2);

// Dashboard
title(dashboard, "Dashboard & Analytics", "A1:Q1");
dashboard.getRange("A2:Q2").merge(); dashboard.getRange("A2").values = [["Current annual view based on the monthly cashflow schedule and underlying transaction records."]]; dashboard.getRange("A2").format = { fill: paleGold, font: { italic: true, color: "#7F6000" } };
dashboard.getRange("A4:B4").values = [["Income", null]]; dashboard.getRange("D4:E4").values = [["Expenses", null]]; dashboard.getRange("G4:H4").values = [["Savings", null]]; dashboard.getRange("J4:K4").values = [["Debt Balance", null]];
dashboard.getRange("B4").formulas = [["='Summary'!B4"]]; dashboard.getRange("E4").formulas = [["='Summary'!E4"]]; dashboard.getRange("H4").formulas = [["='Summary'!B5"]]; dashboard.getRange("K4").formulas = [["=SUM('Data Records'!Q5:Q6)"]];
for (const r of ["A4:B4", "D4:E4", "G4:H4", "J4:K4"]) { dashboard.getRange(r).format = { fill: gray, font: { bold: true }, borders: { preset: "outside", style: "thin", color: "#A6A6A6" } }; }
linked(dashboard.getRange("B4")); linked(dashboard.getRange("E4")); linked(dashboard.getRange("H4")); linked(dashboard.getRange("K4")); dashboard.getRange("B4").format.numberFormat = currency; dashboard.getRange("E4").format.numberFormat = currency; dashboard.getRange("H4").format.numberFormat = currency; dashboard.getRange("K4").format.numberFormat = currency;
section(dashboard, "Monthly Trend Data", "A7:H7"); dashboard.getRange("A8:D8").values = [["Month", "Income", "Outflows", "Net Cashflow"]]; header(dashboard, "A8:D8");
for (let r = 9; r <= 20; r++) { const src = r - 4; dashboard.getRange(`A${r}:D${r}`).formulas = [[`=TEXT('Monthly Cashflow'!A${src},"mmm")`, `='Monthly Cashflow'!B${src}`, `='Monthly Cashflow'!C${src}+'Monthly Cashflow'!D${src}+'Monthly Cashflow'!E${src}`, `='Monthly Cashflow'!F${src}`]]; }
linked(dashboard.getRange("A9:D20")); dashboard.getRange("B9:D20").format.numberFormat = currency;
section(dashboard, "Expense Mix", "F7:G7"); dashboard.getRange("F8:G8").values = [["Category", "Annual Spend"]]; header(dashboard, "F8:G8");
const cats = ["Housing", "Food", "Transport", "Utilities", "Lifestyle"];
dashboard.getRange("F9:F13").values = cats.map(x => [x]); dashboard.getRange("G9:G13").formulas = cats.map((_, i) => [`=SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$B$4:$B$1000,"Expense",'Data Records'!$C$4:$C$1000,F${9+i})`]); linked(dashboard.getRange("G9:G13")); dashboard.getRange("G9:G13").format.numberFormat = currency;
dashboard.getRange("A8:D20").format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" }; dashboard.getRange("F8:G13").format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" };
const line = dashboard.charts.add("line", dashboard.getRange("A8:D20")); line.title = "Monthly Inflows, Outflows & Net Cashflow"; line.hasLegend = true; line.yAxis = { numberFormatCode: "$#,##0" }; line.setPosition("I7", "Q20");
const pie = dashboard.charts.add("doughnut", dashboard.getRange("F8:G13")); pie.title = "Expense Mix"; pie.hasLegend = true; pie.setPosition("A22", "H36");
section(dashboard, "Account Balances", "A22:D22");
dashboard.getRange("A23:D23").values = [["Account", "Type", "Opening Balance", "Tracked Balance"]]; header(dashboard, "A23:D23");
for (let r = 24; r <= 31; r++) { const src = r - 12; dashboard.getRange(`A${r}:D${r}`).formulas = [[`=IF('Data Records'!I${src}="","",'Data Records'!I${src})`, `=IF('Data Records'!I${src}="","",'Data Records'!K${src})`, `=IF('Data Records'!I${src}="","",'Data Records'!L${src})`, `=IF(A${r}="","",C${r}+SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$F$4:$F$1000,A${r},'Data Records'!$B$4:$B$1000,"Income")+SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$F$4:$F$1000,A${r},'Data Records'!$B$4:$B$1000,"Savings")-SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$F$4:$F$1000,A${r},'Data Records'!$B$4:$B$1000,"Expense")-SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$F$4:$F$1000,A${r},'Data Records'!$B$4:$B$1000,"Debt Payment")-SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$F$4:$F$1000,A${r},'Data Records'!$B$4:$B$1000,"Transfer")+SUMIFS('Data Records'!$E$4:$E$1000,'Data Records'!$G$4:$G$1000,A${r},'Data Records'!$B$4:$B$1000,"Transfer"))`]]; }
linked(dashboard.getRange("A24:D31")); dashboard.getRange("C24:D31").format.numberFormat = currency; dashboard.getRange("A23:D31").format.borders = { preset: "inside", style: "thin", color: "#D9E2F3" };
pie.setPosition("F22", "M36");
dashboard.getRange("A:Q").format.columnWidth = 14; dashboard.getRange("A:A").format.columnWidth = 16; dashboard.getRange("F:F").format.columnWidth = 16; dashboard.freezePanes.freezeRows(2);

await fs.mkdir(outputDir, { recursive: true });
wb.recalculate();
const output = await SpreadsheetFile.exportXlsx(wb);
await output.save(`${outputDir}/monthly_finance_planner_transfers.xlsx`);

const checks = await wb.inspect({ kind: "table", range: "Summary!A1:H12", include: "values,formulas", tableMaxRows: 15, tableMaxCols: 8 });
const errors = await wb.inspect({ kind: "match", searchTerm: "#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A", options: { useRegex: true, maxResults: 100 }, summary: "formula errors" });
for (const sheetName of ["Summary", "Dashboard & Analytics", "Monthly Cashflow", "Data Records"]) {
  const png = await wb.render({ sheetName, autoCrop: "all", scale: 1, format: "png" });
  await fs.writeFile(`${outputDir}/${sheetName.replaceAll(" ", "_").replaceAll("&", "and")}.png`, new Uint8Array(await png.arrayBuffer()));
}
console.log(checks.ndjson);
console.log(errors.ndjson);
console.log(`OUTPUT=${outputDir}/monthly_finance_planner_transfers.xlsx`);
