/**
 * SWFM BG Remover — Dedicated Neural Segmentation Web Worker
 * Loads 100% locally pre-cached AI models & runtime from ./models/ and ./vendor/:
 *   1. BEN2-ONNX (Ultra Pro 2025 SOTA Confidence-Guided Matting, fp16)
 *   2. BRIA RMBG-1.4 (Studio HD, q8)
 *   3. Xenova MODNet (Fast Lite, q8)
 */

import {
  env,
  pipeline,
  AutoModel,
  AutoProcessor,
  RawImage,
} from './vendor/transformers/transformers.min.js';

// Point Transformers.js directly to our locally pre-cached models & WASM binaries
const BASE_URL = new URL('./', self.location.href).href;
env.allowLocalModels = true;
env.localModelPath = `${BASE_URL}models/`;
env.allowRemoteModels = true;
env.useBrowserCache = true;

if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
  env.backends.onnx.wasm.proxy = false;
  env.backends.onnx.wasm.wasmPaths = `${BASE_URL}vendor/transformers/`;
}

const MODEL_SPECS = {
  ben2: {
    id: 'onnx-community/BEN2-ONNX',
    label: 'BEN2 Ultra SOTA Matting',
    mode: 'pipeline',
    bundledLocally: true,
    preferredDtypes: ['fp16'],
    preferWebGPU: true,
  },
  rmbg: {
    id: 'briaai/RMBG-1.4',
    label: 'BRIA RMBG-1.4 Studio HD',
    mode: 'automodel',
    bundledLocally: true,
    modelOptions: {
      config: { model_type: 'custom' },
    },
    processorOptions: {
      config: {
        do_normalize: true,
        do_pad: false,
        do_rescale: true,
        do_resize: true,
        image_mean: [0.5, 0.5, 0.5],
        feature_extractor_type: 'ImageFeatureExtractor',
        image_std: [1, 1, 1],
        resample: 2,
        rescale_factor: 0.00392156862745098,
        size: { width: 1024, height: 1024 },
      },
    },
    preferredDtypes: ['q8'],
    preferWebGPU: false,
  },
  modnet: {
    id: 'Xenova/modnet',
    label: 'MODNet Fast Lite',
    mode: 'automodel',
    bundledLocally: true,
    modelOptions: {},
    processorOptions: {},
    preferredDtypes: ['q8'],
    preferWebGPU: false,
  },
};

const loadedEngines = new Map();
const loadingPromises = new Map();

async function detectBestDevice() {
  try {
    if (typeof navigator !== 'undefined' && navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch (_) {
    // Ignore and fall back to WASM
  }
  return 'wasm';
}

function makeProgressCallback(jobId, specLabel, isLocal) {
  const fileProgress = new Map();
  let lastEmit = 0;

  return (info) => {
    if (!info || !jobId) return;
    if (info.status === 'progress' && info.file) {
      const loaded = Number(info.loaded || 0);
      const total = Number(info.total || 0);
      if (total > 0) {
        fileProgress.set(info.file, { loaded, total });
      }
      const now = performance.now();
      if (now - lastEmit < 80) return;
      lastEmit = now;

      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of fileProgress.values()) {
        sumLoaded += entry.loaded;
        sumTotal += entry.total;
      }
      const pct = sumTotal > 0 ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100)) : Math.round(info.progress || 0);
      const mbLoaded = (sumLoaded / (1024 * 1024)).toFixed(1);
      const mbTotal = (sumTotal / (1024 * 1024)).toFixed(1);

      self.postMessage({
        type: 'progress',
        jobId,
        stage: 'download',
        percent: Math.max(8, Math.round(pct * 0.78)),
        title: `Loading ${specLabel}...`,
        detail: isLocal
          ? `Loading pre-cached local model (${mbLoaded} / ${mbTotal} MB)...`
          : `Downloading model weights (${mbLoaded} / ${mbTotal} MB)...`,
      });
    } else if (info.status === 'ready') {
      self.postMessage({
        type: 'progress',
        jobId,
        stage: 'ready',
        percent: 82,
        title: 'AI Engine Ready',
        detail: 'Analyzing foreground subject & fine edges...',
      });
    }
  };
}

