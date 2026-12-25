/**
 * SWFM BG Remover — Studio UI, Canvas Compositor, Brush Editor & Batch Controller
 */

const MAX_UNDO_STEPS = 20;

// ============================================================================
// State
// ============================================================================

const state = {
  items: [],            // Array of WorkspaceItem
  activeId: null,       // Currently displayed item id
  modelKey: 'ben2',     // 'ben2' | 'rmbg' | 'modnet'
  viewMode: 'result',   // 'result' | 'split' | 'original'
  splitRatio: 0.5,      // 0..1

  // Viewport transform
  zoom: 1,
  panX: 0,
  panY: 0,
  spacePressed: false,
  checkerDark: false,

  // Backdrop settings
  bgMode: 'transparent', // 'transparent' | 'color' | 'gradient' | 'blur' | 'image'
  bgColor: '#ffffff',
  bgGradient: ['#0f2d5c', '#1d4ed8'],
  bgBlur: 14,
  bgImage: null,

  // Edge & Brush refine
  brushMode: 'none',    // 'none' | 'erase' | 'restore'
  brushSize: 32,
  brushSoftness: 30,
  edgeRefine: 0,        // -40..40
  edgeFeather: 0,       // 0..6
  dehalo: true,

  // Effects & Export
  shadowEnabled: false,
  shadowBlur: 24,
  shadowOpacity: 35,
  shadowOffsetY: 14,
  autoCrop: false,
  cropPadding: 24,
  exportFormat: 'png',  // 'png' | 'webp' | 'jpeg'
  exportQuality: 94,

  // Worker job tracking
  worker: null,
  pendingJobs: new Map(),
  jobSeq: 0,
};

// Reusable offscreen canvases for fast compositing
const cutoutCanvas = document.createElement('canvas');
const cutoutCtx = cutoutCanvas.getContext('2d', { willReadFrequently: true });
const maskWorkCanvas = document.createElement('canvas');
const maskWorkCtx = maskWorkCanvas.getContext('2d', { willReadFrequently: true });
const featherWorkCanvas = document.createElement('canvas');
const featherWorkCtx = featherWorkCanvas.getContext('2d', { willReadFrequently: true });

// ============================================================================
// DOM References
// ============================================================================

const $ = (id) => document.getElementById(id);

const dom = {
  heroView: $('heroView'),
  studioView: $('studioView'),
  brandHome: $('brandHome'),
  fileInput: $('fileInput'),
  bgImageInput: $('bgImageInput'),
  dropzone: $('dropzone'),
  dropzoneBtn: $('dropzoneBtn'),
  uploadHeaderBtn: $('uploadHeaderBtn'),
  globalDropOverlay: $('globalDropOverlay'),
  modelSelect: $('modelSelect'),
  engineStatusDot: $('engineStatusDot'),
  themeToggleBtn: $('themeToggleBtn'),

  // Hero showcase
  heroShowcaseStage: $('heroShowcaseStage'),
  heroBeforeCanvas: $('heroBeforeCanvas'),
  heroAfterCanvas: $('heroAfterCanvas'),
  heroAfterClip: $('heroAfterClip'),
  heroDivider: $('heroDivider'),
  samplesList: $('samplesList'),

  // Studio canvas & toolbar
  canvasViewport: $('canvasViewport'),
  canvasStage: $('canvasStage'),
  canvasStack: $('canvasStack'),
  compositeCanvas: $('compositeCanvas'),
  originalCompareCanvas: $('originalCompareCanvas'),
  splitOverlay: $('splitOverlay'),
  splitHandle: $('splitHandle'),
  brushCursor: $('brushCursor'),
  brushHintPill: $('brushHintPill'),
  metaDimensions: $('metaDimensions'),
  metaTime: $('metaTime'),

  // Loader
  processingOverlay: $('processingOverlay'),
  processingTitle: $('processingTitle'),
  processingDetail: $('processingDetail'),
  processingBar: $('processingBar'),
  processingPercent: $('processingPercent'),
  processingBackend: $('processingBackend'),

  // Toolbar buttons
  undoBtn: $('undoBtn'),
  redoBtn: $('redoBtn'),
  zoomOutBtn: $('zoomOutBtn'),
  zoomInBtn: $('zoomInBtn'),
  zoomResetBtn: $('zoomResetBtn'),
  checkerToggleBtn: $('checkerToggleBtn'),
  reprocessBtn: $('reprocessBtn'),

  // Batch queue
  batchCount: $('batchCount'),
  batchList: $('batchList'),
  addMoreBtn: $('addMoreBtn'),
  clearQueueBtn: $('clearQueueBtn'),

  // Backdrop controls
  solidColorPanel: $('solidColorPanel'),
  gradientPanel: $('gradientPanel'),
  blurBgPanel: $('blurBgPanel'),
  customPhotoPanel: $('customPhotoPanel'),
  customBgColor: $('customBgColor'),
  customBgHex: $('customBgHex'),
  colorModeSwatch: $('colorModeSwatch'),
  bgBlurSlider: $('bgBlurSlider'),
  bgBlurVal: $('bgBlurVal'),
  chooseBgPhotoBtn: $('chooseBgPhotoBtn'),
  bgPhotoName: $('bgPhotoName'),

  // Refine controls
  resetMaskBtn: $('resetMaskBtn'),
  brushSizeSlider: $('brushSizeSlider'),
  brushSizeVal: $('brushSizeVal'),
  brushSoftnessSlider: $('brushSoftnessSlider'),
  brushSoftnessVal: $('brushSoftnessVal'),
  edgeRefineSlider: $('edgeRefineSlider'),
  edgeRefineVal: $('edgeRefineVal'),
  edgeFeatherSlider: $('edgeFeatherSlider'),
  edgeFeatherVal: $('edgeFeatherVal'),
  dehaloToggle: $('dehaloToggle'),

  // Effects controls
  shadowToggle: $('shadowToggle'),
  shadowControls: $('shadowControls'),
  shadowBlurSlider: $('shadowBlurSlider'),
  shadowBlurVal: $('shadowBlurVal'),
  shadowOpacitySlider: $('shadowOpacitySlider'),
  shadowOpacityVal: $('shadowOpacityVal'),
  shadowOffsetYSlider: $('shadowOffsetYSlider'),
  shadowOffsetYVal: $('shadowOffsetYVal'),
  autoCropToggle: $('autoCropToggle'),
  cropPaddingWrap: $('cropPaddingWrap'),
  cropPaddingSlider: $('cropPaddingSlider'),
  cropPaddingVal: $('cropPaddingVal'),

  // Export
  qualityWrap: $('qualityWrap'),
  qualitySlider: $('qualitySlider'),
  qualityVal: $('qualityVal'),
  downloadBtn: $('downloadBtn'),
  copyBtn: $('copyBtn'),
  toastContainer: $('toastContainer'),
};

// ============================================================================
// Toast Notifications
// ============================================================================

function showToast(message, type = 'info', duration = 3200) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

// ============================================================================
// AI Worker Management
// ============================================================================

