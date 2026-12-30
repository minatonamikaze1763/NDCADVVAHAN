"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const page=fs.readFileSync(require.resolve("../index.html"),"utf8");
test("Android hero and navigation links land on a dedicated accessible APK download section",()=>{
  assert.equal((page.match(/id="android-app"/g)||[]).length,1);
  assert.ok((page.match(/href="#android-app"/g)||[]).length>=2);
  const section=page.match(/<section id="android-app"[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.ok(section);
  assert.match(section,/aria-labelledby="ndcAndroidAppHeading"/);
  assert.match(section,/<h2[^>]*id="ndcAndroidAppHeading"/);
  assert.match(section,/href="https:\/\/github\.com\/minatonamikaze1763\/NDCADVVAHAN\/releases\/latest\/download\/NDC-Cloud\.apk">Download Android APK/);
  assert.match(section,/Android 8\.0 or later/);
  assert.match(section,/active DealerSphere ERP demo and paid accounts/);
  assert.match(section,/individual employee ID/);
  assert.match(section,/href="#android-apk-tutorial"/);
  assert.match(section,/href="https:\/\/nextdimensioncustoms\.in\/dealersphere\/#subscription"/);
});
test("Limited Cloud comparison and downloadable tutorial remain intact",()=>{
  assert.match(page,/<th scope="row">Android APK access<\/th><td>Not included — browser-only<\/td><td>Included, subject to active ERP access and employee permissions<\/td>/);
  assert.match(page,/href="downloads\/VAHAN-NDC-TOOL_Android-APK-User-Guide\.pptx" download/);
});
