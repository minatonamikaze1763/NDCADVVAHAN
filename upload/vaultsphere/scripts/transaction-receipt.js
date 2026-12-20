/* Client-side A4 transaction receipt. Uses the locally bundled NDC PDF engine. */
(function () {
  "use strict";
  const vendorUrl = new URL("../vendor/jspdf.umd.min.js?v=4c2d0de3bbf6", document.currentScript.src).href;
  const receiptTimeZone = "Asia/Kolkata";
  const missing = "Not recorded";
  const value = input => typeof input === "string" && input.trim() ? input.trim() : "";
  let enginePromise, opening = false, active = null;

  function formatTimestamp(input) {
    const text = value(input);
    // A date without a time cannot establish an actual historical timestamp.
    if (!text || !/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) return missing;
    const date = new Date(text);
    if (Number.isNaN(date.getTime())) return missing;
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: receiptTimeZone, day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
    }).format(date) + " IST (UTC+05:30)";
  }
  function formatDate(input) {
    const text = value(input);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return text || missing;
    const date = new Date(text + "T00:00:00Z");
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== text) return text;
    return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }).format(date);
  }
  function amountInWords(amount, currency) {
    if (!Number.isFinite(amount)) return missing;
    const parts = new Intl.NumberFormat("en-US", {useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.abs(amount)).split(".");
    const small = ["Zero","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
    const tens = ["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
    function words(n) {
      if (n < 20n) return small[Number(n)];
      if (n < 100n) return tens[Number(n/10n)] + (n%10n ? "-" + words(n%10n) : "");
      const scales = currency === "INR" ? [[10000000n,"Crore"],[100000n,"Lakh"],[1000n,"Thousand"],[100n,"Hundred"]] : [[1000000000000n,"Trillion"],[1000000000n,"Billion"],[1000000n,"Million"],[1000n,"Thousand"],[100n,"Hundred"]];
      for (const [size,label] of scales) if (n >= size) return words(n/size)+" "+label+(n%size?" "+words(n%size):"");
    }
    const whole = BigInt(parts[0]), fraction = BigInt(parts[1]);
    const units = ({INR:["Rupee","Rupees","Paisa","Paise"],USD:["Dollar","Dollars","Cent","Cents"],"$":["Dollar","Dollars","Cent","Cents"],EUR:["Euro","Euros","Cent","Cents"],GBP:["Pound","Pounds","Penny","Pence"]})[currency] || [currency,currency,"Hundredth","Hundredths"];
    return (amount < 0 && (whole || fraction) ? "Minus " : "") + words(whole)+" "+units[whole===1n?0:1]+(fraction?" and "+words(fraction)+" "+units[fraction===1n?2:3]:"")+" Only";
  }
  function buildReceipt({ ledger, transaction, settings = {}, transactionId, linkedId = "", printedAt }) {
    const profile = settings.profile?.value || {};
    const organization = profile.type === "organization";
    const business = organization ? (profile.organization || {}) : {};
    const issuer = organization ? value(business.tradeName) || value(business.legalName) || value(profile.name) : value(profile.name);
    const identity = [];
    const add = (label, raw) => { if (value(raw)) identity.push([label, value(raw)]); };
    if (organization) {
      add("Legal business name", business.legalName);
      add("Trade / brand name", business.tradeName);
      add("Business constitution", business.entityType);
      add("GSTIN / tax registration", business.gstin);
      add("Business registration no.", business.registrationNumber);
      add("Business phone", business.businessPhone);
      add("Business email", business.businessEmail);
      add("Registered address", business.registeredAddress);
      add("Authorized contact", profile.name);
      add("Designation", profile.designation);
      add("Contact phone", profile.phone);
      add("Contact email", profile.email);
      if (!value(business.registeredAddress)) add("Contact address", profile.address);
    } else {
      add("Full name", profile.name);
      add("Designation", profile.designation);
      add("Phone", profile.phone);
      add("Email", profile.email);
      add("Address", profile.address);
    }
    if (!identity.length) identity.push(["Profile", "No profile details configured"]);
    const linked = transaction.transactionType === "linked-transaction";
    const type = String(transaction.type || "").toLowerCase();
    const direction = type === "income" ? "Credit" : type === "expense" ? "Debit" : value(transaction.type) || missing;
    const symbol = value(settings.currencySymbol?.value) || "₹";
    // Prefer unambiguous ISO currency labels in printable amounts (especially INR).
    const currency = ({ "₹":"INR", "€":"EUR", "£":"GBP", "₩":"KRW", "₽":"RUB", "₺":"TRY", "₱":"PHP", "฿":"THB", "₦":"NGN", "₫":"VND", "₴":"UAH", "₡":"CRC", "₲":"PYG", "₵":"GHS", "₸":"KZT", "₪":"ILS" })[symbol] || symbol;
    const numericAmount = Number(transaction.amount);
    const amount = Number.isFinite(numericAmount) ? currency + " " + new Intl.NumberFormat("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(numericAmount) : missing;
    const entries = [
      ["Transaction ID", transactionId],
      ["Internal record reference", value(transaction.id) || missing],
      ["Transaction date", formatDate(transaction.date)],
      ["Ledger", ledger],
      ["Account", value(transaction.account) || missing],
      ["Entry by user", value(transaction.entryByUser) || missing],
      ["UPI transaction ID", value(String(transaction.upiId ?? "")) || missing],
      ["Bank UTR", value(String(transaction.utr ?? "")) || missing],
      ["Custom reference", value(String(transaction.customReference ?? "")) || missing],
      ["Type", direction],
      ["Amount", amount],
      ["Description", value(transaction.desc) || "No description"]
    ];
    if (linked) entries.push(
      ["Transfer from", value(transaction.transferredFrom) || missing],
      ["Transfer to", value(transaction.transferredTo) || missing],
      ["Linked transaction ID", linkedId || missing]
    );
    const times = [
      ["Created at (device-recorded)", formatTimestamp(transaction.createdAt)],
      ["Last edited (device-recorded)", formatTimestamp(transaction.updatedAt)],
      ["Print / PDF generated at", formatTimestamp(printedAt)]
    ];
    return {
      issuer: issuer || "Profile not configured",
      profileType: organization ? "Organization" : value(profile.name) ? "Individual" : "Not configured",
      identity, entries, times, transactionId, direction, amount, amountWords: amountInWords(numericAmount, currency),
      qr: { version: 1, receipt: "VaultSphere", id: transactionId, ref: value(transaction.id),
        date: value(transaction.date), ledger, account: value(transaction.account), type: direction,
        amount, description: value(transaction.desc), issuer: issuer || "", entryByUser: value(transaction.entryByUser),
        ...(linked ? { linkedId, from: value(transaction.transferredFrom), to: value(transaction.transferredTo) } : {}),
        createdAt: value(transaction.createdAt), updatedAt: value(transaction.updatedAt), printedAt: value(printedAt) }
    };
  }

  // The QR is generated locally; scanning reveals receipt data, not a tracking URL.
  // Keep long descriptions printable in full while limiting QR density for reliable scanning.
  function qrPayload(model) {
    const payload = { ...model.qr };
    const byteSize = text => encodeURIComponent(text).replace(/%[0-9A-F]{2}/gi, "x").length;
    const original = payload.description;
    if (byteSize(JSON.stringify(payload)) > 1000) {
      payload.description = "";
      payload.descriptionTruncated = true;
      for (const ch of Array.from(original || "")) {
        payload.description += ch;
        if (byteSize(JSON.stringify(payload)) > 985) {
          payload.description = Array.from(payload.description).slice(0,-1).join("") + "…";
          break;
        }
      }
    }
    return JSON.stringify(payload);
  }
  function makeQr(model) {
    if (typeof window.qrcode !== "function") throw new Error("Receipt QR engine unavailable. Reload VaultSphere and try again.");
    const factory = window.qrcode;
    factory.stringToBytes = factory.stringToBytesFuncs["UTF-8"];
    const qr = factory(0, "M");
    qr.addData(qrPayload(model), "Byte");
    qr.make();
    return qr;
  }

  function loadEngine() {
    if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (enginePromise) return enginePromise;
    enginePromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = vendorUrl;
      script.onload = () => window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error("PDF engine unavailable."));
      script.onerror = () => reject(new Error("The PDF engine could not be loaded."));
      document.head.append(script);
    }).catch(error => { enginePromise = null; throw error; });
    return enginePromise;
  }

  function createPdf(Pdf, model) {
    const pdf = new Pdf({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    const fonts = window.VaultReceiptFonts;
    if (!fonts) throw new Error("Receipt fonts unavailable. Reload VaultSphere and try again.");
    pdf.addFileToVFS("VaultSans-Regular.ttf", fonts.regular);
    pdf.addFont("VaultSans-Regular.ttf", "VaultSans", "normal");
    pdf.addFileToVFS("VaultSans-Bold.ttf", fonts.bold);
    pdf.addFont("VaultSans-Bold.ttf", "VaultSans", "bold");
    pdf.setProperties({ title: "Transaction receipt " + model.transactionId, author: "VaultSphere", subject: "Ledger transaction receipt" });
    const left = 15, right = 195, bottom = 272, contentWidth = right - left;
    let y = 0;
    const ink = "#171714", muted = "#595750", line = "#d9d6cc", gold = "#b58a16";
    const mmPerPt = 25.4 / 72;
    // Standard PDF fonts preserve searchable Latin text; rasterize only lines containing
    // Unicode characters so native script/currency glyphs render without character loss.
    const isAscii = text => /^[\x20-\x7e]*$/.test(text);
    let measureCanvas;
    function nativeMeasure(text, size, bold) {
      measureCanvas ||= document.createElement("canvas");
      const ctx = measureCanvas.getContext("2d");
      if (!ctx) throw new Error("Text rendering unavailable.");
      const px = size * 96 / 72 * 3;
      ctx.font = (bold ? "600 " : "400 ") + px + "px Arial, sans-serif";
      return { ctx, px, width: ctx.measureText(text).width, font: ctx.font };
    }
    function measure(text, size, bold) {
      if (isAscii(text)) {
        pdf.setFont("VaultSans", bold ? "bold" : "normal");
        pdf.setFontSize(size);
        return pdf.getTextWidth(text);
      }
      return nativeMeasure(text, size, bold).width / 3 * 25.4 / 96;
    }
    function textAt(text, x, top, size = 10, bold = false, color = ink) {
      text = String(text);
      if (!text) return;
      if (isAscii(text)) {
        pdf.setFont("VaultSans", bold ? "bold" : "normal");
        pdf.setFontSize(size);
        pdf.setTextColor(color);
        pdf.text(text, x, top + size * mmPerPt * .83);
        return;
      }
      const { ctx, px, width, font } = nativeMeasure(text, size, bold);
      const canvas = measureCanvas;
      canvas.width = Math.ceil(width + 8);
      canvas.height = Math.ceil(px * 1.6 + 6);
      ctx.font = font; ctx.fillStyle = color; ctx.textBaseline = "top";
      ctx.fillText(text, 2, 1);
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", x, top - .2, canvas.width / 3 * 25.4 / 96, canvas.height / 3 * 25.4 / 96);
    }
    function wrap(raw, width, size, bold = false) {
      if (String(raw || "").length > 40000) throw new Error("The transaction text is too long for a printable receipt.");
      const output = [];
      for (const paragraph of String(raw || "").split(/\r?\n/)) {
        const words = paragraph.split(/\s+/).filter(Boolean);
        let current = "";
        for (let word of words) {
          const candidate = current ? current + " " + word : word;
          if (measure(candidate, size, bold) <= width) { current = candidate; continue; }
          if (current) { output.push(current); current = ""; }
          if (measure(word, size, bold) <= width) { current = word; continue; }
          // Safely break very long identifiers, retaining all characters.
          const segments = typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter(undefined, {granularity:"grapheme"}).segment(word), part => part.segment) : Array.from(word);
          for (const segment of segments) {
            if (current && measure(current + segment, size, bold) > width) { output.push(current); current = ""; }
            current += segment;
          }
        }
        output.push(current);
      }
      return output.length ? output : [""];
    }
    function pageHeader(continuation = false) {
      pdf.setFillColor("#11110f");
      pdf.rect(0, 0, 210, 24, "F");
      pdf.setFillColor("#d9a91d"); pdf.rect(left, 6, 2, 12, "F");
      textAt("VaultSphere", left + 6, 5, 15, true, "#ffffff");
      textAt("NEXT DIMENSION CUSTOMS", left + 6, 14.5, 8, false, "#e0dcd0");
      textAt(continuation ? "RECEIPT - CONTINUED" : "TRANSACTION RECEIPT", 130, 6, 10, true, "#f0cb55");
      textAt(model.transactionId, 130, 13.5, 10, false, "#ffffff");
      y = 30;
    }
    function ensure(height) {
      if (y + height > bottom) {
        if (pdf.getNumberOfPages() >= 50) throw new Error("The receipt is too long to generate safely.");
        pdf.addPage(); pageHeader(true);
      }
    }
    function section(title) {
      ensure(14);
      pdf.setFillColor("#f4f3ef");
      pdf.roundedRect(left, y, contentWidth, 7.5, 1.5, 1.5, "F");
      pdf.setFillColor(gold); pdf.rect(left, y + 1.5, 1, 4.5, "F");
      textAt(title, left + 4, y + 1.8, 9, true);
      y += 9.5;
    }
    function field(label, raw) {
      const labelWidth = 58, textX = left + labelWidth, max = right - textX - 2;
      const emphasis = label === "Transaction ID" || label === "Linked transaction ID";
      const lines = wrap(raw, max, 9.6, emphasis);
      const labels = wrap(label, labelWidth - 4, 8.5);
      const count = Math.max(lines.length, labels.length);
      for (let i = 0; i < count; i++) {
        ensure(5.5);
        if (labels[i]) textAt(labels[i], left + 2, y + .5, 8.5, true, muted);
        if (lines[i]) textAt(lines[i], textX, y + .4, 9.6, emphasis);
        y += 4.8;
      }
      ensure(1);
      pdf.setDrawColor(line); pdf.setLineWidth(.17); pdf.line(left, y, right, y); y += 1;
    }
    function description(raw) {
      const lines = wrap(raw, contentWidth - 10, 10.5);
      ensure(14);
      textAt("TRANSACTION DESCRIPTION", left + 4, y + 1, 8.5, true, muted);
      y += 6;
      for (const text of lines) {
        ensure(6);
        pdf.setFillColor("#f7f6f2"); pdf.rect(left, y, contentWidth, 5.5, "F");
        pdf.setFillColor(gold); pdf.rect(left, y, .8, 5.5, "F");
        textAt(text, left + 4, y + .7, 10.5);
        y += 5.5;
      }
      y += 3;
    }
    function summary() {
      const start = y, qSize = 45, qX = right - qSize - 4, qY = start + 2;
      const wordsLines = wrap(model.amountWords, contentWidth - 10, 9);
      const height = 60 + wordsLines.length * 4;
      pdf.setFillColor("#f6f5f1"); pdf.setDrawColor("#dedbd2");
      pdf.roundedRect(left, start, contentWidth, height, 2.5, 2.5, "FD");
      const debit = model.direction === "Debit";
      const tone = debit ? "#a13332" : model.direction === "Credit" ? "#20764a" : "#595750";
      pdf.setFillColor(debit ? "#f9e5e2" : model.direction === "Credit" ? "#e3f1e7" : "#e9e7e0");
      pdf.roundedRect(left + 5, start + 5, 29, 7, 1.5, 1.5, "F");
      textAt(model.direction.toUpperCase(), left + 8, start + 6.4, 9, true, tone);
      textAt("TRANSACTION AMOUNT", left + 5, start + 16, 8.2, true, muted);
      const amountWidth = qX - left - 9;
      let amountSize = 23;
      while (measure(model.amount, amountSize, true) > amountWidth && amountSize > 11) amountSize--;
      let amountY = start + 21;
      for (const part of wrap(model.amount, amountWidth, amountSize, true).slice(0,2)) { textAt(part, left + 5, amountY, amountSize, true); amountY += amountSize * mmPerPt + 1; }
      textAt("TRANSACTION REFERENCE", left + 5, start + 37, 8.2, true, muted);
      textAt(model.transactionId, left + 5, start + 42, 14, true);
      const qr = makeQr(model), count = qr.getModuleCount(), unit = qSize / (count + 8);
      pdf.setFillColor("#ffffff"); pdf.rect(qX, qY, qSize, qSize, "F");
      pdf.setFillColor("#111111");
      // Coalesce contiguous dark modules; preserve the 4-module white quiet zone.
      for (let row = 0; row < count; row++) {
        for (let col = 0; col < count;) {
          if (!qr.isDark(row, col)) { col++; continue; }
          const first = col;
          while (col < count && qr.isDark(row, col)) col++;
          pdf.rect(qX + (first + 4) * unit, qY + (row + 4) * unit, (col - first) * unit, unit, "F");
        }
      }
      textAt("SCAN RECEIPT DETAILS", qX + 1, start + 48, 7.5, true, muted);
      textAt("AMOUNT IN WORDS", left + 5, start + 53, 8.2, true, muted);
      wordsLines.forEach((part, i) => textAt(part, left + 5, start + 58 + i * 4, 9, true));
      y += height + 5;
    }
    const transactionFields = model.entries.filter(([label]) => !["Amount","Type","Description","Transaction ID"].includes(label));
    const descriptionText = model.entries.find(([label]) => label === "Description")?.[1] || "No description";
    const profileFields = model.identity.filter(([label]) => !/address/i.test(label));
    const addresses = model.identity.filter(([label]) => /address/i.test(label));
    const footnote = "Computer-generated ledger record; not a tax invoice or independent proof of payment. Profile details reflect the saved profile at print time. QR data is not an authenticity check; long descriptions may be shortened in the QR only.";
    // Each row is measured before drawing. A long field expands the row rather than clipping.
    function grid(fields, columns, density) {
      const gap = 3, padding = 3, width = (contentWidth - gap * (columns - 1)) / columns;
      const labelSize = 8.2 * density, valueSize = 10 * density;
      const labelStep = 3.1 * density, valueStep = 4.45 * density, labelGap = 1.5 * density;
      const rows = [];
      for (let i = 0; i < fields.length; i += columns) {
        const cells = fields.slice(i,i+columns).map(([label, raw]) => ({
          label:wrap(label,width-padding*2,labelSize,true),
          value:wrap(raw,width-padding*2-1,valueSize),
          emphasis:label === "Linked transaction ID"
        }));
        const height = Math.max(...cells.map(cell => cell.label.length*labelStep + cell.value.length*valueStep + labelGap + 3.8*density));
        rows.push({cells,height});
      }
      const height = rows.reduce((n,row)=>n+row.height+1.25*density,0);
      return {rows,columns,gap,padding,width,labelSize,valueSize,labelStep,valueStep,labelGap,height,density};
    }
    function drawGrid(block) {
      for (const row of block.rows) {
        row.cells.forEach((cell,index) => {
          const x = left + index * (block.width+block.gap);
          pdf.setFillColor("#f7f6f3"); pdf.setDrawColor("#e8e5de"); pdf.setLineWidth(.15);
          pdf.roundedRect(x,y,block.width,row.height,1.1,1.1,"FD");
          let ty = y + 1.8*block.density;
          for (const label of cell.label) { textAt(label,x+block.padding,ty,block.labelSize,true,muted); ty += block.labelStep; }
          ty += block.labelGap;
          for (const text of cell.value) { textAt(text,x+block.padding,ty,block.valueSize,cell.emphasis); ty += block.valueStep; }
        });
        y += row.height + 1.25*block.density;
      }
    }
    function heading(title,density) {
      pdf.setFillColor(gold); pdf.rect(left,y+.5,1.1,4*density,"F");
      textAt(title,left+3,y+.5,9*density,true);
      pdf.setDrawColor(line); pdf.setLineWidth(.17); pdf.line(left,y+5.2*density,right,y+5.2*density);
      y += 7*density;
    }
    const timestampFields = model.times.map(([label, raw])=>[
      label.startsWith("Created") ? "Created at (device)" : label.startsWith("Last edited") ? "Last edited (device)" : "Print / PDF generated",
      String(raw).replace(" IST (UTC+05:30)"," IST")
    ]);
    function layout(density, maxDescription = Infinity) {
      const tx = grid(transactionFields,3,density), profile = grid(profileFields,3,density), address = grid(addresses,1,density), stamps = grid(timestampFields,3,density);
      const descSize = 9.6*density, descStep=4.45*density;
      const allDesc=wrap(descriptionText,contentWidth-7,descSize);
      const desc = allDesc.slice(0,maxDescription), overflow = allDesc.slice(desc.length);
      const descriptionHeight = 7.5*density + desc.length*descStep + (overflow.length?4*density:0) + 2*density;
      const footSize = 7.4*density, footStep=3.5*density, foot = wrap(footnote,contentWidth,footSize);
      const height = 7*density*3 + tx.height + profile.height + address.height + stamps.height + descriptionHeight + 3*density*3 + foot.length*footStep;
      return {density,tx,profile,address,stamps,desc,overflow,descSize,descStep,descriptionHeight,foot,footSize,footStep,height};
    }
    function drawLayout(plan) {
      const d=plan.density;
      heading("01  TRANSACTION INFORMATION",d); drawGrid(plan.tx);
      pdf.setFillColor("#f8f6ef"); pdf.roundedRect(left,y,contentWidth,plan.descriptionHeight,1.2,1.2,"F");
      pdf.setFillColor(gold); pdf.rect(left,y,1,plan.descriptionHeight,"F");
      textAt("DESCRIPTION",left+3,y+1.4*d,7.5*d,true,muted);
      let descY=y+7.5*d;
      for (const lineText of plan.desc) { textAt(lineText,left+3,descY,plan.descSize); descY+=plan.descStep; }
      if (plan.overflow.length) textAt("Full description continues on the following page(s).",left+3,descY,7.5*d,true,muted);
      y+=plan.descriptionHeight+3*d;
      heading("02  ISSUER / PROFILE DETAILS",d); drawGrid(plan.profile); drawGrid(plan.address); y+=3*d;
      heading("03  RECORD & PRINT TIMESTAMPS  |  IST (UTC+05:30)",d); drawGrid(plan.stamps); y+=3*d;
      for (const lineText of plan.foot) { textAt(lineText,left,y,plan.footSize,false,muted); y+=plan.footStep; }
    }
    pageHeader();
    for (const text of wrap(model.issuer, contentWidth, 15, true)) {
      ensure(7); textAt(text, left, y, 15, true); y += 6.5;
    }
    textAt(model.profileType.toUpperCase() + " PROFILE", left, y, 8, true, gold); y += 5.5;
    ensure(69 + wrap(model.amountWords, contentWidth - 10, 9).length * 4); summary();
    const available = bottom-y;
    let plan;
    for (const density of [1,.94,.88,.82,.76]) {
      const candidate=layout(density);
      if (candidate.height<=available) {plan=candidate;break;}
    }
    if (!plan) {
      // Extremely long descriptions cannot physically fit on A4 at readable sizes.
      // Keep all other details on page one, and continue the full description without truncation.
      const min=layout(.76,0);
      if (min.height<=available) {
        let n=Math.max(0,Math.floor((available-min.height)/min.descStep));
        plan=layout(.76,n);
        while(plan.height>available && n>0) plan=layout(.76,--n);
      }
    }
    if (plan) {
      drawLayout(plan);
      if (plan.overflow.length) {
        pdf.addPage(); pageHeader(true); section("TRANSACTION DESCRIPTION - CONTINUED");
        for (const lineText of plan.overflow) {
          ensure(5.5); textAt(lineText,left+3,y,plan.descSize); y+=5;
        }
      }
    } else {
      // Exceptional legacy data with very large non-description fields: preserve every value.
      section("01  TRANSACTION INFORMATION"); transactionFields.forEach(([label,raw])=>field(label,raw));
      description(descriptionText);
      section("02  ISSUER / PROFILE DETAILS"); model.identity.forEach(([label,raw])=>field(label,raw));
      section("03  RECORD & PRINT TIMESTAMPS"); model.times.forEach(([label,raw])=>field(label,raw));
      for (const lineText of wrap(footnote,contentWidth,8)) {ensure(5);textAt(lineText,left,y,8,false,muted);y+=4.5;}
    }
    const total = pdf.getNumberOfPages();
    for (let page = 1; page <= total; page++) {
      pdf.setPage(page);
      pdf.setDrawColor(line); pdf.line(left, 280, right, 280);
      textAt("VaultSphere | " + model.transactionId, left, 283, 8, false, muted);
      textAt("Page " + page + " of " + total, 170, 283, 8, false, muted);
    }
    return pdf;
  }

  // One preview stylesheet owned by the shared receipt renderer, independent of page styles.
  function ensurePreviewStyles() {
    let style = document.getElementById("vault-shared-receipt-styles");
    if (!style) {
      style = document.createElement("style");
      style.id = "vault-shared-receipt-styles";
      style.textContent = "/* PDF receipt preview — application chrome remains dark; the PDF is white A4. */\n.vault-receipt-dialog { box-sizing:border-box;position:fixed;inset:0;margin:auto;width:min(980px,calc(100% - 28px)); max-height:calc(100% - 28px); background:var(--panel); color:var(--text); border:1px solid var(--line-strong); border-radius:14px; padding:16px; box-shadow:0 24px 80px #0009; overflow:auto;text-align:left; }\n.vault-receipt-dialog::backdrop { background:#000b; }\n.vault-receipt-dialog .receipt-preview-header { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin:0 0 14px;padding:0; }\n.vault-receipt-dialog .receipt-preview-header h2 { font-size:1.1rem; margin:0 0 3px; }\n.vault-receipt-dialog .receipt-preview-header p,.vault-receipt-dialog .receipt-preview-hint { font-size:.8rem; color:var(--muted); margin:0; }\n.vault-receipt-dialog .receipt-preview-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }\n.vault-receipt-dialog .receipt-preview-link { display:inline-flex; gap:7px; align-items:center; justify-content:center; min-height:40px; padding:9px 12px; border:1px solid var(--line-strong); border-radius:8px; background:var(--panel2); color:var(--text); text-decoration:none; font-size:.84rem; font-weight:600; }\n.vault-receipt-dialog .receipt-preview-link:hover { background:var(--panel3); color:var(--text); }\n.vault-receipt-dialog .receipt-preview-link.receipt-download { background:var(--gold2); color:#17140a; border-color:var(--gold2); }\n.vault-receipt-dialog .receipt-preview-link.receipt-download:hover { background:#f6d773; color:#17140a; }\n.vault-receipt-dialog .receipt-preview-frame { display:block; width:100%; height:min(69vh,720px); border:1px solid var(--line-strong); border-radius:8px; background:#fff; }\n.vault-receipt-dialog .receipt-preview-hint { margin-top:10px; }\n@media(max-width:540px) { .vault-receipt-dialog { padding:12px; } .vault-receipt-dialog .receipt-preview-actions { width:100%; } .vault-receipt-dialog .receipt-preview-actions > * { flex:1 1 auto; } .vault-receipt-dialog .receipt-preview-frame { height:55vh; } }\n.vault-receipt-dialog .receipt-preview-actions button{width:auto;min-height:40px;margin:0;padding:9px 12px;border:1px solid var(--line-strong);border-radius:8px;background:var(--panel2);color:var(--text);font-size:.84rem;font-weight:600;cursor:pointer}\n.vault-receipt-dialog .receipt-preview-actions>*{box-sizing:border-box;margin:0}\n.vault-receipt-dialog .receipt-preview-header h2,.vault-receipt-dialog .receipt-preview-header p{text-align:left;padding:0}\n";
    }
    document.head.append(style);
  }

  function showPreview(blob, transactionId) {
    ensurePreviewStyles();
    const url = URL.createObjectURL(blob);
    const dialog = document.createElement("dialog");
    dialog.className = "vault-receipt-dialog";
    dialog.setAttribute("aria-labelledby", "vault-receipt-title");
    const header = document.createElement("div"); header.className = "receipt-preview-header";
    const heading = document.createElement("div");
    const title = document.createElement("h2"); title.id = "vault-receipt-title"; title.textContent = "Transaction receipt";
    const caption = document.createElement("p"); caption.textContent = transactionId + " · PDF print preview";
    heading.append(title, caption);
    const actions = document.createElement("div"); actions.className = "receipt-preview-actions";
    function link(label, icon, download) {
      const anchor = document.createElement("a"); anchor.className = "receipt-preview-link" + (download ? " receipt-download" : "");
      anchor.href = url;
      if (download) anchor.download = "Vault-Ledger-" + transactionId + ".pdf";
      else { anchor.target = "_blank"; anchor.rel = "noopener noreferrer"; }
      const glyph = document.createElement("i"); glyph.className = "fa-solid " + icon; glyph.setAttribute("aria-hidden", "true");
      anchor.append(glyph, document.createTextNode(label));
      return anchor;
    }
    const close = document.createElement("button"); close.type = "button"; close.textContent = "Close";
    close.addEventListener("click", () => dialog.close());
    actions.append(link("Open / print PDF", "fa-print", false), link("Download PDF", "fa-download", true), close);
    header.append(heading, actions);
    const frame = document.createElement("iframe");
    frame.className = "receipt-preview-frame"; frame.title = "Transaction receipt PDF preview";
    frame.src = url + "#toolbar=1&view=FitH";
    const hint = document.createElement("p"); hint.className = "receipt-preview-hint";
    hint.textContent = "Use the PDF viewer’s print button. If the preview is unavailable on your device, open or download the PDF.";
    dialog.append(header, frame, hint);
    dialog.addEventListener("close", () => {
      dialog.remove(); active = null;
      // Allow a just-opened PDF tab or download to finish loading before revocation.
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }, {once:true});
    document.body.append(dialog); active = dialog;
    try { dialog.showModal(); close.focus(); }
    catch (error) { dialog.remove(); active = null; URL.revokeObjectURL(url); throw error; }
  }

  async function open(ledger, original) {
    if (opening || active || !VaultCloud.ready) return;
    opening = true;
    try {
      if (!await VaultCloud.flush()) throw new Error("Save your pending changes before printing.");
      const records = JSON.parse(VaultCloud.storage.getItem(ledger) || "[]");
      const transaction = records.find(row => row.id === original.id && (original.transactionType !== "linked-transaction" || row.type === original.type));
      if (!transaction) throw new Error("This transaction is no longer available.");
      const transactionId = VaultCloud.transactionId(transaction);
      if (!/^TRAN\d{7}$/.test(transactionId)) throw new Error("The transaction ID has not been confirmed. Please sync and try again.");
      let linkedId = "";
      if (transaction.transactionType === "linked-transaction") {
        const other = transaction.type === "expense" ? transaction.transferredTo : transaction.transferredFrom;
        const otherEntries = JSON.parse(VaultCloud.storage.getItem(other) || "[]");
        const opposite = otherEntries.find(row => row.id === transaction.id && row.type !== transaction.type && row.transactionType === "linked-transaction");
        if (opposite) linkedId = VaultCloud.transactionId(opposite);
      }
      const settings = JSON.parse(VaultCloud.storage.getItem("vaultSettings") || "{}");
      const Pdf = await loadEngine();
      const model = buildReceipt({ ledger, transaction, settings, transactionId, linkedId, printedAt: new Date().toISOString() });
      const pdf = createPdf(Pdf, model);
      showPreview(pdf.output("blob"), transactionId);
    } catch (error) {
      await VaultDialog.notice({ title: "Receipt unavailable", message: error.message || "Unable to generate this receipt. Please try again." });
    } finally { opening = false; }
  }

  window.VaultReceipt = { open, buildReceipt, createPdf, qrPayload, makeQr };
})();