function ensureWorker() {
  if (state.worker) return state.worker;

  const worker = new Worker('./ai-worker.js', { type: 'module' });
  worker.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg) return;

    if (msg.type === 'engine-ready') {
      dom.engineStatusDot.classList.remove('loading');
      dom.engineStatusDot.classList.add('ready');
      return;
    }

    const job = state.pendingJobs.get(msg.jobId);
    if (!job) return;

    if (msg.type === 'progress') {
      dom.engineStatusDot.classList.add('loading');
      if (job.itemId === state.activeId) {
        updateProcessingUI(msg.percent, msg.title, msg.detail, msg.backend);
      }
      return;
    }

    if (msg.type === 'result') {
      state.pendingJobs.delete(msg.jobId);
      dom.engineStatusDot.classList.remove('loading');
      dom.engineStatusDot.classList.add('ready');
      job.resolve(msg);
      return;
    }

    if (msg.type === 'error') {
      state.pendingJobs.delete(msg.jobId);
      dom.engineStatusDot.classList.remove('loading');
      job.reject(new Error(msg.message));
    }
  });

  worker.addEventListener('error', (err) => {
    console.error('[SWFM Worker Fatal]', err);
    dom.engineStatusDot.classList.remove('loading');
    for (const [, job] of state.pendingJobs) {
      job.reject(new Error(err.message || 'AI Worker crashed. Ensure the site is served over http:// or https://.'));
    }
    state.pendingJobs.clear();
  });

  state.worker = worker;
  return worker;
}

function updateProcessingUI(percent, title, detail, backend) {
  dom.processingOverlay.classList.remove('hidden');
  if (typeof percent === 'number') {
    const clamped = Math.max(2, Math.min(100, Math.round(percent)));
    dom.processingBar.style.width = `${clamped}%`;
    dom.processingPercent.textContent = `${clamped}%`;
  }
  if (title) dom.processingTitle.textContent = title;
  if (detail) dom.processingDetail.textContent = detail;
  if (backend) dom.processingBackend.textContent = `${backend} Accelerated`;
}

function hideProcessingUI() {
  dom.processingOverlay.classList.add('hidden');
}

function runWorkerSegmentation(item, modelKey) {
  const worker = ensureWorker();
  const jobId = ++state.jobSeq;

  const origCtx = item.originalCanvas.getContext('2d', { willReadFrequently: true });
  const imageData = origCtx.getImageData(0, 0, item.width, item.height);
  const copy = new Uint8ClampedArray(imageData.data);

  return new Promise((resolve, reject) => {
    state.pendingJobs.set(jobId, { itemId: item.id, resolve, reject });
    worker.postMessage(
      {
        type: 'remove-bg',
        jobId,
        modelKey,
        rgbaBuffer: copy.buffer,
        width: item.width,
        height: item.height,
      },
      [copy.buffer]
    );
  });
}

// ============================================================================
// Workspace Item Loading & Processing
// ============================================================================

function getActiveItem() {
  return state.items.find((it) => it.id === state.activeId) || null;
}

async function decodeImageSource(src) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  return img;
}

async function addFilesToWorkspace(files) {
  const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
  if (!imageFiles.length) {
    showToast('Please select valid image files (PNG, JPG, WebP).', 'error');
    return;
  }

  // Switch to Studio View immediately
  dom.heroView.classList.add('hidden');
  dom.studioView.classList.remove('hidden');

  const addedItems = [];
  for (const file of imageFiles) {
    try {
      const objectUrl = URL.createObjectURL(file);
      const img = await decodeImageSource(objectUrl);
      URL.revokeObjectURL(objectUrl);

      const item = createWorkspaceItem(img, file.name);
      state.items.push(item);
      addedItems.push(item);
    } catch (err) {
      console.error('Failed to decode image:', file.name, err);
      showToast(`Could not open "${file.name}"`, 'error');
    }
  }

  if (!addedItems.length) return;

  selectItem(addedItems[0].id);
  renderBatchList();

  // Process newly added items sequentially so memory stays stable
  for (const item of addedItems) {
    await processWorkspaceItem(item);
  }
}

function createWorkspaceItem(img, filename) {
  // Cap extreme resolutions (> 3200px) gracefully while preserving full HD/4K quality
  const MAX_DIM = 3200;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > MAX_DIM || h > MAX_DIM) {
    const scale = MAX_DIM / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }

  const origCanvas = document.createElement('canvas');
  origCanvas.width = w;
  origCanvas.height = h;
  const origCtx = origCanvas.getContext('2d', { willReadFrequently: true });
  origCtx.drawImage(img, 0, 0, w, h);

  // Thumbnail for queue strip
  const thumbCanvas = document.createElement('canvas');
  const tSize = 120;
  thumbCanvas.width = tSize;
  thumbCanvas.height = tSize;
  const tCtx = thumbCanvas.getContext('2d');
  const coverScale = Math.max(tSize / w, tSize / h);
  const sw = w * coverScale;
  const sh = h * coverScale;
  tCtx.drawImage(origCanvas, (tSize - sw) / 2, (tSize - sh) / 2, sw, sh);

  return {
    id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: filename.replace(/\.[^.]+$/, '') || 'image',
    width: w,
    height: h,
    originalCanvas: origCanvas,
    originalRGBA: origCtx.getImageData(0, 0, w, h).data,
    baseMask: null,
    editMask: null,
    undoStack: [],
    redoStack: [],
    status: 'pending', // 'pending' | 'processing' | 'done' | 'error'
    elapsedMs: 0,
    device: '',
    modelLabel: '',
    thumbUrl: thumbCanvas.toDataURL('image/png'),
  };
}

async function processWorkspaceItem(item) {
  if (!item) return;
  item.status = 'processing';
  renderBatchList();

  if (item.id === state.activeId) {
    updateProcessingUI(
      12,
      'Starting AI Background Removal...',
      'Running pre-cached local neural model...',
      'LOCAL CACHE'
    );
    setExportButtonsEnabled(false);
  }

  try {
    const res = await runWorkerSegmentation(item, state.modelKey);
    const mask = new Uint8ClampedArray(res.maskBuffer);

    item.baseMask = new Uint8ClampedArray(mask);
    item.editMask = new Uint8ClampedArray(mask);
    item.undoStack = [];
    item.redoStack = [];
    item.status = 'done';
    item.elapsedMs = res.elapsedMs;
    item.device = res.device;
    item.modelLabel = res.modelLabel;

    // Update thumbnail to show cutout!
    item.thumbUrl = generateCutoutThumb(item);

    renderBatchList();

    if (item.id === state.activeId) {
      hideProcessingUI();
      fitImageToViewport(item);
      renderComposite();
      updateMetaPill(item);
      updateUndoRedoButtons();
      setExportButtonsEnabled(true);
      showToast(`Background removed cleanly in ${(item.elapsedMs / 1000).toFixed(2)}s (${item.device})`, 'success');
    }
  } catch (err) {
    item.status = 'error';
    renderBatchList();
    if (item.id === state.activeId) {
      hideProcessingUI();
      showToast(err.message || 'Background removal failed.', 'error', 5000);
    }
  }
}

