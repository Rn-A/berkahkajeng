import { toCanvas } from "html-to-image";

export interface AndroidNativeBridgeType {
  isAvailable?: () => boolean;
  printHtml: (htmlContent: string, jobName: string) => void;
  saveBase64File: (base64Data: string, fileName: string, mimeType: string) => boolean;
  getNotificationPermission: () => string;
  requestNotificationPermission: () => void;
  showNotification: (title: string, body: string, tag: string) => boolean;
}

declare global {
  interface Window {
    AndroidNativeBridge?: AndroidNativeBridgeType;
  }
}

export function hasAndroidNativeBridge(): boolean {
  return typeof window !== "undefined" && !!window.AndroidNativeBridge;
}

function collectAllCssText(): string {
  const chunks: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (rules) {
        for (const r of Array.from(rules)) {
          chunks.push(r.cssText);
        }
      }
    } catch {
      // Cross-origin font stylesheet (e.g. Google Fonts) — safe to skip for offline print
    }
  }
  return chunks.join("\n");
}

async function inlineImagesInClone(origRoot: HTMLElement, cloneRoot: HTMLElement): Promise<void> {
  const origImgs = Array.from(origRoot.querySelectorAll("img"));
  const cloneImgs = Array.from(cloneRoot.querySelectorAll("img"));

  await Promise.all(
    origImgs.map(async (img, idx) => {
      const target = cloneImgs[idx];
      if (!target) return;
      try {
        if (img.src.startsWith("data:")) return;
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
            setTimeout(resolve, 800);
          });
        }
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          const c = document.createElement("canvas");
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const ctx = c.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            target.src = c.toDataURL("image/png");
          }
        }
      } catch {
        // Keep original src if tainted
      }
    })
  );
}

function buildStandalonePrintHtml(cloneHtml: string, title: string): string {
  const allCss = collectAllCssText();
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=840, initial-scale=1.0" />
  <title>${title}</title>
  <style>${allCss}</style>
  <style>
    @page {
      size: 210mm 330mm;
      margin: 8mm;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #18181b !important;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .print\\:hidden, [data-no-print="true"] {
      display: none !important;
    }
    #print-wrapper {
      width: 100% !important;
      max-width: 194mm !important;
      margin: 0 auto !important;
      background: #ffffff !important;
    }
    #printable-nota, #printable-slip, #printable-report {
      min-width: 0 !important;
      width: 100% !important;
      box-shadow: none !important;
      border: none !important;
      background: #ffffff !important;
      color: #18181b !important;
    }
  </style>
</head>
<body>
  <div id="print-wrapper">${cloneHtml}</div>
