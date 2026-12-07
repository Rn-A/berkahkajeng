import { toCanvas } from "html-to-image";

export interface AndroidNativeBridgeType {
  isAvailable?: () => boolean;
  isDeviceOnline?: () => boolean;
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

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    Boolean((window.navigator as any).standalone) ||
    window.matchMedia?.("(display-mode: standalone)")?.matches === true
  );
}

export function isIosStandalonePwa(): boolean {
  return isIosDevice() && isStandalonePwa();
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
            const dataUrl = c.toDataURL("image/png");
            target.src = dataUrl;
            target.removeAttribute("srcset");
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
 * along with per-page JPEG preview data URLs, with zero external dependencies and 100% offline support.
 */
function canvasToMultiPageF4PdfAndPreviews(fullCanvas: HTMLCanvasElement): {
  pdfBlob: Blob;
  pageDataUrls: string[];
} {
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
  const pageDataUrls: string[] = [];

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
    pageDataUrls.push(jpegDataUrl);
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

  return {
    pdfBlob: new Blob(chunks, { type: "application/pdf" }),
    pageDataUrls,
  };
}

async function generatePdfAndPreviewsFromElement(origEl: HTMLElement): Promise<{
  pdfBlob: Blob;
  pageDataUrls: string[];
}> {
  // Temporarily force light theme during F4 paper capture so reports never render dark backgrounds
  const rootEl = document.documentElement;
  const wasDark = rootEl.classList.contains("dark");
  if (wasDark) {
    rootEl.classList.remove("dark");
  }

  // Mount inside viewport coordinates behind everything (not left:-10000px, which WebKit can cull)
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "0";
  host.style.top = "0";
  host.style.width = "820px";
  host.style.background = "#ffffff";
  host.style.color = "#18181b";
  host.style.zIndex = "-50";
  host.style.opacity = "1";
  host.style.pointerEvents = "none";
  host.style.overflow = "visible";

  const clone = origEl.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".print\\:hidden, [data-no-print='true']").forEach((n) => n.remove());
  await inlineImagesInClone(origEl, clone);
  clone.style.width = "820px";
  clone.style.minWidth = "820px";
  clone.style.maxWidth = "820px";
  clone.style.background = "#ffffff";
  clone.style.color = "#18181b";
  clone.style.boxShadow = "none";

  host.appendChild(clone);
  document.body.appendChild(host);

  try {
    // WebKit SVG <foreignObject> warm-up pass ensures inline images decode cleanly on first render
    if (isIosDevice()) {
      try {
        await toCanvas(clone, {
          skipFonts: true,
          pixelRatio: 0.5,
          backgroundColor: "#ffffff",
          width: 820,
        });
      } catch {
        // Warm-up pass error can be safely ignored
      }
    }

    const canvas = await toCanvas(clone, {
      skipFonts: true,
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      width: 820,
    });
    return canvasToMultiPageF4PdfAndPreviews(canvas);
  } finally {
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
    if (wasDark) {
      rootEl.classList.add("dark");
    }
  }
}

async function generatePdfFromElement(origEl: HTMLElement): Promise<Blob> {
  const { pdfBlob } = await generatePdfAndPreviewsFromElement(origEl);
  return pdfBlob;
}

/**
 * Renders a native-styled in-app F4 print & PDF preview modal specifically for iOS Standalone PWA
 * (where Apple's Home Screen Web.app container ignores window.print() and iframe.print()).
 */
