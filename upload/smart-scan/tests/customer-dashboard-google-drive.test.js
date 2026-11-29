import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const panel = await readFile(new URL("../../../customer-panel.js", import.meta.url), "utf8");
const html = await readFile(new URL("../../../customer-panel.html", import.meta.url), "utf8");
const css = await readFile(new URL("../../../customer-dashboard-refinements.css", import.meta.url), "utf8");

function getFunction(name) {
  const match = panel.match(new RegExp(`  function ${name}\\([^)]*\\) \\{[\\s\\S]*?^  \\}`, "m"));
  assert.ok(match, `Missing ${name} in customer-panel.js`);
  return vm.runInNewContext(`(${match[0].trim()})`);
}

const sectionsHidden = getFunction("googleDriveDashboardSectionsHidden");
const presentation = getFunction("googleDriveConnectionPresentation");

test("Cloud Dashboard sections depend only on permission and connection", () => {
  assert.equal(sectionsHidden({ isGoogleDriveAllowed: false }, { connected: true }), false);
  assert.equal(sectionsHidden({ isGoogleDriveAllowed: true }, { connected: false }), false);
  assert.equal(sectionsHidden({ isGoogleDriveAllowed: true }, { connected: true }), true);
});

test("A temporary synchronization error does not restore NDC Cloud sections", () => {
  const status = { connected: true, syncStatus: "sync_error", error: "Temporary sync issue" };
  assert.equal(sectionsHidden({ isGoogleDriveAllowed: true }, status), true);
  const view = presentation(status);
  assert.equal(view.connected, true);
  assert.equal(view.badgeClass, "is-connected");
  assert.equal(view.syncHasError, true);
});

test("Disconnected, reconnect-required and connection-error states have distinct badges", () => {
  assert.equal(presentation({ connected: false }).badgeClass, "is-disconnected");
  assert.equal(presentation({ connected: false, needsReauth: true }).badgeClass, "is-warning");
  assert.equal(presentation({ connected: false, error: "OAuth unavailable" }).badgeClass, "is-error");
});

test("Drive card actions and active-storage notice remain scoped to Cloud Dashboard", () => {
  assert.match(panel, /data-drive-connect/);
  assert.match(panel, /data-drive-disconnect/);
  assert.match(panel, /google-drive\/oauth\/start/);
  assert.match(panel, /google-drive\/connection/);
  assert.match(panel, /Google Drive Storage Active/);
  assert.match(panel, /aria-label="Google Drive"/);
  assert.doesNotMatch(panel, /EXCLUSIVE STORAGE/);
  assert.match(panel, /Your customer records and documents are managed through your dealership/);
  assert.match(panel, /id="ndcCloudDashboardSections"/);
  assert.match(css, /#ndcCloudDashboardSections\[hidden\]/);
  assert.match(css, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@media\(max-width:700px\)/);
  assert.match(html, /customer-dashboard-refinements\.css\?v=20261129-google-drive-dashboard/);
  assert.match(html, /customer-panel\.js\?v=20261129-google-drive-dashboard/);
});