function generateCutoutThumb(item) {
  const tSize = 120;
  const c = document.createElement('canvas');
  c.width = tSize;
  c.height = tSize;
  const ctx = c.getContext('2d');

  // Build quick cutout onto temp canvas
  const tmp = document.createElement('canvas');
  tmp.width = item.width;
  tmp.height = item.height;
  const tCtx = tmp.getContext('2d');
  const imgData = tCtx.createImageData(item.width, item.height);
  const src = item.originalRGBA;
  const mask = item.editMask;
  const dst = imgData.data;
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    dst[p] = src[p];
    dst[p + 1] = src[p + 1];
    dst[p + 2] = src[p + 2];
    dst[p + 3] = mask[i];
  }
  tCtx.putImageData(imgData, 0, 0);

  const scale = Math.min(tSize / item.width, tSize / item.height);
  const dw = item.width * scale;
  const dh = item.height * scale;
  ctx.drawImage(tmp, (tSize - dw) / 2, (tSize - dh) / 2, dw, dh);
  return c.toDataURL('image/png');
}

function selectItem(id) {
  state.activeId = id;
  const item = getActiveItem();
  if (!item) return;

  // Size preview canvases
  dom.compositeCanvas.width = item.width;
  dom.compositeCanvas.height = item.height;
  dom.originalCompareCanvas.width = item.width;
  dom.originalCompareCanvas.height = item.height;
  dom.originalCompareCanvas.getContext('2d').drawImage(item.originalCanvas, 0, 0);

  fitImageToViewport(item);
  renderBatchList();
  updateMetaPill(item);
  updateUndoRedoButtons();

  if (item.status === 'done') {
    hideProcessingUI();
    setExportButtonsEnabled(true);
    renderComposite();
  } else if (item.status === 'processing') {
    setExportButtonsEnabled(false);
    // Draw original dimmed behind loader
    dom.compositeCanvas.getContext('2d').drawImage(item.originalCanvas, 0, 0);
    updateProcessingUI(20, 'Processing image...', 'AI neural segmentation in progress...', 'AI ENGINE');
  } else {
    hideProcessingUI();
    setExportButtonsEnabled(false);
    dom.compositeCanvas.getContext('2d').drawImage(item.originalCanvas, 0, 0);
  }
}

function setExportButtonsEnabled(enabled) {
  dom.downloadBtn.disabled = !enabled;
  dom.copyBtn.disabled = !enabled;
}

function updateMetaPill(item) {
  if (!item) return;
  dom.metaDimensions.textContent = `${item.width} × ${item.height} px`;
  if (item.status === 'done') {
    dom.metaTime.textContent = `${(item.elapsedMs / 1000).toFixed(2)}s • ${item.device}`;
  } else if (item.status === 'processing') {
    dom.metaTime.textContent = 'Processing...';
  } else if (item.status === 'error') {
    dom.metaTime.textContent = 'Error';
  } else {
    dom.metaTime.textContent = 'Queued';
  }
}

function renderBatchList() {
  dom.batchCount.textContent = String(state.items.length);
  dom.batchList.innerHTML = '';

  for (const item of state.items) {
    const el = document.createElement('div');
    el.className = `batch-item${item.id === state.activeId ? ' active' : ''}`;
    el.title = `${item.name} (${item.width}×${item.height})`;

    const img = document.createElement('img');
    img.src = item.thumbUrl;
    img.alt = item.name;
    el.appendChild(img);

    const badge = document.createElement('span');
    badge.className = `batch-badge${item.status !== 'done' ? ' pending' : ''}`;
    badge.textContent = item.status === 'done' ? '✓' : '…';
    el.appendChild(badge);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'batch-remove';
    removeBtn.textContent = '×';
    removeBtn.title = 'Remove from workspace';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeItem(item.id);
    });
    el.appendChild(removeBtn);

    el.addEventListener('click', () => selectItem(item.id));
    dom.batchList.appendChild(el);
  }
}

function removeItem(id) {
  const idx = state.items.findIndex((it) => it.id === id);
  if (idx === -1) return;
  state.items.splice(idx, 1);

  if (state.items.length === 0) {
    state.activeId = null;
    dom.studioView.classList.add('hidden');
    dom.heroView.classList.remove('hidden');
    return;
  }

  if (state.activeId === id) {
    const next = state.items[Math.min(idx, state.items.length - 1)];
    selectItem(next.id);
  } else {
    renderBatchList();
  }
}

// ============================================================================
// Core Compositing Engine (Edge Refine, Feather, Anti-Halo, Backdrop, Shadow)
// ============================================================================

/**
 * Builds the refined foreground cutout onto `cutoutCanvas` (full resolution).
 */
function buildRefinedCutout(item) {
  const { width: w, height: h, originalRGBA: src, editMask: rawMask } = item;
  if (!rawMask) return false;

  // Step 1: Compute adjusted alpha mask (edgeRefine + optional feather)
  let finalAlpha = rawMask;
  const refine = state.edgeRefine; // -40..40
  const feather = state.edgeFeather; // 0..6

  if (refine !== 0 || feather > 0) {
    const adjusted = new Uint8ClampedArray(rawMask.length);
    // Smooth S-curve / bias adjustment on alpha matte
    // Positive refine expands foreground slightly; negative tightens/erodes edge halo
    const bias = refine * 2.4;
    const contrast = refine < 0 ? 1 + Math.abs(refine) * 0.025 : 1 + refine * 0.01;

    for (let i = 0; i < rawMask.length; i++) {
      const a = rawMask[i];
      if (a === 0 && refine <= 0) {
        adjusted[i] = 0;
      } else if (a === 255 && refine >= 0) {
        adjusted[i] = 255;
      } else {
        const v = (a - 128) * contrast + 128 + bias;
        adjusted[i] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }

    if (feather > 0) {
      maskWorkCanvas.width = w;
      maskWorkCanvas.height = h;
      const mImg = maskWorkCtx.createImageData(w, h);
      const md = mImg.data;
      for (let i = 0, p = 0; i < adjusted.length; i++, p += 4) {
        md[p] = 255;
        md[p + 1] = 255;
        md[p + 2] = 255;
        md[p + 3] = adjusted[i];
      }
      maskWorkCtx.putImageData(mImg, 0, 0);

      featherWorkCanvas.width = w;
      featherWorkCanvas.height = h;
      featherWorkCtx.clearRect(0, 0, w, h);
      featherWorkCtx.filter = `blur(${feather}px)`;
      featherWorkCtx.drawImage(maskWorkCanvas, 0, 0);
      featherWorkCtx.filter = 'none';

      const blurred = featherWorkCtx.getImageData(0, 0, w, h).data;
      for (let i = 0, p = 3; i < adjusted.length; i++, p += 4) {
        adjusted[i] = blurred[p];
      }
    }

    finalAlpha = adjusted;
  }

  // Step 2: Compose RGBA cutout with optional Anti-Halo foreground color decontamination
  cutoutCanvas.width = w;
  cutoutCanvas.height = h;
  const outImg = cutoutCtx.createImageData(w, h);
  const dst = outImg.data;

  const doDehalo = state.dehalo;

  for (let i = 0, p = 0; i < finalAlpha.length; i++, p += 4) {
    const a = finalAlpha[i];
    if (a === 0) {
      dst[p] = 0;
      dst[p + 1] = 0;
      dst[p + 2] = 0;
      dst[p + 3] = 0;
    } else {
      dst[p] = src[p];
      dst[p + 1] = src[p + 1];
      dst[p + 2] = src[p + 2];
      dst[p + 3] = a;
    }
  }

  // Fast neighborhood foreground-color pull for semi-transparent edge pixels (anti-halo)
  if (doDehalo) {
    const offsets = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const a = finalAlpha[idx];
        // Only treat partial-alpha boundary pixels
        if (a > 6 && a < 235) {
          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let count = 0;
          for (let k = 0; k < 8; k++) {
            const nIdx = idx + offsets[k];
            if (finalAlpha[nIdx] >= 240) {
              const np = nIdx * 4;
              rSum += src[np];
              gSum += src[np + 1];
              bSum += src[np + 2];
              count++;
            }
          }
          if (count > 0) {
            const p = idx * 4;
            // Blend edge color smoothly toward interior foreground color proportional to transparency
            const weight = (1 - a / 255) * 0.72;
            const inv = 1 - weight;
            dst[p] = Math.round(src[p] * inv + (rSum / count) * weight);
            dst[p + 1] = Math.round(src[p + 1] * inv + (gSum / count) * weight);
            dst[p + 2] = Math.round(src[p + 2] * inv + (bSum / count) * weight);
          }
        }
      }
    }
  }

  cutoutCtx.putImageData(outImg, 0, 0);
  return true;
}