async function handleIosStandalonePrint(
  el: HTMLElement,
  title: string,
  safeBaseName: string
): Promise<void> {
  const existing = document.getElementById("bk-ios-print-modal");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "bk-ios-print-modal";
  overlay.setAttribute("data-no-print", "true");
  overlay.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:99999",
    "background:rgba(9,9,11,0.92)",
    "backdrop-filter:blur(8px)",
    "-webkit-backdrop-filter:blur(8px)",
    "display:flex",
    "flex-direction:column",
    "color:#fafafa",
    "font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,sans-serif",
  ].join(";");

  // Top Header
  const header = document.createElement("div");
  header.style.cssText = [
    "padding:max(14px, env(safe-area-inset-top)) 16px 14px 16px",
    "background:#18181b",
    "border-bottom:1px solid rgba(255,255,255,0.1)",
    "display:flex",
    "align-items:center",
    "justify-content:space-between",
    "gap:12px",
  ].join(";");

  const titleWrap = document.createElement("div");
  titleWrap.style.cssText = "min-width:0;flex:1;";
  const titleEl = document.createElement("div");
  titleEl.textContent = title;
  titleEl.style.cssText =
    "font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#ffffff;";
  const subEl = document.createElement("div");
  subEl.textContent = "Menyiapkan dokumen F4 (210 × 330 mm)...";
  subEl.style.cssText = "font-size:11px;color:#a1a1aa;margin-top:2px;";
  titleWrap.appendChild(titleEl);
  titleWrap.appendChild(subEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = "Tutup";
  closeBtn.style.cssText = [
    "background:rgba(255,255,255,0.12)",
    "color:#ffffff",
    "border:none",
    "border-radius:10px",
    "padding:8px 14px",
    "font-size:12px",
    "font-weight:700",
    "cursor:pointer",
    "flex-shrink:0",
  ].join(";");

  let pdfObjectUrl: string | null = null;
  const closeModal = () => {
    if (pdfObjectUrl) {
      URL.revokeObjectURL(pdfObjectUrl);
      pdfObjectUrl = null;
    }
    overlay.remove();
  };
  closeBtn.onclick = closeModal;

  header.appendChild(titleWrap);
  header.appendChild(closeBtn);
  overlay.appendChild(header);

  // Body Preview Container
  const body = document.createElement("div");
  body.style.cssText = [
    "flex:1",
    "overflow-y:auto",
    "-webkit-overflow-scrolling:touch",
    "padding:16px",
    "display:flex",
    "flex-direction:column",
    "align-items:center",
    "gap:14px",
  ].join(";");

  const loadingBox = document.createElement("div");
  loadingBox.style.cssText =
    "margin:auto;text-align:center;color:#d4d4d8;font-size:13px;font-weight:600;padding:32px 16px;";
  loadingBox.textContent = "Merender pratinjau Nota / Dokumen F4...";
  body.appendChild(loadingBox);
  overlay.appendChild(body);

  // Bottom Action Bar
  const footer = document.createElement("div");
  footer.style.cssText = [
    "padding:12px 16px max(16px, env(safe-area-inset-bottom)) 16px",
    "background:#18181b",
    "border-top:1px solid rgba(255,255,255,0.1)",
    "display:none",
    "flex-direction:column",
    "gap:8px",
  ].join(";");

  const hintEl = document.createElement("div");
  hintEl.textContent =
    "Ketuk tombol di bawah, lalu pilih 'Cetak / Print' atau 'Simpan ke File' pada menu iPhone.";
  hintEl.style.cssText = "font-size:11px;color:#a1a1aa;text-align:center;line-height:1.35;";

  const sharePrintBtn = document.createElement("button");
  sharePrintBtn.type = "button";
  sharePrintBtn.textContent = "🖨️ Buka Pilihan Cetak / Simpan PDF";
  sharePrintBtn.style.cssText = [
    "width:100%",
    "padding:14px 18px",
    "border-radius:14px",
    "border:none",
    "background:#059669",
    "color:#ffffff",
    "font-size:14px",
    "font-weight:800",
    "cursor:pointer",
    "box-shadow:0 8px 20px rgba(5,150,105,0.35)",
  ].join(";");

  footer.appendChild(hintEl);
  footer.appendChild(sharePrintBtn);
  overlay.appendChild(footer);
  document.body.appendChild(overlay);

  // Allow loading header to paint before canvas rasterization
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  try {
    const { pdfBlob, pageDataUrls } = await generatePdfAndPreviewsFromElement(el);
    const pdfFileName = `${safeBaseName}.pdf`;
    const pdfFile = new File([pdfBlob], pdfFileName, { type: "application/pdf" });
    pdfObjectUrl = URL.createObjectURL(pdfBlob);

    subEl.textContent = `Ukuran F4 (210 × 330 mm) • ${pageDataUrls.length} Halaman`;
    body.innerHTML = "";

    pageDataUrls.forEach((dataUrl, idx) => {
      const pageCard = document.createElement("div");
      pageCard.style.cssText = [
        "width:100%",
        "max-width:560px",
        "background:#ffffff",
        "border-radius:8px",
        "overflow:hidden",
        "box-shadow:0 12px 32px rgba(0,0,0,0.45)",
      ].join(";");

      const img = document.createElement("img");
      img.src = dataUrl;
      img.alt = `Halaman ${idx + 1}`;
      img.style.cssText = "width:100%;height:auto;display:block;";
      pageCard.appendChild(img);
      body.appendChild(pageCard);
    });

    const triggerIosShareSheet = () => {
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [pdfFile] })) {
        navigator
          .share({
            files: [pdfFile],
            title,
          })
          .catch(() => {
            // User closed or cancelled share sheet — keep preview open
          });
      } else if (pdfObjectUrl) {
        window.open(pdfObjectUrl, "_blank");
      }
    };

    // Synchronous user-gesture handler on button tap (100% guaranteed by WebKit)
    sharePrintBtn.onclick = triggerIosShareSheet;
    footer.style.display = "flex";

    // Also attempt immediate native sheet popup if initial tap's user activation is still valid
    if (typeof navigator.canShare === "function" && navigator.canShare({ files: [pdfFile] })) {
      try {
        await navigator.share({
          files: [pdfFile],
          title,
        });
      } catch {
        // If gesture expired or user dismissed sheet, the preview modal & button remain ready
      }
    }
  } catch (err) {
    console.error("Failed generating F4 PDF preview on iOS PWA:", err);
    loadingBox.textContent = "Gagal menyiapkan dokumen cetak. Silakan coba lagi.";
  }
}

