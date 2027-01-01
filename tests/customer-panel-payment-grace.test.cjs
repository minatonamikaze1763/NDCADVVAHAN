const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../customer-panel.js'), 'utf8');
const section = (start, end) => source.slice(source.indexOf('  function ' + start + '('), source.indexOf(end, source.indexOf('  function ' + start + '(')));
const code = section('vahanBillingDates', '  function cloudSummary(') +
  section('renewalPreview', '  function emailSettings(') +
  section('renewalCard', '  // Dealer settings:');
const paid = '2026-12-31T18:30:00Z', until = '2027-01-07T18:30:00Z';
const makeAccount = () => ({
  approved: true, maxDevices: 2, expiresAt: until,
  plan: { name: 'Basic', price: 1200, nextPaymentAt: paid },
  renewal: { accessExpiresAt: until, temporaryAccessUntil: until, nextPaymentAt: paid,
    panelExpiresAt: '2027-01-12T18:30:00Z', canRenew: true, extensionAccessAllowed: true, inGracePeriod: true }
});
function harness(account, now = '2027-01-04T00:00:00Z', months = 1, erp = false) {
  const root = {};
  class FixedDate extends Date { static now() { return +new Date(now); } }
  const ctx = vm.createContext({
    Date: FixedDate, serverClockOffset: 0, dashboardData: { account },
    isErpBillingAccount: () => erp, esc: x => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
    date: x => new Date(x).toISOString(), money: x => '₹' + x,
    accountPlans: [{ id: 'basic', name: 'Basic', maxDevices: 2, durationDays: 30, monthlyPrice: 1200 }],
    currentPlanId: () => 'basic', RENEWAL_PRICES: { basic: 1200 }, paymentTermsNotice: () => '',
    paymentBusy: false, appliedOffer: null, extraDevicesData: null, planDevices: (_, p) => p.maxDevices,
    $: id => id === 'ndcRenewalPreview' ? root : null,
    document: { querySelector: q => q.includes('renewalPlan') ? { value: 'basic' } : q.includes('renewalMonths') ? { value: months } : null }
  });
  vm.runInContext(code, ctx);
  return { dates: () => ctx.vahanBillingDates(account), card: () => ctx.subscriptionVisual(account),
    quick: () => ctx.renewalCard(account), preview: () => { ctx.renewalPreview(); return root.innerHTML; } };
}
test('manual grace displays actual paid expiry and temporary deadline (IST)', () => {
  const h = harness(makeAccount());
  assert.match(h.card(), /VAHAN NDC TOOL/);
  assert.match(h.card(), /SUBSCRIPTION EXPIRED ON<\/small><strong>01 Jan 2027/);
  assert.match(h.card(), /TEMPORARY ACCESS UNTIL<\/small><strong>08 Jan 2027/);
  assert.match(h.card(), /Your paid subscription has expired\. Temporary access has been provided until 8 January 2027\. Renewal will continue from your original expiry date\./);
  assert.match(h.card(), /Payment overdue/);
  assert.doesNotMatch(h.card(), /Active membership/);
  assert.equal(h.dates().renewalStart, Date.parse(paid));
  assert.match(h.quick(), /New paid expiry: 31 Jan 2027/);
  assert.match(h.preview(), /AFTER SUCCESSFUL PAYMENT<\/small><strong>31 Jan 2027/);
});
test('three months add 90 days from original expiry', () => {
  assert.match(harness(makeAccount(), undefined, 3).preview(), /AFTER SUCCESSFUL PAYMENT<\/small><strong>01 Apr 2027/);
});
test('lapsed manual extension retains overdue anchor and no active access claim', () => {
  const h = harness(makeAccount(), '2027-01-09T00:00:00Z');
  assert.equal(h.dates().temporaryActive, false);
  assert.match(h.card(), /no longer available/);
  assert.doesNotMatch(h.card(), /Temporary access active/);
  assert.match(h.preview(), /31 Jan 2027/);
});
test('blocked accounts cannot claim temporary access or quick renewal', () => {
  const a = makeAccount(); a.banned = true;
  const h = harness(a);
  assert.match(h.card(), /Access restricted/);
  assert.match(h.quick(), /id="ndcQuickRenew" disabled/);
  assert.doesNotMatch(h.card(), /Temporary access active/);
});
test('ordinary panel-only grace is not a payment extension', () => {
  const a = makeAccount(); a.expiresAt = paid;
  a.renewal = { accessExpiresAt: paid, nextPaymentAt: paid, inGracePeriod: true, canRenew: true };
  const h = harness(a);
  assert.equal(h.dates().hasGrant, false);
  assert.doesNotMatch(h.card(), /ndc-payment-grace/);
  assert.equal(h.dates().renewalStart, Date.parse('2027-01-04T00:00:00Z'));
  assert.match(h.quick(), /begin when payment is verified/);
});
test('verified renewal clears marker and restores regular early renewal', () => {
  const a = makeAccount(); a.expiresAt = '2027-01-30T18:30:00Z';
  a.renewal = { accessExpiresAt: a.expiresAt, nextPaymentAt: a.expiresAt, temporaryAccessUntil: null };
  const h = harness(a);
  assert.match(h.card(), /Active membership/);
  assert.doesNotMatch(h.card(), /Payment overdue/);
  assert.equal(h.dates().renewalStart, Date.parse(a.expiresAt));
  assert.match(h.preview(), /remaining paid time is preserved/);
});
test('insufficient renewal duration warns rather than promising restored access', () => {
  const h = harness(makeAccount(), '2027-02-04T00:00:00Z');
  assert.match(h.preview(), /does not cover all overdue days/);
  assert.match(h.quick(), /Choose more months/);
});
test('separate VAHAN grace is displayed in ERP account without enabling VAHAN quick payments', () => {
  const h = harness(makeAccount(), undefined, 1, true);
  assert.match(h.card(), /VAHAN NDC TOOL/);
  assert.equal(h.quick(), '');
});