async function loadEngineInternal(modelKey, jobId) {
  const spec = MODEL_SPECS[modelKey] || MODEL_SPECS.ben2;
  const gpuDevice = await detectBestDevice();

  const deviceCandidates = spec.preferWebGPU && gpuDevice === 'webgpu'
    ? ['webgpu', 'wasm']
    : (gpuDevice === 'webgpu' ? ['wasm', 'webgpu'] : ['wasm']);

  const progress_callback = makeProgressCallback(jobId, spec.label, spec.bundledLocally);

  if (jobId) {
    self.postMessage({
      type: 'progress',
      jobId,
      stage: 'init',
      percent: 10,
      title: `Initializing ${spec.label}...`,
      detail: 'Loading pre-cached local AI model from disk...',
      backend: deviceCandidates[0].toUpperCase(),
    });
  }

  let activeDevice = 'wasm';
  let activeDtype = spec.preferredDtypes[0] || 'default';
  let lastError = null;
  const localModes = spec.bundledLocally ? [true, false] : [false];

  // Path A: Native Transformers.js background-removal pipeline (BEN2-ONNX)
  if (spec.mode === 'pipeline') {
    let pipe = null;

    for (const localOnly of localModes) {
      for (const device of deviceCandidates) {
        for (const dtype of spec.preferredDtypes) {
          try {
            pipe = await pipeline('background-removal', spec.id, {
              device,
              dtype,
              local_files_only: localOnly,
              progress_callback,
            });
            activeDevice = device;
            activeDtype = dtype;
            break;
          } catch (err) {
            lastError = err;
            console.warn(
              `[SWFM AI] Pipeline attempt (${spec.id}, localOnly=${localOnly}, ${device}/${dtype}) skipped:`,
              err?.message || err
            );
          }
        }
        if (pipe) break;
      }
      if (pipe) break;
    }

    if (!pipe) {
      throw new Error(`Unable to load ${spec.label}: ${lastError?.message || 'Runtime error'}`);
    }

    const engine = {
      mode: 'pipeline',
      pipe,
      device: activeDevice,
      dtype: activeDtype,
      label: spec.label,
      cachedLocally: spec.bundledLocally,
    };
    loadedEngines.set(modelKey, engine);

    self.postMessage({
      type: 'engine-ready',
      modelKey,
      device: activeDevice.toUpperCase(),
      dtype: activeDtype,
      cachedLocally: spec.bundledLocally,
    });
    return engine;
  }

  // Path B: Direct AutoModel + AutoProcessor (BRIA RMBG-1.4, MODNet)
  let model = null;
  for (const localOnly of localModes) {
    for (const device of deviceCandidates) {
      const dtypesToTry = localOnly
        ? spec.preferredDtypes
        : [...spec.preferredDtypes, 'fp16', 'fp32', undefined];

      for (const dtype of dtypesToTry) {
        try {
          const opts = {
            ...spec.modelOptions,
            device,
            local_files_only: localOnly,
            progress_callback,
          };
          if (dtype) opts.dtype = dtype;

          model = await AutoModel.from_pretrained(spec.id, opts);
          activeDevice = device;
          activeDtype = dtype || 'default';
          break;
        } catch (err) {
          lastError = err;
          console.warn(
            `[SWFM AI] Model attempt (${spec.id}, localOnly=${localOnly}, ${device}/${dtype || 'default'}) skipped:`,
            err?.message || err
          );
        }
      }
      if (model) break;
    }
    if (model) break;
  }

  if (!model) {
    throw new Error(`Unable to load AI model (${spec.id}): ${lastError?.message || 'Runtime error'}`);
  }

  let processor;
  try {
    processor = await AutoProcessor.from_pretrained(spec.id, {
      ...spec.processorOptions,
      local_files_only: spec.bundledLocally,
      progress_callback,
    });
  } catch (_) {
    processor = await AutoProcessor.from_pretrained(spec.id, {
      ...spec.processorOptions,
      local_files_only: false,
      progress_callback,
    });
  }

  const engine = {
    mode: 'automodel',
    model,
    processor,
    device: activeDevice,
    dtype: activeDtype,
    label: spec.label,
    cachedLocally: spec.bundledLocally,
  };
  loadedEngines.set(modelKey, engine);

  self.postMessage({
    type: 'engine-ready',
    modelKey,
    device: activeDevice.toUpperCase(),
    dtype: activeDtype,
    cachedLocally: spec.bundledLocally,
  });

  return engine;
}

async function getEngine(modelKey, jobId) {
  if (loadedEngines.has(modelKey)) {
    return loadedEngines.get(modelKey);
  }
  if (loadingPromises.has(modelKey)) {
    return loadingPromises.get(modelKey);
  }

  const promise = loadEngineInternal(modelKey, jobId).finally(() => {
    loadingPromises.delete(modelKey);
  });
  loadingPromises.set(modelKey, promise);
  return promise;
}

/**
 * Normalize raw AutoModel output tensor into a clean Uint8ClampedArray alpha mask
 * resized accurately to the original image dimensions.
 */
