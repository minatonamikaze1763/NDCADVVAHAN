"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const mapper = require("../upload/tvs-dms-grn.js");
const ui = fs.readFileSync(path.join(__dirname, "../upload/inventory-workspace.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "../upload/index.html"), "utf8");

const header = "Sl NO\tBranch\tVeh Category\tVeh Model\tVeh Color\tFrame No\tEngine No\tSeries\tHSN Code\tManufacturing Month / Year";
const line = (number, category, model, colour, vin, engine, series, hsn = "", date = "") =>
  [number, "AUTOSPHERE LLP", category, model, colour, vin, engine, series, hsn, date].join("\t");
const exportData = (...lines) => "15284\r\n" + header + "\r\n" + lines.join("\r\n") + "\r\n";

test("TVS V501 .xls text export maps 2026 chassis month/year, category, model, colour and HSN", () => {
  const parsed = mapper.parse(exportData(
    line(1, "Moped", "TVS XL 100 HD", "TVSXL100 BLUE", "MD621BP20T1H34138", "BP2HT1636540", "XL 100"),
    line(2, "Scooter", "TVS IQUBE", "TVS BLUE", "MD621BP20T1P34139", "EV123", "IQUBE"),
    line(3, "Scooter", "TVS ORBITER", "TVS GREEN", "MD621BP20T1K34140", "EV456", "ORBITER", "87112069")
  ));
  assert.equal(parsed.recognized, true);
  assert.equal(parsed.rows.length, 3);
  assert.deepEqual([parsed.electric, parsed.petrol], [2, 1]);
  assert.equal(parsed.rows[0].variant, "Moped");
  assert.equal(parsed.rows[0].vehicleModel, "TVS XL 100 HD");
  assert.equal(parsed.rows[0].vehicleColor, "TVSXL100 BLUE");
  assert.equal(parsed.rows[0].manufacturingMonthYear, "08/2026");
  assert.equal(parsed.rows[1].manufacturingMonthYear, "12/2026");
  assert.equal(parsed.rows[2].manufacturingMonthYear, "09/2026");
  assert.equal(parsed.rows[0].hsnCode, "87112019");
  assert.equal(parsed.rows[1].hsnCode, "87112060");
  assert.equal(parsed.rows[2].hsnCode, "87112069", "A supplied HSN takes precedence");
  assert.equal(parsed.invalid.length, 0);
});

test("VIN decoding follows TVS year 10/month 12 codebook without invoice-date guesses", () => {
  const years = { A:"2010", P:"2023", R:"2024", S:"2025", T:"2026", V:"2027" };
  const months = { A:"01", B:"02", C:"03", D:"04", E:"05", F:"06", G:"07", H:"08", K:"09", L:"10", N:"11", P:"12" };
  for (const [yearCode,year] of Object.entries(years)) {
    for (const [monthCode,month] of Object.entries(months)) {
      assert.equal(mapper.decodeVin("MD621BP20" + yearCode + "1" + monthCode + "34138"), month + "/" + year);
    }
  }
  assert.throws(() => mapper.decodeVin("MD621BP20T1Z34138"), /Unknown TVS/);
  assert.throws(() => mapper.decodeVin("MA621BP20T1H34138"), /TVS chassis/);
});

test("Duplicate chassis and engine are ignored inside the DMS export", () => {
  const p = mapper.parse(exportData(
    line(1, "Scooter", "Jupiter", "Blue", "MD621BP20T1P34138", "ENG1", "JUPITER"),
    line(2, "Scooter", "Jupiter", "Blue", "MD621BP20T1P34138", "ENG2", "JUPITER"),
    line(3, "Scooter", "Jupiter", "Blue", "MD621BP20T1P34139", "ENG1", "JUPITER")
  ));
  assert.equal(p.rows.length, 1);
  assert.equal(p.duplicateInFile, 2);
});

test("Bad VIN and missing mandatory fields are excluded, not sent as GRNs", () => {
  const p = mapper.parse(exportData(
    line(1, "Scooter", "Jupiter", "Blue", "MD621BP20T1Z34138", "ENG1", "JUPITER"),
    line(2, "Scooter", "", "Blue", "MD621BP20T1H34139", "ENG2", "JUPITER"),
    line(3, "Scooter", "Jupiter", "Blue", "MD621BP20T1H34140", "ENG3", "JUPITER")
  ));
  assert.equal(p.rows.length, 1);
  assert.equal(p.invalid.length, 2);
  assert.equal(p.rows[0].manufacturingMonthYear, "08/2026");
});

test("Supplied manufacturing month and HSN take precedence over inferred defaults", () => {
  const p = mapper.parse(exportData(
    line(1, "Scooter", "Jupiter", "Black", "MD621BP20T1P34138", "ENG4", "JUPITER", "87112099", "2026-09")
  ));
  assert.equal(p.rows[0].manufacturingMonthYear, "09/2026");
  assert.equal(p.rows[0].hsnCode, "87112099");
  assert.equal(p.inferredManufacturing, 0);
  assert.equal(p.providedHsn, 1);
});

test("Unknown inputs remain on original NDC CSV import path", () => {
  assert.equal(mapper.parse("Chassis number,Engine number,Vehicle model\nMD621BP20T1H34138,E1,Jupiter\n").recognized, false);
});

test("Mapped CSV uses existing server-provided field labels and order", () => {
  const rows = [{ chassisNumber:"MD621BP20T1H34138", vehicleModel:'XL "Winner"' }];
  const schema = [{ key:"chassisNumber",label:"Chassis number" },{ key:"vehicleModel",label:"Vehicle model" }];
  const csv = mapper.toCanonicalCsv(rows,schema);
  assert.match(csv,/^﻿"Chassis number","Vehicle model"\r\n"MD621BP20T1H34138","XL ""Winner"""/);
});

test("Inventory UI auto-submits V501 through existing GRN API without affecting standard template", () => {
  assert.match(html,/tvs-dms-grn\.js[^"]*" defer><\/script>[\s\S]*inventory-workspace\.js/);
  assert.match(ui,/const dms = await readDmsWorkbook\(file, contents\)/);
  assert.match(ui,/if \(dms\.recognized\)[\s\S]*await importCsvGrn\(\)/);
  assert.match(ui,/request\(API_BASE \+ "\/grn"/);
  assert.match(ui,/NDC_Vehicle_GRN_Template\.csv/);
  assert.match(ui,/if \(!canCreateGrn \|\| !canManageGrn\(\)\)/);
});