/**
 * Renders the full composite (background + drop shadow + foreground cutout)
 * onto any target canvas context.
 */
function renderSceneToContext(ctx, item, forceOpaqueBg = false) {
  const w = item.width;
  const h = item.height;
  ctx.clearRect(0, 0, w, h);

  // 1. Background Layer
  if (state.bgMode === 'color') {
    ctx.fillStyle = state.bgColor;
    ctx.fillRect(0, 0, w, h);
  } else if (state.bgMode === 'gradient') {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, state.bgGradient[0]);
    grad.addColorStop(1, state.bgGradient[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (state.bgMode === 'blur') {
    ctx.save();
    // Slight overscan so blur edges never vignette inward
    const pad = Math.ceil(state.bgBlur * 2);
    ctx.filter = `blur(${state.bgBlur}px)`;
    ctx.drawImage(item.originalCanvas, -pad, -pad, w + pad * 2, h + pad * 2);
    ctx.filter = 'none';
    ctx.restore();
  } else if (state.bgMode === 'image' && state.bgImage) {
    const bg = state.bgImage;
    const scale = Math.max(w / bg.width, h / bg.height);
    const dw = bg.width * scale;
    const dh = bg.height * scale;
    ctx.drawImage(bg, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } else if (forceOpaqueBg) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
  }

  // 2. Foreground Cutout (+ Optional Studio Drop Shadow)
  ctx.save();
  if (state.shadowEnabled) {
    const alpha = (state.shadowOpacity / 100).toFixed(2);
    ctx.shadowColor = `rgba(15, 23, 42, ${alpha})`;
    ctx.shadowBlur = state.shadowBlur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = state.shadowOffsetY;
  }
  ctx.drawImage(cutoutCanvas, 0, 0);
  ctx.restore();
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderComposite();
  });
}

function renderComposite() {
  const item = getActiveItem();
  if (!item) return;

  const ctx = dom.compositeCanvas.getContext('2d');

  if (state.viewMode === 'original' || !item.editMask) {
    ctx.clearRect(0, 0, item.width, item.height);
    ctx.drawImage(item.originalCanvas, 0, 0);
    updateSplitVisibility();
    return;
  }

  buildRefinedCutout(item);
  renderSceneToContext(ctx, item, false);
  updateSplitVisibility();
}

function updateSplitVisibility() {
  const showSplit = state.viewMode === 'split' && getActiveItem()?.status === 'done';
  dom.splitOverlay.classList.toggle('hidden', !showSplit);
  dom.splitHandle.classList.toggle('hidden', !showSplit);
  if (showSplit) {
    applySplitPosition(state.splitRatio);
  }
}

function applySplitPosition(ratio) {
  state.splitRatio = Math.max(0.02, Math.min(0.98, ratio));
  const pct = (state.splitRatio * 100).toFixed(2);
  dom.splitOverlay.style.clipPath = `inset(0 ${(100 - state.splitRatio * 100).toFixed(2)}% 0 0)`;
  dom.splitHandle.style.left = `${pct}%`;
}

// ============================================================================
// Viewport Fit, Zoom & Pan
// ============================================================================

function fitImageToViewport(item) {
  if (!item) return;
  const vp = dom.canvasViewport.getBoundingClientRect();
  const availW = Math.max(200, vp.width - 56);
  const availH = Math.max(200, vp.height - 64);
  const displayScale = Math.min(availW / item.width, availH / item.height, 1);

  const cssW = Math.max(120, Math.round(item.width * displayScale));
  const cssH = Math.max(120, Math.round(item.height * displayScale));

  dom.compositeCanvas.style.width = `${cssW}px`;
  dom.compositeCanvas.style.height = `${cssH}px`;
  dom.originalCompareCanvas.style.width = `${cssW}px`;
  dom.originalCompareCanvas.style.height = `${cssH}px`;

  state.zoom = 1;
  state.panX = 0;
  state.panY = 0;
  applyCanvasTransform();
}

function applyCanvasTransform() {
  dom.canvasStage.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
  dom.zoomResetBtn.textContent = `${Math.round(state.zoom * 100)}%`;
}

function setZoom(nextZoom) {
  state.zoom = Math.max(0.35, Math.min(4.0, nextZoom));
  if (state.zoom <= 1) {
    state.panX = 0;
    state.panY = 0;
  }
  applyCanvasTransform();
}

// ============================================================================
// Manual Erase / Restore Brush & Undo/Redo
// ============================================================================

function pushUndoSnapshot(item) {
  if (!item || !item.editMask) return;
  item.undoStack.push(new Uint8ClampedArray(item.editMask));
  if (item.undoStack.length > MAX_UNDO_STEPS) {
    item.undoStack.shift();
  }
  item.redoStack = [];
  updateUndoRedoButtons();
}

function performUndo() {
  const item = getActiveItem();
  if (!item || !item.undoStack.length) return;
  item.redoStack.push(new Uint8ClampedArray(item.editMask));
  item.editMask = item.undoStack.pop();
  renderComposite();
  updateUndoRedoButtons();
}

function performRedo() {
  const item = getActiveItem();
  if (!item || !item.redoStack.length) return;
  item.undoStack.push(new Uint8ClampedArray(item.editMask));
  item.editMask = item.redoStack.pop();
  renderComposite();
  updateUndoRedoButtons();
}

function updateUndoRedoButtons() {
  const item = getActiveItem();
  dom.undoBtn.disabled = !(item && item.undoStack.length > 0);
  dom.redoBtn.disabled = !(item && item.redoStack.length > 0);
}

/**
 * Applies a soft circular brush dab directly onto item.editMask in image coordinates.
 */
