import type { ECharts } from "./echarts";
import type Sigma from "sigma";

export const EXPORT_ATTRIBUTION =
  "Analýza a vizualizace: Patrik Trejtnar (patriktrejtnar.cz/asymetrie-strednich-skol) · Zdroj dat: CERMAT DiPSy (2024–2026), ČSÚ (130052-24)";

export interface ExportLegendItem {
  label: string;
  color: string;
}

export interface ChartExportOptions {
  filename: string;
  title: string;
  subtitle?: string;
  legendItems?: ExportLegendItem[];
}

let toastTimer: number | null = null;

export function showToast(message: string): void {
  const el = document.getElementById("app-toast");
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  el.classList.add("is-visible");
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    el.classList.remove("is-visible");
    window.setTimeout(() => {
      if (!el.classList.contains("is-visible")) {
        el.hidden = true;
      }
    }, 220);
  }, 2800);
}

export async function copyShareUrl(): Promise<void> {
  const url = window.location.href;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
      showToast("Odkaz na aktuální pohled zkopírován do schránky.");
      return;
    }
  } catch {
    // fallback below
  }
  try {
    const area = document.createElement("textarea");
    area.value = url;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    document.body.removeChild(area);
    showToast("Odkaz na aktuální pohled zkopírován do schránky.");
  } catch {
    showToast("Zkopírujte prosím adresu přímo z adresního řádku prohlížeče.");
  }
}

function triggerPngDownload(canvas: HTMLCanvasElement, filename: string): void {
  const url = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function composeAnnotatedExportCanvas(
  sourceWidth: number,
  sourceHeight: number,
  drawSource: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void,
  options: ChartExportOptions
): HTMLCanvasElement {
  const padX = 56;
  const headerTop = 36;
  const legendItems = options.legendItems ?? [];
  const hasSubtitle = Boolean(options.subtitle && options.subtitle.trim().length > 0);
  const headerHeight =
    headerTop + 34 + (hasSubtitle ? 28 : 0) + (legendItems.length > 0 ? 34 : 0) + 18;
  const footerHeight = 62;

  const totalWidth = Math.max(sourceWidth + padX * 2, 1120);
  const totalHeight = headerHeight + sourceHeight + footerHeight;

  const canvas = document.createElement("canvas");
  canvas.width = totalWidth;
  canvas.height = totalHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, totalWidth, totalHeight);

  // Header title & active filters
  ctx.fillStyle = "#0f172a";
  ctx.font = '700 26px "Plus Jakarta Sans", "Inter", system-ui, sans-serif';
  ctx.textBaseline = "top";
  ctx.fillText(options.title, padX, headerTop, totalWidth - padX * 2);

  let cursorY = headerTop + 34;
  if (hasSubtitle && options.subtitle) {
    ctx.fillStyle = "#475569";
    ctx.font = '500 17px "Inter", system-ui, sans-serif';
    ctx.fillText(options.subtitle, padX, cursorY, totalWidth - padX * 2);
    cursorY += 28;
  }

  if (legendItems.length > 0) {
    cursorY += 4;
    let cursorX = padX;
    ctx.font = '600 14px "Inter", system-ui, sans-serif';
    for (const item of legendItems) {
      const labelWidth = ctx.measureText(item.label).width;
      const chipWidth = labelWidth + 24;
      if (cursorX + chipWidth > totalWidth - padX) {
        break;
      }
      ctx.fillStyle = item.color;
      drawRoundedRect(ctx, cursorX, cursorY + 4, 12, 12, 3);
      ctx.fill();
      ctx.fillStyle = "#334155";
      ctx.fillText(item.label, cursorX + 18, cursorY + 2);
      cursorX += chipWidth + 10;
    }
  }

  // Subtle divider above plot
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, headerHeight - 8);
  ctx.lineTo(totalWidth - padX, headerHeight - 8);
  ctx.stroke();

  const imgX = Math.round((totalWidth - sourceWidth) / 2);
  drawSource(ctx, imgX, headerHeight, sourceWidth, sourceHeight);

  // Footer attribution bar
  const footerTop = headerHeight + sourceHeight;
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, footerTop + 12);
  ctx.lineTo(totalWidth - padX, footerTop + 12);
  ctx.stroke();

  ctx.fillStyle = "#475569";
  ctx.font = '500 14px "Inter", system-ui, sans-serif';
  ctx.fillText(EXPORT_ATTRIBUTION, padX, footerTop + 26, totalWidth - padX * 2 - 145);

  ctx.fillStyle = "#64748b";
  ctx.textAlign = "right";
  ctx.fillText("Licence: CC BY 4.0", totalWidth - padX, footerTop + 26);
  ctx.textAlign = "left";

  return canvas;
}