async function extractAlphaMask(outputObj, targetWidth, targetHeight) {
  let tensor = outputObj?.output || outputObj?.alphas || outputObj?.logits || Object.values(outputObj)[0];
  if (!tensor) {
    throw new Error('Model did not return a valid segmentation mask tensor.');
  }

  if (tensor.dims && tensor.dims.length === 4) {
    tensor = tensor[0];
  }

  const rawData = tensor.data;
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < rawData.length; i++) {
    const v = rawData[i];
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  let scaledTensor;
  if (minVal >= -0.01 && maxVal <= 1.01) {
    scaledTensor = tensor.mul(255).to('uint8');
  } else {
    const span = maxVal - minVal || 1;
    const dims = tensor.dims;
    const h = dims[dims.length - 2];
    const w = dims[dims.length - 1];
    const normalized = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) {
      normalized[i] = Math.max(0, Math.min(255, Math.round(((rawData[i] - minVal) / span) * 255)));
    }
    const rawMaskImg = new RawImage(normalized, w, h, 1);
    const resized = await rawMaskImg.resize(targetWidth, targetHeight);
    return new Uint8ClampedArray(resized.data);
  }

  const maskImage = await RawImage.fromTensor(scaledTensor);
  const resizedMask = await maskImage.resize(targetWidth, targetHeight);

  const totalPixels = targetWidth * targetHeight;
  if (resizedMask.channels === 1 && resizedMask.data.length === totalPixels) {
    return new Uint8ClampedArray(resizedMask.data);
  }

  const alpha = new Uint8ClampedArray(totalPixels);
  const stride = resizedMask.channels || 1;
  for (let i = 0; i < totalPixels; i++) {
    alpha[i] = resizedMask.data[i * stride];
  }
  return alpha;
}

self.addEventListener('message', async (event) => {
  const msg = event.data;
  if (!msg) return;

  // Silent background pre-warm of local cached model on page open
  if (msg.type === 'preload') {
    const modelKey = msg.modelKey || 'ben2';
    try {
      await getEngine(modelKey, null);
    } catch (err) {
      console.warn('[SWFM AI] Preload skipped:', err?.message || err);
    }
    return;
  }

  if (msg.type !== 'remove-bg') return;

  const { jobId, modelKey = 'ben2', rgbaBuffer, width, height } = msg;
  const t0 = performance.now();

  try {
    const engine = await getEngine(modelKey, jobId);

    self.postMessage({
      type: 'progress',
      jobId,
      stage: 'segment',
      percent: 84,
      title: 'Removing Background...',
      detail: `Running ${engine.label} (${engine.device.toUpperCase()}) on ${width}×${height}px image...`,
      backend: engine.device.toUpperCase(),
    });

    const rgba = new Uint8ClampedArray(rgbaBuffer);
    const rgb = new Uint8ClampedArray(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
      rgb[j] = rgba[i];
      rgb[j + 1] = rgba[i + 1];
      rgb[j + 2] = rgba[i + 2];
    }

    const rawImage = new RawImage(rgb, width, height, 3);
    let alphaMask;

    if (engine.mode === 'pipeline') {
      self.postMessage({
        type: 'progress',
        jobId,
        stage: 'inference',
        percent: 90,
        title: 'Refining Hair & Micro-Edges...',
        detail: `Confidence-guided matting via ${engine.label} (${engine.device.toUpperCase()})...`,
        backend: engine.device.toUpperCase(),
      });

      const results = await engine.pipe([rawImage]);
      let outImg = Array.isArray(results) ? results[0] : results;
      if (outImg.width !== width || outImg.height !== height) {
        outImg = await outImg.resize(width, height);
      }

      const totalPixels = width * height;
      alphaMask = new Uint8ClampedArray(totalPixels);
      if (outImg.channels === 4) {
        for (let i = 0, p = 3; i < totalPixels; i++, p += 4) {
          alphaMask[i] = outImg.data[p];
        }
      } else {
        const stride = outImg.channels || 1;
        for (let i = 0; i < totalPixels; i++) {
          alphaMask[i] = outImg.data[i * stride];
        }
      }
    } else {
      const { pixel_values } = await engine.processor(rawImage);

      self.postMessage({
        type: 'progress',
        jobId,
        stage: 'inference',
        percent: 91,
        title: 'Refining Subject Edges...',
        detail: 'Computing high-resolution foreground alpha matte...',
        backend: engine.device.toUpperCase(),
      });

      const inputName = engine.model.sessions?.model?.inputNames?.[0] || 'input';
      const output = await engine.model({ [inputName]: pixel_values });
      alphaMask = await extractAlphaMask(output, width, height);
    }

    const elapsedMs = Math.round(performance.now() - t0);

    self.postMessage(
      {
        type: 'result',
        jobId,
        width,
        height,
        maskBuffer: alphaMask.buffer,
        elapsedMs,
        device: engine.device.toUpperCase(),
        modelLabel: engine.label,
      },
      [alphaMask.buffer]
    );
  } catch (err) {
    console.error('[SWFM AI Worker Error]', err);
    self.postMessage({
      type: 'error',
      jobId,
      message: err?.message || 'Unexpected error during AI background removal.',
    });
  }
});