function paintMaskDab(item, cx, cy, radiusImgPx, mode) {
  const w = item.width;
  const h = item.height;
  const mask = item.editMask;
  const softness = state.brushSoftness / 100; // 0..1
  const innerR = radiusImgPx * (1 - softness * 0.85);
  const rCeil = Math.ceil(radiusImgPx);

  const minX = Math.max(0, Math.floor(cx - rCeil));
  const maxX = Math.min(w - 1, Math.ceil(cx + rCeil));
  const minY = Math.max(0, Math.floor(cy - rCeil));
  const maxY = Math.min(h - 1, Math.ceil(cy + rCeil));

  const targetVal = mode === 'restore' ? 255 : 0;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    const row = y * w;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dist = Math.hypot(dx, dy);
      if (dist > radiusImgPx) continue;

      let strength = 1;
      if (dist > innerR && radiusImgPx > innerR) {
        const t = (dist - innerR) / (radiusImgPx - innerR);
        strength = 1 - t * t * (3 - 2 * t); // smoothstep falloff
      }

      const idx = row + x;
      const cur = mask[idx];
      if (mode === 'erase') {
        const next = Math.round(cur * (1 - strength));
        if (next < cur) mask[idx] = next;
      } else {
        const next = Math.round(cur + (targetVal - cur) * strength);
        if (next > cur) mask[idx] = next;
      }
    }
  }
}

function paintMaskStroke(item, x0, y0, x1, y1, radiusImgPx, mode) {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const step = Math.max(1.5, radiusImgPx * 0.28);
  const steps = Math.max(1, Math.ceil(dist / step));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    paintMaskDab(item, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radiusImgPx, mode);
  }
}

function clientToImageCoords(clientX, clientY) {
  const item = getActiveItem();
  if (!item) return null;
  const rect = dom.compositeCanvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;

  const x = ((clientX - rect.left) / rect.width) * item.width;
  const y = ((clientY - rect.top) / rect.height) * item.height;
  const scaleToImg = item.width / rect.width;
  return { x, y, scaleToImg };
}

function updateBrushCursorUI(clientX, clientY) {
  const activeBrush = state.brushMode !== 'none' && !state.spacePressed && state.viewMode !== 'original';
  if (!activeBrush || !getActiveItem()) {
    dom.brushCursor.classList.add('hidden');
    return;
  }
  const sizePx = Math.max(8, state.brushSize);
  dom.brushCursor.style.width = `${sizePx}px`;
  dom.brushCursor.style.height = `${sizePx}px`;
  dom.brushCursor.style.left = `${clientX}px`;
  dom.brushCursor.style.top = `${clientY}px`;
  dom.brushCursor.classList.remove('hidden', 'erase', 'restore');
  dom.brushCursor.classList.add(state.brushMode);
}

// ============================================================================
// Export & Clipboard Copy (Full Resolution + Auto-Crop)
// ============================================================================