export async function exportEChartsPng(
  chart: ECharts | null,
  options: ChartExportOptions
): Promise<void> {
  if (!chart) {
    showToast("Graf ještě není načtený.");
    return;
  }
  const dataUrl = chart.getDataURL({
    type: "png",
    pixelRatio: 2,
    backgroundColor: "#ffffff",
  });
  await new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const composed = composeAnnotatedExportCanvas(
        img.width,
        img.height,
        (ctx, x, y, w, h) => {
          ctx.drawImage(img, x, y, w, h);
        },
        options
      );
      triggerPngDownload(composed, options.filename);
      showToast(`Exportováno: ${options.filename}`);
      resolve();
    };
    img.onerror = () => {
      showToast("Export grafu do PNG se nezdařil.");
      resolve();
    };
    img.src = dataUrl;
  });
}

function compositeSigmaToCanvas(sigma: Sigma): HTMLCanvasElement | null {
  const canvases = sigma.getCanvases();
  const layerOrder = ["edges", "nodes", "edgeLabels", "labels", "hoverNodes", "hovers"];
  const baseCanvas = canvases.nodes || canvases.edges || Object.values(canvases)[0];
  if (!baseCanvas || baseCanvas.width <= 0 || baseCanvas.height <= 0) {
    return null;
  }

  const w = baseCanvas.width;
  const h = baseCanvas.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, w, h);
  for (const layerName of layerOrder) {
    const layerCanvas = canvases[layerName];
    if (layerCanvas && layerCanvas.width > 0 && layerCanvas.height > 0) {
      ctx.drawImage(layerCanvas, 0, 0, w, h);
    }
  }
  return canvas;
}

export function captureSigmaDataUrl(sigma: Sigma | null): Promise<string | null> {
  if (!sigma) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (url: string | null): void => {
      if (settled) return;
      settled = true;
      resolve(url);
    };

    const timer = window.setTimeout(() => {
      try {
        const c = compositeSigmaToCanvas(sigma);
        finish(c ? c.toDataURL("image/png") : null);
      } catch {
        finish(null);
      }
    }, 700);

    sigma.once("afterRender", () => {
      window.clearTimeout(timer);
      try {
        const c = compositeSigmaToCanvas(sigma);
        finish(c ? c.toDataURL("image/png") : null);
      } catch {
        finish(null);
      }
    });

    try {
      sigma.refresh();
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}

export function exportSigmaPng(sigma: Sigma | null, options: ChartExportOptions): void {
  if (!sigma) {
    showToast("Celostátní síť ještě není vykreslená.");
    return;
  }

  sigma.once("afterRender", () => {
    const rawCanvas = compositeSigmaToCanvas(sigma);
    if (!rawCanvas) {
      showToast("Nepodařilo se zachytit plátno grafu.");
      return;
    }

    const composed = composeAnnotatedExportCanvas(
      rawCanvas.width,
      rawCanvas.height,
      (ctx, x, y, cw, ch) => {
        ctx.drawImage(rawCanvas, x, y, cw, ch);
      },
      options
    );
    triggerPngDownload(composed, options.filename);
    showToast(`Exportováno: ${options.filename}`);
  });

  sigma.refresh();
}