/**
 * Fallback 1-tap synchronous save sheet when an async export (such as Backup Data Utama fetch)
 * took longer than WebKit's transient user-activation timeout in iOS Standalone PWA.
 */
function openIosFileSaveModal(file: File, fileName: string): void {
  const existing = document.getElementById("bk-ios-save-modal");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "bk-ios-save-modal";
  overlay.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:99999",
    "background:rgba(9,9,11,0.75)",
    "backdrop-filter:blur(4px)",
    "-webkit-backdrop-filter:blur(4px)",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "padding:20px",
    "font-family:ui-sans-serif,system-ui,-apple-system,sans-serif",
  ].join(";");

  const card = document.createElement("div");
  card.style.cssText = [
    "width:100%",
    "max-width:360px",
    "background:#18181b",
    "color:#ffffff",
    "border-radius:20px",
    "padding:22px",
    "border:1px solid rgba(255,255,255,0.12)",
    "box-shadow:0 20px 40px rgba(0,0,0,0.5)",
    "text-align:center",
  ].join(";");

  const heading = document.createElement("div");
  heading.textContent = "Berkas Siap Disimpan";
  heading.style.cssText = "font-size:16px;font-weight:800;margin-bottom:6px;";

  const desc = document.createElement("div");
  desc.textContent = fileName;
  desc.style.cssText =
    "font-size:12px;color:#a1a1aa;word-break:break-all;margin-bottom:18px;";

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.textContent = "Simpan / Bagikan Berkas";
  saveBtn.style.cssText = [
    "width:100%",
    "padding:12px 16px",
    "border-radius:12px",
    "border:none",
    "background:#059669",
    "color:#ffffff",
    "font-size:13px",
    "font-weight:800",
    "cursor:pointer",
    "margin-bottom:8px",
  ].join(";");

  saveBtn.onclick = () => {
    if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
      navigator
        .share({ files: [file], title: fileName })
        .finally(() => overlay.remove());
    } else {
      overlay.remove();
    }
  };

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.textContent = "Batal";
  cancelBtn.style.cssText = [
    "width:100%",
    "padding:10px 16px",
    "border-radius:12px",
    "border:none",
    "background:rgba(255,255,255,0.08)",
    "color:#d4d4d8",
    "font-size:12px",
    "font-weight:700",
    "cursor:pointer",
  ].join(";");
  cancelBtn.onclick = () => overlay.remove();

  card.appendChild(heading);
  card.appendChild(desc);
  card.appendChild(saveBtn);
  card.appendChild(cancelBtn);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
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
    if (!isIosStandalonePwa()) {
      window.print();
    }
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

  // 2. iOS Home Screen Standalone PWA (where Web.app ignores window.print() & iframe.print())
  if (isIosStandalonePwa()) {
    await handleIosStandalonePrint(el, options.title, safeBaseName);
    return;
  }

  // 3. Android Chrome / Mobile Standalone PWA (where WebAPK ignores window.print())
  const isAndroidBrowser = /Android/i.test(navigator.userAgent);
  if (isAndroidBrowser) {
    const pdfBlob = await generatePdfFromElement(el);
    const pdfFileName = `${safeBaseName}.pdf`;
    const pdfFile = new File([pdfBlob], pdfFileName, { type: "application/pdf" });

    await downloadBlobCrossPlatform(pdfBlob, pdfFileName);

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

  // 4. Desktop Browsers & iOS Safari Browser Tab: isolated clean F4 iframe print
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

  // In iOS Home Screen Standalone PWA, <a download="blob:..."> fails or traps navigation.
  // Use the native iOS Share / Save-to-Files sheet instead.
  if (isIosStandalonePwa()) {
    const mime = blob.type || "application/octet-stream";
    const file = new File([blob], fileName, { type: mime });
    if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: fileName,
        });
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") return;
        openIosFileSaveModal(file, fileName);
        return;
      }
    }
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

  if (isIosStandalonePwa()) {
    const wbArray = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const blob = new Blob([wbArray], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    void downloadBlobCrossPlatform(blob, fileName);
    return;
  }

  XLSX.writeFile(wb, fileName);
}
