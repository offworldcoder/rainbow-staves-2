import * as pdfjsLib from "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.worker.min.mjs";

const colours = [
  [245, 80, 87, 255],
  [237, 177, 231, 255],
  [67, 74, 220, 255],
  [165, 216, 180, 255],
  [223, 230, 100, 255],
  [252, 172, 60, 255],
  [245, 80, 87, 255],
  [213, 95, 204, 255],
  [67, 74, 220, 255],
  [165, 216, 180, 255],
];

const fileInput = document.getElementById("file-input");
const downloadBtn = document.getElementById("download-btn");
const statusEl = document.getElementById("status");
const viewport = document.getElementById("viewport");
const canvasOriginal = document.getElementById("canvas-original");
const canvasProcessed = document.getElementById("canvas-processed");
const ctxOriginal = canvasOriginal.getContext("2d");
const ctxProcessed = canvasProcessed.getContext("2d", {
  willReadFrequently: true,
});
const loupe = document.getElementById("loupe");
const loupeCanvas = document.getElementById("loupe-canvas");
const loupeCtx = loupeCanvas.getContext("2d");

const LOUPE_SIZE = 150;
const LOUPE_ZOOM = 2;
const LOUPE_SAMPLE = LOUPE_SIZE / LOUPE_ZOOM;

let outputName = "rainbow-staves.png";

setupLoupe();

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  setStatus("Loading…");
  downloadBtn.disabled = true;

  try {
    const bitmap = await loadFileAsImageBitmap(file);
    outputName = file.name.replace(/\.[^.]+$/, "") + "-rainbow.png";
    processImage(bitmap);
    viewport.classList.remove("hidden");
    downloadBtn.disabled = false;
    setStatus("Staff lines coloured. Download or load another file.");
  } catch (err) {
    console.error(err);
    setStatus(`Could not process file: ${err.message}`);
  } finally {
    fileInput.value = "";
  }
});

downloadBtn.addEventListener("click", () => {
  canvasProcessed.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = outputName;
    a.click();
    URL.revokeObjectURL(url);
  }, "image/png");
});

function setStatus(message) {
  statusEl.textContent = message;
}

async function loadFileAsImageBitmap(file) {
  const type = file.type.toLowerCase();
  if (type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    return renderPdfFirstPage(file);
  }
  if (!type.startsWith("image/")) {
    throw new Error("Use a PDF, JPG, or PNG file.");
  }
  return createImageBitmap(file);
}

async function renderPdfFirstPage(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const page = await pdf.getPage(1);
  const scale = 2;
  const viewport = page.getViewport({ scale });
  const offscreen = document.createElement("canvas");
  offscreen.width = viewport.width;
  offscreen.height = viewport.height;
  const offCtx = offscreen.getContext("2d");
  await page.render({ canvasContext: offCtx, viewport }).promise;
  return createImageBitmap(offscreen);
}

function processImage(bitmap) {
  const maxWidth = 1400;
  const scale = Math.min(1, maxWidth / bitmap.width);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  for (const canvas of [canvasOriginal, canvasProcessed]) {
    canvas.width = width;
    canvas.height = height;
  }

  for (const ctx of [ctxOriginal, ctxProcessed]) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
  }
  bitmap.close?.();

  const imageData = ctxProcessed.getImageData(0, 0, width, height);
  const metrics = buildLineMetrics(imageData, width, height);
  const lineYs = detectStaffLineRows(metrics, width, height);
  const assignments = assignColoursToLines(lineYs, height);
  recolorStaffLines(imageData, width, height, metrics, assignments);
  ctxProcessed.putImageData(imageData, 0, 0);
}

function setupLoupe() {
  const showLoupe = (event) => {
    if (!canvasProcessed.width) return;
    const showOriginal = (event.buttons & 1) !== 0;
    updateLoupe(event.clientX, event.clientY, showOriginal);
  };

  canvasProcessed.addEventListener("mousemove", showLoupe);
  canvasProcessed.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    showLoupe(event);
  });

  canvasProcessed.addEventListener("mouseleave", () => {
    loupe.hidden = true;
  });
}

