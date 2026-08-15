"use strict";

const $ = (selector) => document.querySelector(selector);
const elements = {
  input: $("#imageInput"), dropZone: $("#dropZone"), newImage: $("#newImageButton"), emptyUpload: $("#emptyUploadButton"),
  mode: $("#modeSelect"), detail: $("#detailRange"), colors: $("#colorsRange"), brightness: $("#brightnessRange"), contrast: $("#contrastRange"), saturation: $("#saturationRange"),
  dither: $("#ditherToggle"), grid: $("#gridToggle"), reset: $("#resetButton"), result: $("#resultCanvas"), canvasWrap: $("#canvasWrap"), empty: $("#emptyState"),
  detailValue: $("#detailValue"), colorsValue: $("#colorsValue"), brightnessValue: $("#brightnessValue"), contrastValue: $("#contrastValue"), saturationValue: $("#saturationValue"),
  modeTitle: $("#modeTitle"), gridInfo: $("#gridInfo"), imageMeta: $("#imageMeta"), paletteList: $("#paletteList"), paletteTotal: $("#paletteTotal"), paletteHeading: $("#paletteHeading"),
  downloadPng: $("#downloadPng"), downloadCsv: $("#downloadCsv"), exportNote: $("#exportNote"), zoomIn: $("#zoomIn"), zoomOut: $("#zoomOut"), zoomValue: $("#zoomValue"), toast: $("#toast")
};

const labels = { pixel: "Pixel art colorida", bits: "Bits · preto e branco", crochet: "Padrão para crochê" };
const defaults = { mode: "pixel", detail: 48, colors: 8, brightness: 0, contrast: 8, saturation: 0, dither: false, grid: false };
const state = { image: null, filename: "imagem", sourceWidth: 0, sourceHeight: 0, cells: [], palette: [], zoom: 100 };
let renderFrame = 0;
let toastTimer = 0;

function clamp(value, min = 0, max = 255) { return Math.max(min, Math.min(max, value)); }
function fileStem(filename) { return (filename || "imagem").replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "imagem"; }
function plural(value, noun) { return `${value} ${noun}${value === 1 ? "" : "s"}`; }
function hex({ r, g, b }) { return `#${[r, g, b].map((value) => clamp(Math.round(value)).toString(16).padStart(2, "0")).join("").toUpperCase()}`; }
function luminance(color) { return color.r * .2126 + color.g * .7152 + color.b * .0722; }
function distance(a, b) { const r = a.r - b.r, g = a.g - b.g, bl = a.b - b.b; return r * r + g * g + bl * bl; }

function values() {
  return {
    mode: elements.mode.value,
    detail: Number(elements.detail.value),
    colors: Number(elements.colors.value),
    brightness: Number(elements.brightness.value),
    contrast: Number(elements.contrast.value),
    saturation: Number(elements.saturation.value),
    dither: elements.dither.checked,
    grid: elements.grid.checked
  };
}

function syncControls() {
  const config = values();
  elements.detailValue.value = `${config.detail} px`;
  elements.colorsValue.value = `${config.colors} cores`;
  elements.brightnessValue.value = config.brightness > 0 ? `+${config.brightness}` : String(config.brightness);
  elements.contrastValue.value = config.contrast > 0 ? `+${config.contrast}` : String(config.contrast);
  elements.saturationValue.value = config.saturation > 0 ? `+${config.saturation}` : String(config.saturation);
  elements.modeTitle.textContent = labels[config.mode];
  elements.colors.disabled = config.mode === "bits";
  $("#colorsGroup").style.opacity = config.mode === "bits" ? ".48" : "1";
  elements.paletteHeading.textContent = config.mode === "crochet" ? "Cores e pontos" : "Cores usadas";
  elements.exportNote.textContent = config.mode === "crochet" ? "O CSV organiza cada carreira para acompanhar o trabalho." : "O CSV organiza o padrão por linhas e cores.";
}

function scheduleRender() {
  syncControls();
  if (!state.image) return;
  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(render);
}

function adjustColor(r, g, b, config) {
  const brightness = config.brightness * 2.55;
  const contrast = (config.contrast + 100) / 100;
  r = clamp((r - 128) * contrast + 128 + brightness);
  g = clamp((g - 128) * contrast + 128 + brightness);
  b = clamp((b - 128) * contrast + 128 + brightness);
  if (config.saturation !== 0) {
    const gray = luminance({ r, g, b });
    const amount = 1 + config.saturation / 100;
    r = clamp(gray + (r - gray) * amount); g = clamp(gray + (g - gray) * amount); b = clamp(gray + (b - gray) * amount);
  }
  return { r, g, b };
}

