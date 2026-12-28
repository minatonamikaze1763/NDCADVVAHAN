import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {validAadhaar,validPan,validChassis,validPin,validMobile,validEmail,validDate} from "../validators.js";
import {parseAadhaar} from "../parsers/aadhaar-parser.js";
import {parsePan} from "../parsers/pan-parser.js";
import {parseSaleCard} from "../parsers/salecard-parser.js";
import {mergeDocuments} from "../confidence-engine.js";
import {parseAddress} from "../parsers/address-parser.js";

test("validates standard field formats without guessing",()=>{
  assert.equal(validPan("ABCDE1234F"),true);
  assert.equal(validPan("ABCDE1234"),false);
  assert.equal(validChassis("1HGCM82633A004352"),true);
  assert.equal(validChassis("SHORT"),false);
  assert.equal(validPin("503001"),true);
  assert.equal(validMobile("9876543210"),true);
  assert.equal(validEmail("a@example.in"),true);
  assert.equal(validDate("2024-02-29"),true);
  assert.equal(validDate("2023-02-29"),false);
  assert.equal(validAadhaar("123456789012"),false);
});

test("parses labeled values and does not invent a full birth date",()=>{
  const aadhaar=parseAadhaar("Name: Sample Person\nYear of Birth: 1990\nC/O: Example Person\nPIN: 503001");
  assert.equal(aadhaar.birthYear.value,"1990");
  assert.equal(aadhaar.dateOfBirth,undefined);
  assert.equal(aadhaar.careOfName.value,"Example Person");
  const labeledGuardian=parseAadhaar("Guardian Name: Example Person");
  assert.equal(labeledGuardian.careOfName.value,"Example Person");
  assert.equal(labeledGuardian.relationshipType.value,"Guardian's Name");
  const son=parseAadhaar("To\nEXAMPLE PERSON\nS/O: SAMPLE FATHER");
  assert.equal(son.fatherName.value,"SAMPLE FATHER");
  assert.equal(son.careOfName,undefined);
  assert.equal(parseAadhaar("D/O: SAMPLE FATHER").relationshipType.value,"D/O");
  assert.equal(parseAadhaar("W/O: SAMPLE SPOUSE").spouseName.value,"SAMPLE SPOUSE");
  assert.equal(parseAadhaar("C/O: SAMPLE RELATIVE").careOfName.value,"SAMPLE RELATIVE");
  const pan=parsePan("Name\nSample Person\nFather's Name\nExample Person\nABCDE1234F\n01/01/1990");
  assert.equal(pan.panNumber.value,"ABCDE1234F");
  const sale=parseSaleCard("Chassis No: 1HGCM82633A004352\nEngine No: EN123456\nMobile: 9876543210\nInvoice No: INV-123");
  assert.equal(sale.chassisNumber.value,"1HGCM82633A004352");
  assert.equal(sale.invoiceNumber.value,"INV-123");
  const prices=parseSaleCard("Ex-showroom price: 100000\nInvoice amount: 120000\nOn-road price: 135000");
  assert.equal(prices.exShowroomPrice.value,"100000");
  assert.equal(prices.invoiceAmount.value,"120000");
  assert.equal(prices.onRoadPrice.value,"135000");
  const address=parseAddress("Address:\nDoor No: 3-10-449\nVillage: Nizamabad\nMandal: Nizamabad\nDistrict: Nizamabad\nTelangana 503001");
  assert.equal(address.houseNumber.value,"3-10-449");
  assert.equal(address.talukaName.value,"Nizamabad");
  assert.equal(address.pincode.value,"503001");
});

test("Aadhaar name selection compares recipient and detachable-card English names and rejects OCR noise",()=>{
  const text=["Government of India","To","అదేపు నందు కుమార్","R@nd0m Ch@racters","Adepu Nandu Kumar","S/O Adepu Srinivas","Government of India","Adepu Nandu Kumar","పుట్టిన తేదీ/DOB: 08/06/2006","MALE"].join("\n");
  const parsed=parseAadhaar(text);
  assert.equal(parsed.customerName.value,"Adepu Nandu Kumar");
  assert.equal(parsed.fatherName.value,"Adepu Srinivas");
  const uncertain=parseAadhaar("To\n@@@ ###\nS/O Adepu Srinivas\nGovernment of India\nDOB: 01/01/1990");
  assert.equal(uncertain.customerName,undefined);
});

test("VTC and post office are not inferred as Mandal",()=>{
  const parsed=parseAddress("Address:\nH No: 12-34\nVTC: Example Town\nPO: Example Post Office\nDistrict: Example District\nState: Telangana\nPIN Code: 500001");
  assert.equal(parsed.villageTown.value,"Example Town");
  assert.equal(parsed.postOffice.value,"Example Post Office");
  assert.equal(parsed.talukaName,undefined);
});