function getCanvasPoint(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}

function updateLoupe(clientX, clientY, showOriginal) {
  const source = showOriginal ? canvasOriginal : canvasProcessed;
  const { x, y } = getCanvasPoint(canvasProcessed, clientX, clientY);
  const half = LOUPE_SIZE / 2;
  const halfSample = LOUPE_SAMPLE / 2;
  const sx = Math.max(0, Math.min(source.width - LOUPE_SAMPLE, x - halfSample));
  const sy = Math.max(0, Math.min(source.height - LOUPE_SAMPLE, y - halfSample));

  loupeCtx.clearRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);
  loupeCtx.imageSmoothingEnabled = false;
  loupeCtx.drawImage(
    source,
    sx,
    sy,
    LOUPE_SAMPLE,
    LOUPE_SAMPLE,
    0,
    0,
    LOUPE_SIZE,
    LOUPE_SIZE
  );

  loupe.style.left = `${clientX - half}px`;
  loupe.style.top = `${clientY - half}px`;
  loupe.hidden = false;
}

function buildLineMetrics(imageData, width, height) {
  const { data } = imageData;
  const size = width * height;
  const dark = new Uint8Array(size);
  const hRun = new Uint16Array(size);

  for (let i = 0; i < size; i++) {
    dark[i] = isDarkPixel(data, i * 4) ? 1 : 0;
  }

  for (let y = 0; y < height; y++) {
    let x = 0;
    const row = y * width;
    while (x < width) {
      if (!dark[row + x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < width && dark[row + x]) x++;
      const len = x - start;
      for (let px = start; px < x; px++) hRun[row + px] = len;
    }
  }

  return {
    dark,
    hRun,
    width,
    height,
    minSegment: Math.max(12, Math.floor(width * 0.025)),
    paintSegment: Math.max(8, Math.floor(width * 0.012)),
    maxVertical: 4,
    localRadius: 2,
  };
}

function localVerticalSpan(metrics, x, y) {
  const { dark, width, localRadius } = metrics;
  const idx = y * width + x;
  if (!dark[idx]) return 0;

  let span = 1;
  for (let dy = 1; dy <= localRadius; dy++) {
    if (y - dy >= 0 && dark[(y - dy) * width + x]) span++;
    else break;
  }
  for (let dy = 1; dy <= localRadius; dy++) {
    if (y + dy < metrics.height && dark[(y + dy) * width + x]) span++;
    else break;
  }
  return span;
}

function isStaffLinePixel(metrics, x, y, forPaint = false) {
  const { dark, hRun, width, minSegment, paintSegment, maxVertical } = metrics;
  const idx = y * width + x;
  const minRun = forPaint ? paintSegment : minSegment;
  return (
    dark[idx] &&
    hRun[idx] >= minRun &&
    localVerticalSpan(metrics, x, y) <= maxVertical
  );
}

function staffPixelCountOnRow(metrics, width, y, forPaint = false) {
  let count = 0;
  for (let x = 0; x < width; x++) {
    if (isStaffLinePixel(metrics, x, y, forPaint)) count++;
  }
  return count;
}

function detectStaffLineRows(metrics, width, height) {
  const strength = new Float32Array(height);
  const minCoverage = width * 0.1;

  for (let y = 0; y < height; y++) {
    const coverage = staffPixelCountOnRow(metrics, width, y);
    if (coverage >= minCoverage) {
      strength[y] = coverage / width;
    }
  }

  const peaks = [];
  for (let y = 1; y < height - 1; y++) {
    if (
      strength[y] > 0 &&
      strength[y] >= strength[y - 1] &&
      strength[y] >= strength[y + 1]
    ) {
      peaks.push({ y, strength: strength[y] });
    }
  }

  const merged = [];
  for (const peak of peaks) {
    const prev = merged[merged.length - 1];
    if (prev && peak.y - prev.y <= 4) {
      if (peak.strength > prev.strength) prev.y = peak.y;
    } else {
      merged.push({ y: peak.y });
    }
  }

  return merged.map((p) => p.y);
}

function median(values) {
  if (!values.length) return 8;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function estimateLineSpacing(lineYs) {
  const gaps = lineYs
    .slice(1)
    .map((y, i) => y - lineYs[i])
    .filter((g) => g > 0 && g < 24);
  return Math.max(5, Math.round(median(gaps)));
}

function fillFiveStaffLines(peaks, lineSpacing) {
  if (!peaks.length) return [];
  if (peaks.length >= 5) return peaks.slice(0, 5);

  const sorted = [...peaks].sort((a, b) => a - b);
  if (sorted.length >= 2) {
    const span = sorted[sorted.length - 1] - sorted[0];
    const spacing = Math.max(lineSpacing, Math.round(span / 4));
    const start = sorted[0];
    return Array.from({ length: 5 }, (_, i) => start + i * spacing);
  }

  const centre = sorted[0];
  return Array.from({ length: 5 }, (_, i) => centre + (i - 2) * lineSpacing);
}

function assignColoursToLines(lineYs, height) {
  if (!lineYs.length) return [];

  const lineSpacing = estimateLineSpacing(lineYs);
  const breakStaff = lineSpacing * 2.6;
  const breakSystem = Math.max(95, lineSpacing * 13);

  const systems = [];
  let system = [lineYs[0]];

  for (let i = 1; i < lineYs.length; i++) {
    const gap = lineYs[i] - lineYs[i - 1];
    if (gap >= breakSystem) {
      systems.push(system);
      system = [lineYs[i]];
    } else {
      system.push(lineYs[i]);
    }
  }
  systems.push(system);

  const assignments = [];

  for (const peaks of systems) {
    const staves = [];
    let staff = [peaks[0]];

    for (let i = 1; i < peaks.length; i++) {
      const gap = peaks[i] - peaks[i - 1];
      if (gap > breakStaff) {
        staves.push(staff);
        staff = [peaks[i]];
      } else {
        staff.push(peaks[i]);
      }
    }
    if (staff.length) staves.push(staff);

    staves.forEach((rawLines, staffIndex) => {
      const lines = fillFiveStaffLines(rawLines, lineSpacing);
      const base = (staffIndex % 2) * 5;
      lines.forEach((y, lineIndex) => {
        const clamped = Math.max(0, Math.min(height - 1, Math.round(y)));
        assignments.push({
          y: clamped,
          colour: colours[base + lineIndex],
        });
      });
    });
  }

  return assignments;
}

function resolveStaffRowY(metrics, width, height, targetY) {
  let bestY = targetY;
  let bestScore = -1;

  for (let y = targetY - 2; y <= targetY + 2; y++) {
    if (y < 0 || y >= height) continue;
    const score = staffPixelCountOnRow(metrics, width, y, true);
    if (score > bestScore) {
      bestScore = score;
      bestY = y;
    }
  }

  return bestY;
}

function recolorStaffLines(imageData, width, height, metrics, assignments) {
  const { data } = imageData;

  for (const { y, colour } of assignments) {
    const row = resolveStaffRowY(metrics, width, height, y);

    for (let dy = -1; dy <= 1; dy++) {
      const paintY = row + dy;
      if (paintY < 0 || paintY >= height) continue;

      for (let x = 0; x < width; x++) {
        if (!isStaffLinePixel(metrics, x, paintY, true)) continue;
        const i = (paintY * width + x) * 4;
        data[i] = colour[0];
        data[i + 1] = colour[1];
        data[i + 2] = colour[2];
        data[i + 3] = 255;
      }
    }
  }
}

function isDarkPixel(data, i) {
  return data[i] < 200 && data[i + 1] < 200 && data[i + 2] < 200;
}