function buildPalette(cells, requestedColors) {
  const bins = new Map();
  for (const cell of cells) {
    if (cell.a < 15) continue;
    const r = Math.round(cell.r / 32) * 32, g = Math.round(cell.g / 32) * 32, b = Math.round(cell.b / 32) * 32;
    const key = `${r}|${g}|${b}`;
    const current = bins.get(key) || { r: 0, g: 0, b: 0, count: 0 };
    current.r += cell.r; current.g += cell.g; current.b += cell.b; current.count += 1;
    bins.set(key, current);
  }
  const seeds = [...bins.values()].sort((a, b) => b.count - a.count).slice(0, requestedColors).map((item) => ({ r: item.r / item.count, g: item.g / item.count, b: item.b / item.count }));
  if (!seeds.length) return [{ r: 255, g: 255, b: 255 }];
  // A few inexpensive k-means rounds produce a much cleaner, image-aware palette.
  for (let round = 0; round < 6; round += 1) {
    const groups = seeds.map(() => ({ r: 0, g: 0, b: 0, count: 0 }));
    for (const cell of cells) {
      if (cell.a < 15) continue;
      let nearest = 0, minDistance = Infinity;
      seeds.forEach((seed, index) => { const value = distance(cell, seed); if (value < minDistance) { minDistance = value; nearest = index; } });
      const group = groups[nearest]; group.r += cell.r; group.g += cell.g; group.b += cell.b; group.count += 1;
    }
    groups.forEach((group, index) => { if (group.count) seeds[index] = { r: group.r / group.count, g: group.g / group.count, b: group.b / group.count }; });
  }
  return seeds;
}

function pickNearest(color, palette) {
  let winner = palette[0], minDistance = Infinity;
  for (const candidate of palette) { const value = distance(color, candidate); if (value < minDistance) { minDistance = value; winner = candidate; } }
  return winner;
}

function readGrid(config) {
  const scale = Math.min(1, 1000 / Math.max(state.sourceWidth, state.sourceHeight));
  const sourceW = Math.max(1, Math.round(state.sourceWidth * scale));
  const sourceH = Math.max(1, Math.round(state.sourceHeight * scale));
  const largest = Math.max(sourceW, sourceH);
  const gridW = Math.max(1, Math.round(sourceW / largest * config.detail));
  const gridH = Math.max(1, Math.round(sourceH / largest * config.detail));
  const sample = document.createElement("canvas");
  sample.width = gridW; sample.height = gridH;
  const context = sample.getContext("2d", { willReadFrequently: true });
  context.clearRect(0, 0, gridW, gridH);
  context.imageSmoothingEnabled = true;
  context.drawImage(state.image, 0, 0, gridW, gridH);
  const pixels = context.getImageData(0, 0, gridW, gridH).data;
  const cells = [];
  for (let index = 0; index < pixels.length; index += 4) {
    const color = adjustColor(pixels[index], pixels[index + 1], pixels[index + 2], config);
    cells.push({ ...color, a: pixels[index + 3] });
  }
  return { cells, gridW, gridH };
}

function bayer(x, y) { const matrix = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]; return (matrix[y % 4][x % 4] / 16 - .5) * 40; }

function render() {
  if (!state.image) return;
  const config = values();
  const { cells, gridW, gridH } = readGrid(config);
  let palette;
  if (config.mode === "bits") palette = [{ r: 26, g: 38, b: 35 }, { r: 246, g: 249, b: 246 }];
  else palette = buildPalette(cells, config.colors);
  const counts = new Map(palette.map((color) => [hex(color), 0]));
  const resultCells = cells.map((cell, index) => {
    const x = index % gridW, y = Math.floor(index / gridW);
    if (cell.a < 15) return { ...cell, a: 0, color: null };
    let color;
    if (config.mode === "bits") {
      const threshold = 128 + (config.dither ? bayer(x, y) : 0);
      color = luminance(cell) > threshold ? palette[1] : palette[0];
    } else {
      const ditherOffset = config.dither ? bayer(x, y) * .8 : 0;
      color = pickNearest({ r: clamp(cell.r + ditherOffset), g: clamp(cell.g + ditherOffset), b: clamp(cell.b + ditherOffset) }, palette);
    }
    counts.set(hex(color), (counts.get(hex(color)) || 0) + 1);
    return { ...cell, color };
  });
  state.cells = resultCells;
  state.palette = palette.map((color) => ({ ...color, count: counts.get(hex(color)) || 0 })).filter((color) => color.count > 0).sort((a, b) => b.count - a.count);
  drawResult(resultCells, gridW, gridH, config);
  updateSummary(gridW, gridH, config);
}

function drawResult(cells, gridW, gridH, config) {
  const cellSize = Math.max(6, Math.min(16, Math.round(620 / Math.max(gridW, gridH))));
  const canvas = elements.result;
  canvas.width = gridW * cellSize; canvas.height = gridH * cellSize;
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = false;
  cells.forEach((cell, index) => {
    if (!cell.color) return;
    const x = (index % gridW) * cellSize, y = Math.floor(index / gridW) * cellSize;
    context.fillStyle = hex(cell.color);
    context.fillRect(x, y, cellSize, cellSize);
  });
  if (config.grid) {
    context.beginPath(); context.strokeStyle = config.mode === "crochet" ? "rgba(23, 35, 33, .46)" : "rgba(255, 255, 255, .32)"; context.lineWidth = 1;
    for (let x = 0; x <= gridW; x += 1) { context.moveTo(x * cellSize + .5, 0); context.lineTo(x * cellSize + .5, gridH * cellSize); }
    for (let y = 0; y <= gridH; y += 1) { context.moveTo(0, y * cellSize + .5); context.lineTo(gridW * cellSize, y * cellSize + .5); }
    context.stroke();
  }
  elements.empty.classList.add("hidden"); elements.canvasWrap.classList.remove("hidden");
  elements.downloadPng.disabled = false; elements.downloadCsv.disabled = false;
}