</body>
</html>`;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] || "";
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Packs a high-DPI HTMLCanvasElement into a multi-page F4 (210 x 330 mm) PDF 1.4 Blob
 * with zero external dependencies and 100% offline support.
 */
function canvasToMultiPageF4PdfBlob(fullCanvas: HTMLCanvasElement): Blob {
  // F4 size in PDF points (1 pt = 1/72 inch): 210mm = 595.28pt, 330mm = 935.43pt
  const PAGE_W = 595.28;
  const PAGE_H = 935.43;
  const MARGIN = 24;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const CONTENT_H = PAGE_H - MARGIN * 2;

  const pxPerPt = fullCanvas.width / CONTENT_W;
  const sliceHeightPx = Math.max(1, Math.floor(CONTENT_H * pxPerPt));
  const totalPages = Math.max(1, Math.ceil(fullCanvas.height / sliceHeightPx));

  interface PageSlice {
    jpegBytes: Uint8Array;
    pxW: number;
    pxH: number;
    drawW: number;
    drawH: number;
  }

  const slices: PageSlice[] = [];
  for (let p = 0; p < totalPages; p++) {
    const sy = p * sliceHeightPx;
    const sh = Math.min(sliceHeightPx, fullCanvas.height - sy);
    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = fullCanvas.width;
    sliceCanvas.height = sh;
    const sctx = sliceCanvas.getContext("2d")!;
    sctx.fillStyle = "#ffffff";
    sctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    sctx.drawImage(fullCanvas, 0, sy, fullCanvas.width, sh, 0, 0, fullCanvas.width, sh);

    const jpegDataUrl = sliceCanvas.toDataURL("image/jpeg", 0.92);
    const jpegBytes = dataUrlToBytes(jpegDataUrl);
    slices.push({
      jpegBytes,
      pxW: sliceCanvas.width,
      pxH: sh,
      drawW: CONTENT_W,
      drawH: sh / pxPerPt,
    });
  }

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const offsets: number[] = [0]; // 1-based PDF object offsets

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    byteLength += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLength += b.length;
  };

  pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  // Obj 1: Catalog, Obj 2: Pages
  // For each page i (0..totalPages-1):
  //   pageObj = 3 + i * 3
  //   imgObj  = 4 + i * 3
  //   cntObj  = 5 + i * 3
  const kidsRefs = slices.map((_, i) => `${3 + i * 3} 0 R`).join(" ");

  offsets[1] = byteLength;
  pushStr(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

  offsets[2] = byteLength;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${slices.length} >>\nendobj\n`);

  slices.forEach((sl, i) => {
    const pageObj = 3 + i * 3;
    const imgObj = 4 + i * 3;
    const cntObj = 5 + i * 3;
    const yPos = PAGE_H - MARGIN - sl.drawH;

    offsets[pageObj] = byteLength;
    pushStr(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources << /XObject << /Im${i} ${imgObj} 0 R >> >> /Contents ${cntObj} 0 R >>\nendobj\n`
    );

    offsets[imgObj] = byteLength;
    pushStr(
      `${imgObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${sl.pxW} /Height ${sl.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${sl.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(sl.jpegBytes);
    pushStr(`\nendstream\nendobj\n`);

    const contentStream = `q\n${sl.drawW.toFixed(2)} 0 0 ${sl.drawH.toFixed(2)} ${MARGIN.toFixed(2)} ${yPos.toFixed(2)} cm\n/Im${i} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    offsets[cntObj] = byteLength;
    pushStr(`${cntObj} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr(`endstream\nendobj\n`);
  });

  const totalObjs = 2 + slices.length * 3;
  const xrefPos = byteLength;
  pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

  return new Blob(chunks, { type: "application/pdf" });
}

async function generatePdfFromElement(origEl: HTMLElement): Promise<Blob> {
  // Mount an offscreen fixed-width light-mode clone so mobile screens never clip horizontal tables
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-10000px";
  host.style.top = "0";
  host.style.width = "820px";
  host.style.background = "#ffffff";
  host.style.color = "#18181b";
  host.style.zIndex = "-1";

  const clone = origEl.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".print\\:hidden, [data-no-print='true']").forEach((n) => n.remove());
  await inlineImagesInClone(origEl, clone);
  clone.style.width = "820px";
  clone.style.minWidth = "820px";
  clone.style.background = "#ffffff";
  clone.style.color = "#18181b";

  host.appendChild(clone);
  document.body.appendChild(host);

  try {
    const canvas = await toCanvas(clone, {
      skipFonts: true,
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      width: 820,
    });
    return canvasToMultiPageF4PdfBlob(canvas);
  } finally {
    document.body.removeChild(host);
  }
}

export async function printElementCrossPlatform(
  elementOrSelector: HTMLElement | string,
  options: { title: string; fileName?: string }
): Promise<void> {
  const el =
    typeof elementOrSelector === "string"
      ? (document.querySelector(elementOrSelector) as HTMLElement | null)
      : elementOrSelector;

  if (!el) {
    window.print();
    return;
  }

  const safeBaseName = (options.fileName || options.title || "Dokumen_Berkah_Kajeng")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");

  // 1. Native Android APK (Capacitor WebView -> Android PrintManager F4)
  if (hasAndroidNativeBridge()) {
    const clone = el.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".print\\:hidden, [data-no-print='true']").forEach((n) => n.remove());
    await inlineImagesInClone(el, clone);
    const html = buildStandalonePrintHtml(clone.outerHTML, options.title);
    window.AndroidNativeBridge!.printHtml(html, safeBaseName);
    return;
  }

  // 2. Android Chrome / Mobile Standalone PWA (where WebAPK ignores window.print())
  const isAndroidBrowser = /Android/i.test(navigator.userAgent);
  if (isAndroidBrowser) {
    const pdfBlob = await generatePdfFromElement(el);
    const pdfFileName = `${safeBaseName}.pdf`;
    const pdfFile = new File([pdfBlob], pdfFileName, { type: "application/pdf" });

    // Trigger direct F4 PDF download so the user always gets the file immediately
    await downloadBlobCrossPlatform(pdfBlob, pdfFileName);

    // Also invoke native Android Share / Print sheet if supported
    if (typeof navigator.canShare === "function" && navigator.canShare({ files: [pdfFile] })) {
      try {
        await navigator.share({
          title: options.title,
          files: [pdfFile],
        });
      } catch {
        // User dismissed share sheet; PDF is already downloaded
      }
    }
    return;
  }

  // 3. Desktop & iOS Safari (tab or Add-to-Home-Screen PWA): isolated clean F4 iframe print
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".print\\:hidden, [data-no-print='true']").forEach((n) => n.remove());
  await inlineImagesInClone(el, clone);
  const html = buildStandalonePrintHtml(clone.outerHTML, options.title);

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  await new Promise((r) => setTimeout(r, 350));
  try {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  } catch {
    const pdfBlob = await generatePdfFromElement(el);
    await downloadBlobCrossPlatform(pdfBlob, `${safeBaseName}.pdf`);
  } finally {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 3000);
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function downloadBlobCrossPlatform(blob: Blob, fileName: string): Promise<void> {
  if (hasAndroidNativeBridge()) {
    const b64 = await blobToBase64(blob);
    window.AndroidNativeBridge!.saveBase64File(
      b64,
      fileName,
      blob.type || "application/octet-stream"
    );
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function exportWorkbookCrossPlatform(XLSX: any, wb: any, fileName: string): void {
  if (hasAndroidNativeBridge()) {
    const b64 = XLSX.write(wb, { bookType: "xlsx", type: "base64" });
    window.AndroidNativeBridge!.saveBase64File(
      b64,
      fileName,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    return;
  }
  XLSX.writeFile(wb, fileName);
}