test("Aadhaar address cleanup removes duplicate/noise lines and extracts relationship names",()=>{
  const text="UIDAI Aadhaar\nC/O: SAMPLE RELATIVE\nAddress:\nDoor No: 1-2-3\nMain Road\nMain Road\nDownload the Aadhaar app\n@@@ ###\nNizamabad 503001\nGovernment of India";
  const parsed=parseAadhaar(text),addressDetails=parseAddress(text);
  assert.equal(parsed.careOfName.value,"SAMPLE RELATIVE");
  assert.match(addressDetails.completeAddress.value,/Door No: 1-2-3/);
  assert.match(addressDetails.completeAddress.value,/Main Road/);
  assert.equal((addressDetails.completeAddress.value.match(/Main Road/g)||[]).length,1);
  assert.doesNotMatch(addressDetails.completeAddress.value,/UIDAI|Government of India|Download|@@@/i);
  const inlineText="Name: SAMPLE PERSON Address: Door No: 12-34\nVillage: DEMO TOWN";
  const inline=parseAadhaar(inlineText);
  assert.equal(inline.customerName.value,"SAMPLE PERSON");
  assert.match(parseAddress(inlineText).completeAddress.value,/Door No: 12-34/);
  const address=parseAddress("Address:\nDoor No: 3-10-449\nNizamabad\nNizamabad\nwww.uidai.gov.in\n###\nTelangana 503001");
  const inlineAddress=parseAddress("Name: SAMPLE PERSON Address: Door No: 12-34\nVillage: DEMO TOWN\nDistrict: DEMO DISTRICT\nTelangana 503001");
  assert.equal(inlineAddress.houseNumber.value,"12-34");
  assert.equal((address.completeAddress.value.match(/Nizamabad/g)||[]).length,1);
  assert.doesNotMatch(address.completeAddress.value,/uidai|###/i);
});

test("Aadhaar number requires Aadhaar context and never uses mobile, VID or PIN digits",()=>{
  let valid="";
  for(let digit=0;digit<10;digit++){const candidate="12345678901"+digit;if(validAadhaar(candidate)){valid=candidate;break;}}
  assert.ok(valid,"synthetic checksum-valid Aadhaar fixture");
  const parsed=parseAadhaar("UIDAI Aadhaar\nAadhaar Number: "+valid+"\nMobile: 9876543210\nVID: 1234567890123456\nAddress:\nDoor No: 3-10-449\nVillage: Nizamabad\nMandal: Nizamabad\nDistrict: Nizamabad\nTelangana 503001");
  assert.equal(parsed.aadhaarNumber.value,valid);
  assert.equal(parsed.pincode.value,"503001");
  assert.equal(parseAadhaar("Mobile: 9876543210\nVID: 1234567890123456\nPIN: 503001").aadhaarNumber,undefined);
  assert.equal(parseAadhaar("Aadhaar No: XXXX XXXX 1234").aadhaarNumber,undefined);
  assert.equal(parseAadhaar("Aadhaar No: XXXX XXXX 1234").aadhaarLast4.value,"1234");
  assert.equal(parseAadhaar("UIDAI Aadhaar\nXXXX XXXX 9012").aadhaarLast4.value,"9012");
});

test("PAN parser keeps customer and father's names distinct when father label comes first",()=>{
  const pan=parsePan("Father's Name\nGUARDIAN SAMPLE\nName\nCUSTOMER SAMPLE\nPAN: ABCDE1234F\nDate of Birth: 01/02/1990");
  assert.equal(pan.customerName.value,"CUSTOMER SAMPLE");
  assert.equal(pan.careOfName.value,"GUARDIAN SAMPLE");
  assert.equal(pan.dateOfBirth.value,"1990-02-01");
});

test("full-page bilingual Aadhaar fixture extracts identity, relationship, mobile and clean address independently",()=>{
  const fixture=fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),"fixtures/aadhaar-full-page-bilingual.txt"),"utf8");
  const identity=parseAadhaar(fixture),address=parseAddress(fixture);
  assert.equal(identity.customerName.value,"Sample Customer");
  assert.equal(identity.fatherName.value,"Sample Father");
  assert.equal(identity.relationshipType.value,"S/O");
  assert.equal(identity.gender.value,"Male");
  assert.equal(parseAadhaar("DOB: 08/06/2006\nపురుషుడు MALE").gender.value,"Male");
  assert.equal(identity.dateOfBirth.value,"2006-06-08");
  assert.equal(identity.aadhaarNumber.value,"123456789010");
  assert.equal(identity.mobileNumber.value,"9876543210");
  assert.equal(address.houseNumber.value,"12-34-567");
  assert.equal(address.landmark.value,"Example School");
  assert.equal(address.colony.value,"Example Colony");
  assert.equal(address.locality.value,"Example Nagar");
  assert.equal(address.villageTown.value,"Example Town");
  assert.equal(address.postOffice.value,"Example Post Office");
  assert.equal(address.districtCode.value,"Example District");
  assert.equal(address.stateName.value,"Telangana");
  assert.equal(address.pincode.value,"500001");
  assert.match(address.completeAddress.value,/Near Example School/);
  assert.doesNotMatch(address.completeAddress.value,/Government|UIDAI|Enrolment|Aadhaar|Signature|VID|Mobile|Sample Customer|proof of identity/i);
});

import {parseSecondary} from "../parsers/secondary-parser.js";
test("secondary OCR reads labeled identity fields without collecting unrelated ID numbers",()=>{
  const result=parseSecondary("Voter ID: ABCDE1234F\nName: SAMPLE BUYER\nDate of Birth: 12/01/1990\nAddress: House No: 12-3\nVillage: Nizamabad\nPIN: 503001");
  assert.equal(result.customerName.value,"SAMPLE BUYER");
  assert.equal(result.dateOfBirth.value,"1990-01-12");
  assert.equal(result.pincode.value,"503001");
  assert.equal(result.panNumber,undefined);
  assert.equal(result.aadhaarNumber,undefined);
});

test("combined Aadhaar and PAN results preserve nonempty values",()=>{
 const customerName={value:"SAMPLE PERSON",confidence:.9};
 const panNumber={value:"ABCDE1234F",confidence:.9};
 const districtCode={value:"Nizamabad",confidence:.9};
 const merged=mergeDocuments([
  {fields:{customerName,districtCode}},
  {fields:{customerName:{value:"  ",confidence:1},districtCode:{value:""},panNumber}}
 ]);
 assert.deepEqual(merged,{fields:{customerName,districtCode,panNumber},conflicts:{}});
});