function updateSummary(gridW, gridH, config) {
  elements.gridInfo.textContent = `${gridW} × ${gridH} células`;
  elements.imageMeta.textContent = `${state.filename} · ${state.sourceWidth} × ${state.sourceHeight}px → ${gridW} × ${gridH} células`;
  elements.paletteTotal.textContent = state.palette.length;
  elements.paletteList.replaceChildren();
  state.palette.forEach((color, index) => {
    const item = document.createElement("div"); item.className = "palette-item";
    const swatch = document.createElement("span"); swatch.className = "swatch"; swatch.style.background = hex(color); swatch.title = hex(color);
    const text = document.createElement("span"); text.className = "palette-name"; text.textContent = `${String(index + 1).padStart(2, "0")} · ${hex(color)}`;
    const count = document.createElement("span"); count.className = "palette-count"; count.innerHTML = `<b>${color.count}</b> ${config.mode === "crochet" ? "pts" : "px"}`;
    item.append(swatch, text, count); elements.paletteList.append(item);
  });
}

function setImage(file) {
  if (!file || !file.type.startsWith("image/")) { notify("Escolha um arquivo de imagem válido.", true); return; }
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => { URL.revokeObjectURL(url); state.image = image; state.filename = fileStem(file.name); state.sourceWidth = image.naturalWidth; state.sourceHeight = image.naturalHeight; scheduleRender(); notify("Imagem pronta para pixelizar."); };
  image.onerror = () => { URL.revokeObjectURL(url); notify("Não foi possível abrir esta imagem.", true); };
  image.src = url;
}

function notify(message, isError = false) { clearTimeout(toastTimer); elements.toast.textContent = message; elements.toast.classList.toggle("error", isError); elements.toast.classList.add("visible"); toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 2600); }

function downloadBlob(blob, filename) { const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 500); }
function downloadPng() { elements.result.toBlob((blob) => { if (blob) { downloadBlob(blob, `${state.filename}-${values().mode}.png`); notify("PNG exportado com sucesso."); } }, "image/png"); }
function downloadCsv() {
  if (!state.cells.length) return;
  const config = values();
  const header = ["linha", "coluna", "cor_hex", "indice_paleta"];
  const cols = Number(elements.gridInfo.textContent.split(" × ")[0]);
  const rows = [header.join(",")];
  state.cells.forEach((cell, index) => { const color = cell.color ? hex(cell.color) : "TRANSPARENTE"; const paletteIndex = state.palette.findIndex((item) => hex(item) === color) + 1; rows.push([Math.floor(index / cols) + 1, index % cols + 1, color, paletteIndex || ""].join(",")); });
  const legend = state.palette.map((color, index) => `#${index + 1},${hex(color)},${color.count}`).join("\n");
  const text = `# Pixeliza · ${labels[config.mode]}\n# ${elements.gridInfo.textContent}\n${rows.join("\n")}\n\n# Legenda: indice,cor,pontos\n${legend}\n`;
  downloadBlob(new Blob([text], { type: "text/csv;charset=utf-8" }), `${state.filename}-${config.mode}-matriz.csv`);
  notify("Matriz CSV exportada.");
}

function reset() { Object.entries(defaults).forEach(([key, value]) => { const element = elements[key]; if (!element) return; if (element.type === "checkbox") element.checked = value; else element.value = value; }); scheduleRender(); notify("Ajustes restaurados."); }
function setZoom(next) { state.zoom = clamp(next, 50, 160); elements.canvasWrap.style.transform = `scale(${state.zoom / 100})`; elements.zoomValue.textContent = `${state.zoom}%`; }

elements.input.addEventListener("change", (event) => setImage(event.target.files[0]));
[elements.newImage, elements.emptyUpload].forEach((button) => button.addEventListener("click", () => elements.input.click()));
[elements.mode, elements.detail, elements.colors, elements.brightness, elements.contrast, elements.saturation, elements.dither, elements.grid].forEach((input) => input.addEventListener("input", scheduleRender));
elements.reset.addEventListener("click", reset); elements.downloadPng.addEventListener("click", downloadPng); elements.downloadCsv.addEventListener("click", downloadCsv);
elements.zoomIn.addEventListener("click", () => setZoom(state.zoom + 10)); elements.zoomOut.addEventListener("click", () => setZoom(state.zoom - 10));
["dragenter", "dragover"].forEach((eventName) => elements.dropZone.addEventListener(eventName, (event) => { event.preventDefault(); elements.dropZone.classList.add("dragging"); }));
["dragleave", "drop"].forEach((eventName) => elements.dropZone.addEventListener(eventName, (event) => { event.preventDefault(); elements.dropZone.classList.remove("dragging"); }));
elements.dropZone.addEventListener("drop", (event) => setImage(event.dataTransfer.files[0]));
syncControls();