function buildExportCanvas() {
  const item = getActiveItem();
  if (!item || !item.editMask) return null;

  buildRefinedCutout(item);

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = item.width;
  fullCanvas.height = item.height;
  const fullCtx = fullCanvas.getContext('2d');

  const isJpeg = state.exportFormat === 'jpeg';
  renderSceneToContext(fullCtx, item, isJpeg);

  if (!state.autoCrop) {
    return fullCanvas;
  }

  // Compute tight bounding box of visible subject in cutoutCanvas
  const cutoutData = cutoutCtx.getImageData(0, 0, item.width, item.height).data;
  let minX = item.width;
  let minY = item.height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < item.height; y++) {
    const row = y * item.width;
    for (let x = 0; x < item.width; x++) {
      if (cutoutData[(row + x) * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) return fullCanvas;

  const pad = state.cropPadding;
  const shadowExtra = state.shadowEnabled ? Math.ceil(state.shadowBlur + Math.abs(state.shadowOffsetY)) : 0;
  const totalPad = pad + shadowExtra;

  const sx = Math.max(0, minX - totalPad);
  const sy = Math.max(0, minY - totalPad);
  const ex = Math.min(item.width, maxX + 1 + totalPad);
  const ey = Math.min(item.height, maxY + 1 + totalPad);
  const cw = Math.max(1, ex - sx);
  const ch = Math.max(1, ey - sy);

  const cropped = document.createElement('canvas');
  cropped.width = cw;
  cropped.height = ch;
  cropped.getContext('2d').drawImage(fullCanvas, sx, sy, cw, ch, 0, 0, cw, ch);
  return cropped;
}

function downloadExport() {
  const item = getActiveItem();
  const canvas = buildExportCanvas();
  if (!item || !canvas) return;

  const mimeMap = { png: 'image/png', webp: 'image/webp', jpeg: 'image/jpeg' };
  const extMap = { png: 'png', webp: 'webp', jpeg: 'jpg' };
  const mime = mimeMap[state.exportFormat] || 'image/png';
  const ext = extMap[state.exportFormat] || 'png';
  const quality = state.exportQuality / 100;

  canvas.toBlob(
    (blob) => {
      if (!blob) {
        showToast('Failed to export image.', 'error');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${item.name}-swfm-nobg.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      const kb = (blob.size / 1024).toFixed(0);
      showToast(`Downloaded ${canvas.width}×${canvas.height}px ${ext.toUpperCase()} (${kb} KB)`, 'success');
    },
    mime,
    quality
  );
}

async function copyResultToClipboard() {
  const canvas = buildExportCanvas();
  if (!canvas) return;

  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob || !navigator.clipboard || !window.ClipboardItem) {
      throw new Error('Clipboard image copy is not supported in this browser.');
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    showToast('Copied transparent PNG to clipboard!', 'success');
  } catch (err) {
    showToast(err.message || 'Could not copy image to clipboard.', 'error');
  }
}

// ============================================================================
// Hero Live Showcase & Built-in Sample Generator
// ============================================================================

function drawHeroShowcase() {
  const w = 640;
  const h = 480;
  dom.heroBeforeCanvas.width = w;
  dom.heroBeforeCanvas.height = h;
  dom.heroAfterCanvas.width = w;
  dom.heroAfterCanvas.height = h;

  const bCtx = dom.heroBeforeCanvas.getContext('2d');
  const aCtx = dom.heroAfterCanvas.getContext('2d');

  // Rich studio background on Before canvas
  const bgGrad = bCtx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, '#0f2d5c');
  bgGrad.addColorStop(0.55, '#1e40af');
  bgGrad.addColorStop(1, '#0ea5e9');
  bCtx.fillStyle = bgGrad;
  bCtx.fillRect(0, 0, w, h);

  // Decorative studio bokeh circles on Before canvas
  const bokeh = [
    { x: 110, y: 110, r: 85, a: 0.14 },
    { x: 520, y: 95, r: 70, a: 0.16 },
    { x: 480, y: 360, r: 110, a: 0.12 },
    { x: 95, y: 390, r: 65, a: 0.12 },
  ];
  for (const c of bokeh) {
    const g = bCtx.createRadialGradient(c.x, c.y, 4, c.x, c.y, c.r);
    g.addColorStop(0, `rgba(255,255,255,${c.a})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    bCtx.fillStyle = g;
    bCtx.beginPath();
    bCtx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Studio table surface on Before canvas
  bCtx.fillStyle = 'rgba(15, 23, 42, 0.35)';
  bCtx.fillRect(0, 358, w, 122);
  bCtx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  bCtx.fillRect(0, 358, w, 2);

  // Draw crisp 3D-styled studio headphones subject onto BOTH canvases
  const drawHeadphones = (ctx) => {
    ctx.save();
    ctx.translate(w / 2, h / 2 + 12);

    // Subtle ground shadow only on Before
    // Headband outer arc
    ctx.lineWidth = 28;
    ctx.lineCap = 'round';
    const bandGrad = ctx.createLinearGradient(-130, -160, 130, 0);
    bandGrad.addColorStop(0, '#0f172a');
    bandGrad.addColorStop(0.5, '#334155');
    bandGrad.addColorStop(1, '#0f172a');
    ctx.strokeStyle = bandGrad;
    ctx.beginPath();
    ctx.arc(0, -10, 124, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();

    // Inner metallic highlight
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, -10, 111, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    // Metallic yokes
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-132, -24, 14, 54);
    ctx.fillRect(118, -24, 14, 54);

    // Left Ear Cup
    const cupGradL = ctx.createLinearGradient(-155, 0, -85, 115);
    cupGradL.addColorStop(0, '#1e293b');
    cupGradL.addColorStop(0.5, '#0f172a');
    cupGradL.addColorStop(1, '#334155');
    ctx.fillStyle = cupGradL;
    roundRect(ctx, -148, 12, 54, 116, 26);
    ctx.fill();

    // Left Cushion
    ctx.fillStyle = '#020617';
    roundRect(ctx, -106, 18, 28, 104, 14);
    ctx.fill();

    // Right Ear Cup
    const cupGradR = ctx.createLinearGradient(85, 0, 155, 115);
    cupGradR.addColorStop(0, '#334155');
    cupGradR.addColorStop(0.5, '#0f172a');
    cupGradR.addColorStop(1, '#1e293b');
    ctx.fillStyle = cupGradR;
    roundRect(ctx, 94, 12, 54, 116, 26);
    ctx.fill();

    // Right Cushion
    ctx.fillStyle = '#020617';
    roundRect(ctx, 78, 18, 28, 104, 14);
    ctx.fill();

    // Glowing accent rings on ear cups
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 3.5;
    roundRect(ctx, -138, 32, 26, 76, 13);
    ctx.stroke();
    roundRect(ctx, 112, 32, 26, 76, 13);
    ctx.stroke();

    // Specular highlights
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, -142, 22, 8, 52, 4);
    ctx.fill();
    roundRect(ctx, 134, 22, 8, 52, 4);
    ctx.fill();

    ctx.restore();
  };

  drawHeadphones(bCtx);
  drawHeadphones(aCtx);

  // Interactive hover/drag on Hero showcase
  let dragging = false;
  const updateHeroSlider = (clientX) => {
    const rect = dom.heroShowcaseStage.getBoundingClientRect();
    const ratio = Math.max(0.06, Math.min(0.94, (clientX - rect.left) / rect.width));
    const pct = (ratio * 100).toFixed(2);
    dom.heroAfterClip.style.clipPath = `inset(0 0 0 ${pct}%)`;
    dom.heroDivider.style.left = `${pct}%`;
  };

  dom.heroShowcaseStage.addEventListener('pointerdown', (e) => {
    dragging = true;
    dom.heroShowcaseStage.setPointerCapture(e.pointerId);
    updateHeroSlider(e.clientX);
  });
  dom.heroShowcaseStage.addEventListener('pointermove', (e) => {
    if (dragging) updateHeroSlider(e.clientX);
  });
  dom.heroShowcaseStage.addEventListener('pointerup', () => { dragging = false; });
  dom.heroShowcaseStage.addEventListener('pointercancel', () => { dragging = false; });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Loads one of the quick-try sample images (uses reliable CORS-enabled studio photos,
 * with a clean procedural studio fallback if network blocks the sample host).
 */
const SAMPLE_URLS = {
  portrait: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=900&q=85',
  product: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=85',
  car: 'https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&w=900&q=85',
  badge: null, // Generated cleanly on canvas
};

async function loadSample(sampleKey) {
  dom.heroView.classList.add('hidden');
  dom.studioView.classList.remove('hidden');

  let img = null;
  const remoteUrl = SAMPLE_URLS[sampleKey];

  if (remoteUrl) {
    try {
      const resp = await fetch(remoteUrl, { mode: 'cors' });
      if (resp.ok) {
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        img = await decodeImageSource(objUrl);
        URL.revokeObjectURL(objUrl);
      }
    } catch (_) {
      img = null;
    }
  }

  if (!img) {
    // High-contrast studio graphic fallback (always works offline/CORS-free)
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = 800;
    fallbackCanvas.height = 600;
    const ctx = fallbackCanvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 800, 600);
    bg.addColorStop(0, '#0f2d5c');
    bg.addColorStop(1, '#0ea5e9');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 800, 600);

    // Draw a crisp studio trophy/shield emblem in the center
    ctx.save();
    ctx.translate(400, 300);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.moveTo(0, -175);
    ctx.lineTo(145, -110);
    ctx.lineTo(125, 65);
    ctx.quadraticCurveTo(80, 155, 0, 190);
    ctx.quadraticCurveTo(-80, 155, -125, 65);
    ctx.lineTo(-145, -110);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.moveTo(0, -145);
    ctx.lineTo(116, -92);
    ctx.lineTo(100, 52);
    ctx.quadraticCurveTo(64, 126, 0, 156);
    ctx.quadraticCurveTo(-64, 126, -100, 52);
    ctx.lineTo(-116, -92);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 66px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SWFM', 0, -6);
    ctx.font = '700 22px Inter, Arial, sans-serif';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('STUDIO HD', 0, 52);
    ctx.restore();

    img = await decodeImageSource(fallbackCanvas.toDataURL('image/png'));
  }

  const item = createWorkspaceItem(img, `sample-${sampleKey}`);
  state.items.push(item);
  selectItem(item.id);
  renderBatchList();
  await processWorkspaceItem(item);
}

// ============================================================================
// UI Event Bindings
// ============================================================================

function bindEvents() {
  // Theme toggle
  dom.themeToggleBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('swfm-theme', next);
  });
  const savedTheme = localStorage.getItem('swfm-theme');
  if (savedTheme === 'dark' || savedTheme === 'light') {
    document.documentElement.setAttribute('data-theme', savedTheme);
  }

  // Brand Home click
  dom.brandHome.addEventListener('click', (e) => {
    e.preventDefault();
    if (state.items.length === 0) return;
    const isHeroHidden = dom.heroView.classList.contains('hidden');
    if (isHeroHidden) {
      dom.studioView.classList.add('hidden');
      dom.heroView.classList.remove('hidden');
    } else {
      dom.heroView.classList.add('hidden');
      dom.studioView.classList.remove('hidden');
    }
  });

  // Model selector
  dom.modelSelect.addEventListener('change', () => {
    state.modelKey = dom.modelSelect.value;
    const labels = {
      ben2: 'Ultra SOTA (BEN2 Matting)',
      rmbg: 'Studio HD (BRIA RMBG-1.4)',
      modnet: 'Fast Lite (MODNet)',
    };
    showToast(`Switched to ${labels[state.modelKey] || state.modelKey}`, 'info');
  });

  // File upload triggers
  const triggerUpload = () => dom.fileInput.click();
  dom.uploadHeaderBtn.addEventListener('click', triggerUpload);
  dom.addMoreBtn.addEventListener('click', triggerUpload);
  dom.dropzoneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerUpload();
  });
  dom.dropzone.addEventListener('click', triggerUpload);
  dom.dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerUpload();
    }
  });

  dom.fileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) {
      addFilesToWorkspace(e.target.files);
      e.target.value = '';
    }
  });

  // Global drag & drop
  let dragCounter = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragCounter++;
    dom.globalDropOverlay.classList.add('visible');
    dom.dropzone.classList.add('drag-active');
  });
  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) {
      dom.globalDropOverlay.classList.remove('visible');
      dom.dropzone.classList.remove('drag-active');
    }
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragCounter = 0;
    dom.globalDropOverlay.classList.remove('visible');
    dom.dropzone.classList.remove('drag-active');
    if (e.dataTransfer?.files?.length) {
      addFilesToWorkspace(e.dataTransfer.files);
    }
  });

  // Clipboard paste (Ctrl+V)
  window.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault();
      addFilesToWorkspace(files);
    }
  });

  // Sample buttons
  dom.samplesList.addEventListener('click', (e) => {
    const btn = e.target.closest('.sample-chip');
    if (!btn) return;
    loadSample(btn.dataset.sample);
  });

  // Clear queue
  dom.clearQueueBtn.addEventListener('click', () => {
    state.items = [];
    state.activeId = null;
    dom.studioView.classList.add('hidden');
    dom.heroView.classList.remove('hidden');
  });

  // View mode segmented control (Result / Split / Original)
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.viewMode = btn.dataset.view;
      renderComposite();
    });
  });

  // Toolbar actions
  dom.undoBtn.addEventListener('click', performUndo);
  dom.redoBtn.addEventListener('click', performRedo);
  dom.zoomInBtn.addEventListener('click', () => setZoom(state.zoom + 0.25));
  dom.zoomOutBtn.addEventListener('click', () => setZoom(state.zoom - 0.25));
  dom.zoomResetBtn.addEventListener('click', () => {
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    applyCanvasTransform();
  });
  dom.checkerToggleBtn.addEventListener('click', () => {
    state.checkerDark = !state.checkerDark;
    dom.canvasViewport.classList.toggle('checker-dark', state.checkerDark);
    dom.canvasViewport.classList.toggle('checker-light', !state.checkerDark);
  });
  dom.reprocessBtn.addEventListener('click', () => {
    const item = getActiveItem();
    if (item && item.status !== 'processing') {
      processWorkspaceItem(item);
    }
  });

  // Inspector tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      document.querySelectorAll('.tab-pane').forEach((p) => {
        p.classList.toggle('active', p.id === `pane-${target}`);
      });
    });
  });

  // Background Mode buttons
  const updateBgSubpanels = () => {
    dom.solidColorPanel.classList.toggle('hidden', state.bgMode !== 'color');
    dom.gradientPanel.classList.toggle('hidden', state.bgMode !== 'gradient');
    dom.blurBgPanel.classList.toggle('hidden', state.bgMode !== 'blur');
    dom.customPhotoPanel.classList.toggle('hidden', state.bgMode !== 'image');
  };

  document.querySelectorAll('.bg-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.bg-mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.bgMode = btn.dataset.bgMode;
      updateBgSubpanels();
      if (state.bgMode === 'image' && !state.bgImage) {
        dom.bgImageInput.click();
      }
      scheduleRender();
    });
  });

  // Solid color swatches & picker
  document.querySelectorAll('.color-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      document.querySelectorAll('.color-dot').forEach((d) => d.classList.remove('active'));
      dot.classList.add('active');
      state.bgColor = dot.dataset.color;
      dom.customBgColor.value = state.bgColor;
      dom.customBgHex.textContent = state.bgColor.toUpperCase();
      dom.colorModeSwatch.style.background = state.bgColor;
      scheduleRender();
    });
  });

  dom.customBgColor.addEventListener('input', (e) => {
    state.bgColor = e.target.value;
    dom.customBgHex.textContent = state.bgColor.toUpperCase();
    dom.colorModeSwatch.style.background = state.bgColor;
    document.querySelectorAll('.color-dot').forEach((d) => d.classList.remove('active'));
    scheduleRender();
  });

  // Gradient presets
  document.querySelectorAll('.grad-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      document.querySelectorAll('.grad-dot').forEach((d) => d.classList.remove('active'));
      dot.classList.add('active');
      state.bgGradient = dot.dataset.grad.split(',');
      scheduleRender();
    });
  });

  // Blur BG slider
  dom.bgBlurSlider.addEventListener('input', (e) => {
    state.bgBlur = Number(e.target.value);
    dom.bgBlurVal.textContent = `${state.bgBlur}px`;
    scheduleRender();
  });

  // Custom BG photo upload
  dom.chooseBgPhotoBtn.addEventListener('click', () => dom.bgImageInput.click());
  dom.bgImageInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = URL.createObjectURL(file);
      const img = await decodeImageSource(url);
      URL.revokeObjectURL(url);
      state.bgImage = img;
      dom.bgPhotoName.textContent = `Loaded: ${file.name} (${img.width}×${img.height})`;
      state.bgMode = 'image';
      updateBgSubpanels();
      scheduleRender();
    } catch (_) {
      showToast('Could not load background photo.', 'error');
    }
    e.target.value = '';
  });

  // Brush mode buttons
  document.querySelectorAll('.brush-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.brush-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.brushMode = btn.dataset.brush;
      const brushing = state.brushMode !== 'none';
      dom.brushHintPill.classList.toggle('hidden', !brushing);
      dom.canvasViewport.style.cursor = brushing ? 'none' : 'grab';
      if (!brushing) dom.brushCursor.classList.add('hidden');
      if (brushing && state.viewMode === 'original') {
        document.querySelector('.seg-btn[data-view="result"]').click();
      }
    });
  });

  dom.resetMaskBtn.addEventListener('click', () => {
    const item = getActiveItem();
    if (!item || !item.baseMask) return;
    pushUndoSnapshot(item);
    item.editMask = new Uint8ClampedArray(item.baseMask);
    state.edgeRefine = 0;
    state.edgeFeather = 0;
    dom.edgeRefineSlider.value = '0';
    dom.edgeRefineVal.textContent = '0';
    dom.edgeFeatherSlider.value = '0';
    dom.edgeFeatherVal.textContent = '0 px';
    renderComposite();
    showToast('Mask reset to original AI cutout.', 'info');
  });

  // Refine sliders
  dom.brushSizeSlider.addEventListener('input', (e) => {
    state.brushSize = Number(e.target.value);
    dom.brushSizeVal.textContent = `${state.brushSize} px`;
  });
  dom.brushSoftnessSlider.addEventListener('input', (e) => {
    state.brushSoftness = Number(e.target.value);
    dom.brushSoftnessVal.textContent = `${state.brushSoftness}%`;
  });
  dom.edgeRefineSlider.addEventListener('input', (e) => {
    state.edgeRefine = Number(e.target.value);
    dom.edgeRefineVal.textContent = state.edgeRefine > 0 ? `+${state.edgeRefine}` : String(state.edgeRefine);
    scheduleRender();
  });
  dom.edgeFeatherSlider.addEventListener('input', (e) => {
    state.edgeFeather = Number(e.target.value);
    dom.edgeFeatherVal.textContent = `${state.edgeFeather} px`;
    scheduleRender();
  });
  dom.dehaloToggle.addEventListener('change', (e) => {
    state.dehalo = e.target.checked;
    scheduleRender();
  });

  // Shadow & Auto-crop controls
  dom.shadowToggle.addEventListener('change', (e) => {
    state.shadowEnabled = e.target.checked;
    dom.shadowControls.classList.toggle('hidden', !state.shadowEnabled);
    scheduleRender();
  });
  dom.shadowBlurSlider.addEventListener('input', (e) => {
    state.shadowBlur = Number(e.target.value);
    dom.shadowBlurVal.textContent = `${state.shadowBlur} px`;
    scheduleRender();
  });
  dom.shadowOpacitySlider.addEventListener('input', (e) => {
    state.shadowOpacity = Number(e.target.value);
    dom.shadowOpacityVal.textContent = `${state.shadowOpacity}%`;
    scheduleRender();
  });
  dom.shadowOffsetYSlider.addEventListener('input', (e) => {
    state.shadowOffsetY = Number(e.target.value);
    dom.shadowOffsetYVal.textContent = `${state.shadowOffsetY} px`;
    scheduleRender();
  });
  dom.autoCropToggle.addEventListener('change', (e) => {
    state.autoCrop = e.target.checked;
    dom.cropPaddingWrap.classList.toggle('hidden', !state.autoCrop);
  });
  dom.cropPaddingSlider.addEventListener('input', (e) => {
    state.cropPadding = Number(e.target.value);
    dom.cropPaddingVal.textContent = `${state.cropPadding} px`;
  });

  // Export format buttons
  document.querySelectorAll('.fmt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.fmt-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.exportFormat = btn.dataset.format;
      const showQuality = state.exportFormat !== 'png';
      dom.qualityWrap.classList.toggle('hidden', !showQuality);
      const label = state.exportFormat === 'jpeg' ? 'JPG' : state.exportFormat.toUpperCase();
      dom.downloadBtn.querySelector('span').textContent = `Download HD ${label}`;
    });
  });

  dom.qualitySlider.addEventListener('input', (e) => {
    state.exportQuality = Number(e.target.value);
    dom.qualityVal.textContent = `${state.exportQuality}%`;
  });

  dom.downloadBtn.addEventListener('click', downloadExport);
  dom.copyBtn.addEventListener('click', copyResultToClipboard);

  // Split handle dragging
  let draggingSplit = false;
  dom.splitHandle.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    draggingSplit = true;
    dom.splitHandle.setPointerCapture(e.pointerId);
  });
  dom.splitHandle.addEventListener('pointermove', (e) => {
    if (!draggingSplit) return;
    const rect = dom.canvasStack.getBoundingClientRect();
    applySplitPosition((e.clientX - rect.left) / rect.width);
  });
  dom.splitHandle.addEventListener('pointerup', () => { draggingSplit = false; });
  dom.splitHandle.addEventListener('pointercancel', () => { draggingSplit = false; });

  // Canvas Viewport pointer interactions (Brush painting & Panning)
  let isPainting = false;
  let isPanning = false;
  let lastPaintPt = null;
  let panStart = null;

  dom.canvasViewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#splitHandle') || e.target.closest('#processingOverlay')) return;
    const item = getActiveItem();
    if (!item || item.status !== 'done') return;

    const shouldPan = state.brushMode === 'none' || state.spacePressed || e.button === 1;
    if (shouldPan) {
      isPanning = true;
      panStart = { x: e.clientX - state.panX, y: e.clientY - state.panY };
      dom.canvasViewport.setPointerCapture(e.pointerId);
      dom.canvasViewport.style.cursor = 'grabbing';
      return;
    }

    if (state.viewMode === 'original') return;

    const pt = clientToImageCoords(e.clientX, e.clientY);
    if (!pt) return;

    pushUndoSnapshot(item);
    isPainting = true;
    lastPaintPt = pt;
    dom.canvasViewport.setPointerCapture(e.pointerId);

    const radiusImgPx = (state.brushSize / 2) * pt.scaleToImg;
    paintMaskDab(item, pt.x, pt.y, radiusImgPx, state.brushMode);
    scheduleRender();
  });

  dom.canvasViewport.addEventListener('pointermove', (e) => {
    updateBrushCursorUI(e.clientX, e.clientY);

    if (isPanning && panStart) {
      state.panX = e.clientX - panStart.x;
      state.panY = e.clientY - panStart.y;
      applyCanvasTransform();
      return;
    }

    if (isPainting) {
      const item = getActiveItem();
      const pt = clientToImageCoords(e.clientX, e.clientY);
      if (!item || !pt || !lastPaintPt) return;
      const radiusImgPx = (state.brushSize / 2) * pt.scaleToImg;
      paintMaskStroke(item, lastPaintPt.x, lastPaintPt.y, pt.x, pt.y, radiusImgPx, state.brushMode);
      lastPaintPt = pt;
      scheduleRender();
    }
  });

  const endPointer = () => {
    if (isPainting) {
      const item = getActiveItem();
      if (item && item.status === 'done') {
        item.thumbUrl = generateCutoutThumb(item);
        renderBatchList();
      }
    }
    isPainting = false;
    isPanning = false;
    lastPaintPt = null;
    panStart = null;
    dom.canvasViewport.style.cursor = state.brushMode !== 'none' && !state.spacePressed ? 'none' : 'grab';
  };

  dom.canvasViewport.addEventListener('pointerup', endPointer);
  dom.canvasViewport.addEventListener('pointercancel', endPointer);
  dom.canvasViewport.addEventListener('pointerleave', () => {
    dom.brushCursor.classList.add('hidden');
  });

  // Mouse wheel zoom inside viewport
  dom.canvasViewport.addEventListener(
    'wheel',
    (e) => {
      if (!getActiveItem()) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.14 : -0.14;
      setZoom(state.zoom + delta);
    },
    { passive: false }
  );

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;

    if (e.code === 'Space') {
      if (!state.spacePressed && getActiveItem()) {
        e.preventDefault();
        state.spacePressed = true;
        dom.brushCursor.classList.add('hidden');
        dom.canvasViewport.style.cursor = 'grab';
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) performRedo();
      else performUndo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      performRedo();
    } else if (e.key === '[') {
      state.brushSize = Math.max(4, state.brushSize - 6);
      dom.brushSizeSlider.value = String(state.brushSize);
      dom.brushSizeVal.textContent = `${state.brushSize} px`;
    } else if (e.key === ']') {
      state.brushSize = Math.min(140, state.brushSize + 6);
      dom.brushSizeSlider.value = String(state.brushSize);
      dom.brushSizeVal.textContent = `${state.brushSize} px`;
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      state.spacePressed = false;
      dom.canvasViewport.style.cursor = state.brushMode !== 'none' ? 'none' : 'grab';
    }
  });

  // Re-fit canvas cleanly on window resize
  window.addEventListener('resize', () => {
    const item = getActiveItem();
    if (item) fitImageToViewport(item);
  });
}

// ============================================================================
// Initialize Application
// ============================================================================

drawHeroShowcase();
bindEvents();

// Pre-warm the locally cached AI model silently in the background right away
setTimeout(() => {
  try {
    dom.engineStatusDot.classList.add('loading');
    const worker = ensureWorker();
    worker.postMessage({ type: 'preload', modelKey: state.modelKey });
  } catch (_) {
    // Will initialize on first image upload
  }
}, 350);
