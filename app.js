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
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });

let outputName = "rainbow-staves.png";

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
  canvas.toBlob((blob) => {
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
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const lineYs = detectStaffLineRows(imageData, width, height);
  const assignments = assignColoursToLines(lineYs);
  recolorStaffLines(imageData, width, height, assignments);
  ctx.putImageData(imageData, 0, 0);
}

function detectStaffLineRows(imageData, width, height) {
  const { data } = imageData;
  const strength = new Float32Array(height);

  for (let y = 0; y < height; y++) {
    let blackCount = 0;
    let longestRun = 0;
    let run = 0;

    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (isDarkPixel(data, i)) {
        blackCount++;
        run++;
        longestRun = Math.max(longestRun, run);
      } else {
        run = 0;
      }
    }

    const coverage = blackCount / width;
    if (coverage >= 0.5 && longestRun >= width * 0.2) {
      strength[y] = coverage;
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

function assignColoursToLines(lineYs) {
  if (!lineYs.length) return [];

  const gaps = lineYs.slice(1).map((y, idx) => y - lineYs[idx]);
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const medianGap = sortedGaps[Math.floor(sortedGaps.length / 2)] || 10;
  const withinStaffGap = Math.max(12, medianGap * 1.8);
  const systemGap = Math.max(28, medianGap * 3.5);

  const assignments = [];
  let index = 0;
  let clef = 0;

  while (index < lineYs.length) {
    const staffLines = [lineYs[index]];
    index++;

    while (index < lineYs.length && staffLines.length < 5) {
      const gap = lineYs[index] - staffLines[staffLines.length - 1];
      if (gap > withinStaffGap) break;
      staffLines.push(lineYs[index]);
      index++;
    }

    const base = (clef % 2) * 5;
    staffLines.slice(0, 5).forEach((y, lineIndex) => {
      assignments.push({ y, colour: colours[base + lineIndex] });
    });

    clef++;

    if (index < lineYs.length) {
      const gap = lineYs[index] - staffLines[staffLines.length - 1];
      if (gap >= systemGap) clef = 0;
    }
  }

  return assignments;
}

function recolorStaffLines(imageData, width, height, assignments) {
  const { data } = imageData;
  const minRun = Math.floor(width * 0.18);

  for (const { y, colour } of assignments) {
    for (let dy = -1; dy <= 1; dy++) {
      const row = y + dy;
      if (row < 0 || row >= height) continue;

      let runStart = -1;
      for (let x = 0; x <= width; x++) {
        const dark =
          x < width && isDarkPixel(data, (row * width + x) * 4);

        if (dark && runStart < 0) runStart = x;
        if ((!dark || x === width) && runStart >= 0) {
          const runLen = x - runStart;
          if (runLen >= minRun) {
            for (let px = runStart; px < x; px++) {
              const i = (row * width + px) * 4;
              data[i] = colour[0];
              data[i + 1] = colour[1];
              data[i + 2] = colour[2];
              data[i + 3] = 255;
            }
          }
          runStart = -1;
        }
      }
    }
  }
}

function isDarkPixel(data, i) {
  return data[i] < 200 && data[i + 1] < 200 && data[i + 2] < 200;
}
