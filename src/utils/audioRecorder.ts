export interface WavRecorderHandle {
  stop: () => Promise<{
    blob: Blob;
    durationSec: number;
    peakLevel: number;
    speechDetected: boolean;
  }>;
  cancel: () => void;
}

function downsampleTo8k(input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 8000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetRate;
  const newLength = Math.round(input.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const avg = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, avg));
    result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function encodeWavFromInt16(samples: Int16Array, sampleRate: number): Blob {
  const byteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + byteLength);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + byteLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, byteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(offset, samples[i], true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export async function startWavVoiceRecorder(options?: {
  noSpeechTimeoutMs?: number;
  trailingSilenceMs?: number;
  maxDurationMs?: number;
  onLevel?: (level01: number) => void;
  onSpeechDetected?: () => void;
  onNoSpeechTimeout?: () => void;
  onAutoSilenceStop?: () => void;
}): Promise<WavRecorderHandle> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Microphone API is unavailable in this browser.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
      channelCount: 1,
    },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  const audioCtx = new AudioCtx();
  if (audioCtx.state === "suspended") {
    await audioCtx.resume();
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const highPass = audioCtx.createBiquadFilter();
  highPass.type = "highpass";
  highPass.frequency.value = 140;
  const lowPass = audioCtx.createBiquadFilter();
  lowPass.type = "lowpass";
  lowPass.frequency.value = 3800;

  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let peakLevel = 0;
  const startedAt = Date.now();
  let stopped = false;

  const noSpeechTimeoutMs = options?.noSpeechTimeoutMs ?? 3000;
  const trailingSilenceMs = options?.trailingSilenceMs ?? 750;
  const maxDurationMs = options?.maxDurationMs ?? 12000;

  let speechDetected = false;
  let speechFrames = 0;
  let ambientFloor = 0.008;
  let ambientSamples = 0;
  let lastSpeechTime = Date.now();
  let autoTriggered = false;

  // Hard 3-second no-speech timer (guaranteed even if onaudioprocess throttles)
  const noSpeechTimer = window.setTimeout(() => {
    if (!stopped && !speechDetected && !autoTriggered) {
      autoTriggered = true;
      cleanup();
      options?.onNoSpeechTimeout?.();
    }
  }, noSpeechTimeoutMs);

  const maxTimer = window.setTimeout(() => {
    if (!stopped && !autoTriggered) {
      autoTriggered = true;
      if (speechDetected) {
        options?.onAutoSilenceStop?.();
      } else {
        cleanup();
        options?.onNoSpeechTimeout?.();
      }
    }
  }, maxDurationMs);

  const levelData = new Float32Array(analyser.fftSize);
  const levelInterval = window.setInterval(() => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(levelData);
    let sumSq = 0;
    for (let i = 0; i < levelData.length; i++) {
      const v = levelData[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / levelData.length);
    options?.onLevel?.(Math.min(1, rms * 10));
  }, 70);

  processor.onaudioprocess = (event) => {
    if (stopped) return;
    const channelData = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(channelData.length);
    copy.set(channelData);
    chunks.push(copy);

    let sumSq = 0;
    for (let i = 0; i < channelData.length; i++) {
      const v = channelData[i];
      sumSq += v * v;
      const abs = Math.abs(v);
      if (abs > peakLevel) peakLevel = abs;
    }
    const rms = Math.sqrt(sumSq / channelData.length);
    const now = Date.now();

    // Measure shop ambient noise floor in first 220ms so side chatter is ignored
    if (now - startedAt < 220) {
      ambientFloor =
        (ambientFloor * ambientSamples + rms) / (ambientSamples + 1);
      ambientSamples++;
      return;
    }

    // Near-field gate: ignore quiet side/background voices
    const threshold = Math.max(0.014, Math.min(0.06, ambientFloor * 2.8));

    if (rms > threshold) {
      speechFrames++;
      lastSpeechTime = now;
      if (!speechDetected && speechFrames >= 2) {
        speechDetected = true;
        window.clearTimeout(noSpeechTimer);
        options?.onSpeechDetected?.();
      }
    } else {
      if (!speechDetected) {
        speechFrames = 0;
      }
      if (
        speechDetected &&
        !autoTriggered &&
        now - lastSpeechTime > trailingSilenceMs &&
        now - startedAt > 550
      ) {
        autoTriggered = true;
        options?.onAutoSilenceStop?.();
      }
    }
  };

  source.connect(highPass);
  highPass.connect(lowPass);
  lowPass.connect(analyser);
  analyser.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  function cleanup() {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(noSpeechTimer);
    window.clearTimeout(maxTimer);
    window.clearInterval(levelInterval);
    try {
      processor.disconnect();
      analyser.disconnect();
      lowPass.disconnect();
      highPass.disconnect();
      source.disconnect();
      silentGain.disconnect();
    } catch {
      // ignore
    }
    stream.getTracks().forEach((tr) => tr.stop());
    if (audioCtx.state !== "closed") {
      audioCtx.close().catch(() => {});
    }
  }

  return {
    stop: async () => {
      const durationSec = (Date.now() - startedAt) / 1000;
      const sampleRate = audioCtx.sampleRate || 44100;
      cleanup();

      const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLength);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }

      const pcm16 = downsampleTo8k(merged, sampleRate);
      const blob = encodeWavFromInt16(pcm16, 8000);
      return { blob, durationSec, peakLevel, speechDetected };
    },
    cancel: () => {
      cleanup();
    },
  };
}
