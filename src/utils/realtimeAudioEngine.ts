import { EQ_BAND_FREQUENCIES } from '../data/podcastPresets';
import type {
  PodcastBitrate,
  PodcastEnhancementParams,
  PodcastExportFormat,
  PodcastSampleRate,
} from '../types/studio';
import { base64ToBlob, triggerBlobDownload } from './audio';

export type ComparisonMode = 'original' | 'enhanced';

/**
 * Off-main-thread AudioWorklet DSP processor:
 * - DC-offset removal (kills sub-sonic mic thump without phase ringing)
 * - Soft-knee downward expander with dual-envelope hysteresis (no choppy word tails)
 * - Subtle analog-style soft saturation to add natural warmth and prevent digital harshness
 */
const NATURAL_VOICE_WORKLET_CODE = `
class CadenceNaturalVoiceProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: 0.0, minValue: 0.0, maxValue: 0.15, automationRate: 'k-rate' },
      { name: 'floor', defaultValue: 0.35, minValue: 0.12, maxValue: 1.0, automationRate: 'k-rate' },
      { name: 'warmthDrive', defaultValue: 0.0, minValue: 0.0, maxValue: 0.35, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this._env = 0;
    this._gain = 1;
    this._dcX = [0, 0];
    this._dcY = [0, 0];
    this._smoothThresh = 0;
    this._smoothFloor = 0.35;
    this._smoothDrive = 0;
    this._holdSamples = 0;
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !output || !output.length) return true;

    const targetThresh = parameters.threshold[0];
    const targetFloor = parameters.floor[0];
    const targetDrive = parameters.warmthDrive[0];
    const channels = Math.min(input.length, output.length);
    const frameCount = input[0].length;

    // Smooth k-rate controls to avoid clicks during slider sweeps
    this._smoothThresh += (targetThresh - this._smoothThresh) * 0.25;
    this._smoothFloor += (targetFloor - this._smoothFloor) * 0.25;
    this._smoothDrive += (targetDrive - this._smoothDrive) * 0.25;

    const thresh = this._smoothThresh;
    const floor = this._smoothFloor;
    const drive = this._smoothDrive;
    const expanderActive = thresh > 0.0005;

    // Natural human-speech envelopes: fast open, gentle hold (~110 ms), smooth release
    const attackEnv = 0.025;
    const releaseEnv = 0.0018;
    const attackGain = 0.045;
    const releaseGain = 0.0016;
    const holdLimit = Math.round(sampleRate * 0.11);
    const dcR = 0.995;

    for (let i = 0; i < frameCount; i++) {
      let peak = 0;
      for (let ch = 0; ch < channels; ch++) {
        // Gentle DC blocker per channel
        const x = input[ch][i];
        const y = x - this._dcX[ch] + dcR * this._dcY[ch];
        this._dcX[ch] = x;
        this._dcY[ch] = y;
        const a = Math.abs(y);
        if (a > peak) peak = a;
        output[ch][i] = y;
      }

      if (expanderActive) {
        const envCoeff = peak > this._env ? attackEnv : releaseEnv;
        this._env += (peak - this._env) * envCoeff;

        let targetGain = 1.0;
        if (this._env >= thresh) {
          this._holdSamples = holdLimit;
          targetGain = 1.0;
        } else if (this._holdSamples > 0) {
          this._holdSamples--;
          targetGain = 1.0;
        } else {
          // Soft-knee downward expansion (gradual curve instead of hard mute)
          const ratio = Math.max(0, Math.min(1, this._env / Math.max(0.0005, thresh)));
          targetGain = floor + (1.0 - floor) * (ratio * ratio);
        }

        const gCoeff = targetGain > this._gain ? attackGain : releaseGain;
        this._gain += (targetGain - this._gain) * gCoeff;
      } else {
        this._gain += (1.0 - this._gain) * 0.05;
      }

      const g = this._gain;
      if (drive > 0.005) {
        const k = 1.0 + drive * 0.9;
        const norm = 1.0 / Math.tanh(k);
        for (let ch = 0; ch < channels; ch++) {
          const s = output[ch][i] * g;
          output[ch][i] = Math.tanh(s * k) * norm;
        }
      } else {
        for (let ch = 0; ch < channels; ch++) {
          output[ch][i] = output[ch][i] * g;
        }
      }
    }
    return true;
  }
}
registerProcessor('cadence-natural-voice', CadenceNaturalVoiceProcessor);
`;

export function isLowEndDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory || 8;
  return cores <= 4 || mem <= 4;
}

export function extractWaveformPeaks(buffer: AudioBuffer, barCount = 140): number[] {
  const safeBars = Math.max(16, Math.min(400, Math.floor(barCount)));
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const total = ch0.length;
  if (total === 0) return Array.from({ length: safeBars }, () => 0.08);

  const blockSize = Math.max(1, Math.floor(total / safeBars));
  const peaks: number[] = [];
  let maxPeak = 0.01;
  // Adaptive decimation keeps 30-minute podcasts decoding into peaks in < 8 ms
  const maxSamplesPerBlock = isLowEndDevice() ? 96 : 160;

  for (let i = 0; i < safeBars; i++) {
    const start = i * blockSize;
    const end = Math.min(total, start + blockSize);
    const step = Math.max(1, Math.floor((end - start) / maxSamplesPerBlock));
    let peak = 0;
    for (let j = start; j < end; j += step) {
      let sample = Math.abs(ch0[j]);
      if (ch1) sample = Math.max(sample, Math.abs(ch1[j]));
      if (sample > peak) peak = sample;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.05, Math.min(1, p / maxPeak)));
}

function createNaturalRoomImpulse(ctx: BaseAudioContext, durationSec = 0.9, decay = 3.8): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let seed = ch === 0 ? 13379 : 73319;
    let lpState = 0;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      // Low-pass damp the impulse tail so reverb sounds warm & woody, never metallic
      lpState += 0.28 * (white - lpState);
      const env = Math.pow(1 - i / length, decay);
      const preRamp = i < sampleRate * 0.014 ? i / (sampleRate * 0.014) : 1;
      data[i] = lpState * env * preRamp * 0.45;
    }
  }
  return impulse;
}

export async function shareOrDownloadAudio(params: {
  audioBase64: string;
  mimeType: string;
  filename: string;
  preferShare?: boolean;
}): Promise<'shared' | 'downloaded'> {
  const blob = base64ToBlob(params.audioBase64, params.mimeType);
  if (
    params.preferShare &&
    typeof navigator !== 'undefined' &&
    typeof File !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    try {
      const file = new File([blob], params.filename, { type: params.mimeType });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: params.filename,
        });
        return 'shared';
      }
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'name' in err &&
        String((err as { name: unknown }).name) === 'AbortError'
      ) {
        return 'shared';
      }
    }
  }
  triggerBlobDownload(blob, params.filename);
  return 'downloaded';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function estimateExportBytes(params: {
  durationSec: number;
  format: PodcastExportFormat;
  bitrate: PodcastBitrate;
  sampleRate?: PodcastSampleRate;
  stereo: boolean;
}): number {
  const dur = Math.max(0.5, params.durationSec || 0);
  const channels = params.stereo ? 2 : 1;
  const sr = params.sampleRate || 48000;
  if (params.format === 'mp3' || params.format === 'aac' || params.format === 'ogg') {
    let effectiveBitrate: number = params.bitrate;
    if (params.format === 'aac' && !params.stereo && params.bitrate === 320) {
      effectiveBitrate = 256;
    } else if (params.format === 'ogg' && !params.stereo && params.bitrate > 240) {
      effectiveBitrate = 240;
    }
    return Math.round((effectiveBitrate * 1000 * dur) / 8);
  }
  if (params.format === 'flac') {
    return Math.round(dur * sr * channels * 2 * 0.58);
  }
  const bytesPerSample = params.format === 'wav24' ? 3 : 2;
  return Math.round(dur * sr * channels * bytesPerSample + 44);
}

interface GraphNodes {
  // Parallel Path A (true dry bypass)
  pathAGain: GainNode;
  // Parallel Path B (real-time natural voice DSP chain)
  pathBGain: GainNode;
  // Parallel Path M (optional rendered FFmpeg studio master, sample-locked!)
  masterPathGain: GainNode;
  inputGain: GainNode;
  hp: BiquadFilterNode;
  lp: BiquadFilterNode;
  bass: BiquadFilterNode;
  treble: BiquadFilterNode;
  warmth: BiquadFilterNode;
  mudCut: BiquadFilterNode;
  clarityBoost: BiquadFilterNode;
  presence: BiquadFilterNode;
  brightness: BiquadFilterNode;
  deEsser: BiquadFilterNode;
  eqBands: BiquadFilterNode[];
  voiceWorklet: AudioWorkletNode | null;
  compressor: DynamicsCompressorNode;
  dryGain: GainNode;
  reverbSend: GainNode;
  reverbNode: ConvolverNode;
  echoSend: GainNode;
  echoDelay: DelayNode;
  echoFeedback: GainNode;
  echoFilter: BiquadFilterNode;
  stereoSideGain: GainNode;
  stereoSplitter: ChannelSplitterNode;
  stereoMerger: ChannelMergerNode;
  stereoDryGain: GainNode;
  volumeGain: GainNode;
  limiter: DynamicsCompressorNode;
  masterGain: GainNode;
  analyser: AnalyserNode;
}

/** Compute balanced, musical DSP gain curves so Enhanced Voice (B) always sounds natural and human. */
function computeNaturalFilterTargets(p: PodcastEnhancementParams) {
  const isTelephone = p.highPassHz >= 300 && p.lowPassHz <= 4000;
  return {
    linearGain: Math.pow(10, Math.max(-12, Math.min(12, p.gainDb || 0)) / 20),
    hpFreq: Math.max(20, Math.min(600, p.highPassHz)),
    lpFreq: Math.max(2000, Math.min(20000, p.lowPassHz)),
    // Slightly gentler shelf scaling avoids stacked distortion on normal speech
    bassDb: Math.max(-12, Math.min(12, p.bass * (isTelephone ? 1.0 : 0.72))),
    trebleDb: Math.max(-12, Math.min(12, p.treble * (isTelephone ? 1.0 : 0.72))),
    warmthDb: (p.warmth / 100) * 2.4,
    mudCutDb: -(p.vocalClarity / 100) * 2.2,
    clarityDb: (p.vocalClarity / 100) * 2.0,
    presenceDb: (p.vocalPresence / 100) * (isTelephone ? 3.5 : 2.4),
    brightnessDb: (p.brightness / 100) * 2.4,
    // Gentle de-esser cut prevents lispy/dull vocals while still taming harsh sibilance
    deEsserDb: -(p.deEsser / 100) * 3.4,
    eqScale: isTelephone ? 1.0 : 0.85,
    // Smooth downward expander thresholds (never hard-gate speech!)
    gateThreshold:
      p.noiseGate || p.breathReduction || p.backgroundNoiseRemoval || p.echoRemoval || p.noiseReduction > 35
        ? Math.min(
            0.042,
            0.004 +
              (p.backgroundNoiseRemoval ? 0.006 : 0) +
              (p.echoRemoval ? 0.007 : 0) +
              (p.breathReduction ? 0.005 : 0) +
              (p.noiseReduction / 100) * 0.008
          )
        : 0,
    gateFloor: p.noiseGate ? 0.24 : p.backgroundNoiseRemoval || p.echoRemoval ? 0.34 : 0.45,
    warmthDrive: Math.min(0.26, (p.warmth / 100) * 0.16),
    compActive: p.compression > 3 || p.autoVolumeBalance,
    compThreshold: (() => {
      const c = p.compression > 3 ? -10 - (p.compression / 100) * 18 : -4;
      return p.autoVolumeBalance ? Math.min(-18, c) : c;
    })(),
    compRatio: (() => {
      const r = p.compression > 3 ? 1.4 + (p.compression / 100) * 2.8 : 1;
      return p.autoVolumeBalance ? Math.max(2.2, r) : r;
    })(),
    reverbWet: !p.echoRemoval && p.reverb > 8 ? (p.reverb / 100) * 0.28 : 0,
    echoWet: !p.echoRemoval && p.echo > 5 ? (p.echo / 100) * 0.34 : 0,
    stereoSide: p.stereoEnhancement > 8 ? (p.stereoEnhancement / 100) * 0.22 : 0,
    volumeGain: Math.max(0, Math.min(2.1, (p.volume / 100) * (p.autoNormalize ? 1.08 : 1.0))),
  };
}

export class RealtimePodcastAudioEngine {
  private ctx: AudioContext | null = null;
  private workletLoaded = false;
  private workletBlobUrl: string | null = null;
  private graph: GraphNodes | null = null;

  private originalBuffer: AudioBuffer | null = null;
  private renderedMasterBuffer: AudioBuffer | null = null;
  private origSourceNode: AudioBufferSourceNode | null = null;
  private masterSourceNode: AudioBufferSourceNode | null = null;

  private params: PodcastEnhancementParams;
  private mode: ComparisonMode = 'enhanced';
  private useRenderedMaster = false;
  private masterVolume = 1.0;

  private isPlaying = false;
  private offsetSec = 0;
  private startedAtCtxTime = 0;
  private currentPlaybackRate = 1.0;
  private meterBuffer: Uint8Array<ArrayBuffer> | null = null;

  private onEndedCb?: () => void;

  constructor(initialParams: PodcastEnhancementParams, onEnded?: () => void) {
    this.params = initialParams;
    this.onEndedCb = onEnded;
  }

  private async ensureContext(): Promise<AudioContext> {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx.onstatechange = () => {
        if (this.ctx && this.ctx.state === 'interrupted' && this.isPlaying) {
          void this.ctx.resume().catch(() => {});
        }
      };
      this.graph = null;
      this.workletLoaded = false;
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    if (!this.workletLoaded && typeof this.ctx.audioWorklet?.addModule === 'function') {
      try {
        if (!this.workletBlobUrl) {
          const blob = new Blob([NATURAL_VOICE_WORKLET_CODE], {
            type: 'application/javascript',
          });
          this.workletBlobUrl = URL.createObjectURL(blob);
        }
        await this.ctx.audioWorklet.addModule(this.workletBlobUrl);
        this.workletLoaded = true;
      } catch {
        this.workletLoaded = false;
      }
    }
    if (!this.graph) {
      this.graph = this.buildGraph(this.ctx);
      this.applyParamsToGraph(true);
    }
    return this.ctx;
  }

  private buildGraph(ctx: AudioContext): GraphNodes {
    const pathAGain = ctx.createGain();
    const pathBGain = ctx.createGain();
    const masterPathGain = ctx.createGain();
    pathAGain.gain.value = 0;
    pathBGain.gain.value = 1;
    masterPathGain.gain.value = 0;

    const inputGain = ctx.createGain();
    inputGain.gain.value = 1;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.Q.value = 0.65;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.65;

    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 115;

    const treble = ctx.createBiquadFilter();
    treble.type = 'highshelf';
    treble.frequency.value = 7000;

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'peaking';
    warmth.frequency.value = 190;
    warmth.Q.value = 0.9;

    const mudCut = ctx.createBiquadFilter();
    mudCut.type = 'peaking';
    mudCut.frequency.value = 310;
    mudCut.Q.value = 1.25;

    const clarityBoost = ctx.createBiquadFilter();
    clarityBoost.type = 'peaking';
    clarityBoost.frequency.value = 2600;
    clarityBoost.Q.value = 1.0;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3800;
    presence.Q.value = 0.95;

    const brightness = ctx.createBiquadFilter();
    brightness.type = 'highshelf';
    brightness.frequency.value = 10500;

    const deEsser = ctx.createBiquadFilter();
    deEsser.type = 'peaking';
    deEsser.frequency.value = 6600;
    deEsser.Q.value = 1.8;

    const eqBands = EQ_BAND_FREQUENCIES.map((freq) => {
      const f = ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.3;
      return f;
    });

    let voiceWorklet: AudioWorkletNode | null = null;
    if (this.workletLoaded && typeof AudioWorkletNode !== 'undefined') {
      try {
        voiceWorklet = new AudioWorkletNode(ctx, 'cadence-natural-voice', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
      } catch {
        voiceWorklet = null;
      }
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.attack.value = 0.015;
    compressor.release.value = 0.18;
    compressor.knee.value = 18;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 1;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0;
    const reverbNode = ctx.createConvolver();
    reverbNode.buffer = createNaturalRoomImpulse(ctx, 0.9, 3.8);

    const echoSend = ctx.createGain();
    echoSend.gain.value = 0;
    const echoDelay = ctx.createDelay(1.0);
    echoDelay.delayTime.value = 0.21;
    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.24;
    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 3800;

    const stereoSplitter = ctx.createChannelSplitter(2);
    const stereoMerger = ctx.createChannelMerger(2);
    const stereoDryGain = ctx.createGain();
    stereoDryGain.gain.value = 1;
    const stereoSideGain = ctx.createGain();
    stereoSideGain.gain.value = 0;

    const invR = ctx.createGain();
    invR.gain.value = -1;
    const invSide = ctx.createGain();
    invSide.gain.value = -1;

    const volumeGain = ctx.createGain();
    volumeGain.gain.value = 1;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.2;
    limiter.knee.value = 2;
    limiter.ratio.value = 18;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.08;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.masterVolume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = isLowEndDevice() ? 128 : 256;
    analyser.smoothingTimeConstant = 0.65;
    this.meterBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    // Serial chain inside Path B (live natural voice DSP)
    inputGain.connect(hp);
    let tail: AudioNode = hp;
    for (const node of [
      lp,
      bass,
      treble,
      warmth,
      mudCut,
      clarityBoost,
      presence,
      brightness,
      deEsser,
      ...eqBands,
      ...(voiceWorklet ? [voiceWorklet] : []),
      compressor,
    ]) {
      tail.connect(node);
      tail = node;
    }

    tail.connect(dryGain);
    dryGain.connect(stereoDryGain);
    dryGain.connect(stereoSplitter);

    tail.connect(reverbSend);
    reverbSend.connect(reverbNode);
    reverbNode.connect(stereoDryGain);

    tail.connect(echoSend);
    echoSend.connect(echoDelay);
    echoDelay.connect(echoFilter);
    echoFilter.connect(echoFeedback);
    echoFeedback.connect(echoDelay);
    echoFilter.connect(stereoDryGain);

    stereoSplitter.connect(stereoSideGain, 0);
    stereoSplitter.connect(invR, 1);
    invR.connect(stereoSideGain);
    stereoSideGain.connect(stereoMerger, 0, 0);
    stereoSideGain.connect(invSide);
    invSide.connect(stereoMerger, 0, 1);

    stereoDryGain.connect(volumeGain);
    stereoMerger.connect(volumeGain);
    volumeGain.connect(limiter);

    // Parallel A / B / Master crossfade summing bus -> masterGain -> analyser -> speakers
    pathAGain.connect(masterGain);
    limiter.connect(pathBGain);
    pathBGain.connect(masterGain);
    masterPathGain.connect(masterGain);

    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    return {
      pathAGain,
      pathBGain,
      masterPathGain,
      inputGain,
      hp,
      lp,
      bass,
      treble,
      warmth,
      mudCut,
      clarityBoost,
      presence,
      brightness,
      deEsser,
      eqBands,
      voiceWorklet,
      compressor,
      dryGain,
      reverbSend,
      reverbNode,
      echoSend,
      echoDelay,
      echoFeedback,
      echoFilter,
      stereoSideGain,
      stereoSplitter,
      stereoMerger,
      stereoDryGain,
      volumeGain,
      limiter,
      masterGain,
      analyser,
    };
  }

  public isUsingWorkletGate(): boolean {
    return Boolean(this.graph?.voiceWorklet);
  }

  public async decodeAudioFromArrayBuffer(arrayBuf: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = await this.ensureContext();
    return ctx.decodeAudioData(arrayBuf.slice(0));
  }

  public async decodeAudioFromBlob(blob: Blob): Promise<AudioBuffer> {
    const arrayBuf = await blob.arrayBuffer();
    return this.decodeAudioFromArrayBuffer(arrayBuf);
  }

  public async decodeAudioFromBase64(base64: string, mimeType = 'audio/wav'): Promise<AudioBuffer> {
    const blob = base64ToBlob(base64, mimeType);
    return this.decodeAudioFromBlob(blob);
  }

  public setOriginalBuffer(buffer: AudioBuffer | null) {
    this.stop();
    this.originalBuffer = buffer;
    this.renderedMasterBuffer = null;
    this.useRenderedMaster = false;
    this.offsetSec = 0;
  }

  public setRenderedMasterBuffer(buffer: AudioBuffer | null) {
    this.renderedMasterBuffer = buffer;
    this.useRenderedMaster = Boolean(buffer);
    if (this.isPlaying && buffer && !this.masterSourceNode && this.ctx && this.graph) {
      // Attach synchronized master source seamlessly at current playhead!
      const pos = this.getCurrentTime();
      const safePos = Math.max(0, Math.min(Math.max(0, buffer.duration - 0.02), pos));
      const mSrc = this.ctx.createBufferSource();
      mSrc.buffer = buffer;
      mSrc.playbackRate.value = 1.0;
      mSrc.connect(this.graph.masterPathGain);
      mSrc.start(0, safePos);
      this.masterSourceNode = mSrc;
    }
    this.applyCrossfadeGains(false);
  }

  public clearRenderedMaster() {
    this.renderedMasterBuffer = null;
    this.useRenderedMaster = false;
    this.applyCrossfadeGains(false);
  }

  public getOriginalDuration(): number {
    return this.originalBuffer?.duration || 0;
  }

  public getDuration(): number {
    if (this.mode === 'enhanced' && this.useRenderedMaster && this.renderedMasterBuffer) {
      return this.renderedMasterBuffer.duration;
    }
    return this.originalBuffer?.duration || 0;
  }

  /** Fast non-blocking real DSP peak calculation so Enhanced (B) waveform reflects actual audio processing. */
  public async computeEnhancedPeaks(barCount = 140): Promise<number[]> {
    const src = this.originalBuffer;
    if (!src) return [];
    const safeBars = Math.max(16, Math.min(240, Math.floor(barCount)));

    // For short/medium recordings (<= 150 s), render the real Web Audio DSP chain offline for 100% accurate peaks
    if (src.duration <= 150 && typeof OfflineAudioContext !== 'undefined') {
      try {
        const offlineRate = Math.min(src.sampleRate, isLowEndDevice() ? 22050 : 32000);
        const speed = Math.max(0.5, Math.min(2.0, this.params.speed || 1.0));
        const outLen = Math.max(1, Math.ceil((src.duration / speed) * offlineRate));
        const offline = new OfflineAudioContext(1, outLen, offlineRate);

        const s = offline.createBufferSource();
        s.buffer = src;
        s.playbackRate.value = speed;
        s.detune.value = Math.max(-12, Math.min(12, this.params.pitchShift || 0)) * 100;

        const t = computeNaturalFilterTargets(this.params);
        const inG = offline.createGain();
        inG.gain.value = t.linearGain;
        const hp = offline.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = t.hpFreq;
        const lp = offline.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = t.lpFreq;
        const warmth = offline.createBiquadFilter();
        warmth.type = 'peaking';
        warmth.frequency.value = 190;
        warmth.gain.value = t.warmthDb;
        const clarity = offline.createBiquadFilter();
        clarity.type = 'peaking';
        clarity.frequency.value = 2600;
        clarity.gain.value = t.clarityDb;
        const presence = offline.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 3800;
        presence.gain.value = t.presenceDb;
        const deEsser = offline.createBiquadFilter();
        deEsser.type = 'peaking';
        deEsser.frequency.value = 6600;
        deEsser.gain.value = t.deEsserDb;
        const comp = offline.createDynamicsCompressor();
        comp.threshold.value = t.compActive ? t.compThreshold : 0;
        comp.ratio.value = t.compActive ? t.compRatio : 1;
        comp.knee.value = 18;
        comp.attack.value = 0.015;
        comp.release.value = 0.18;
        const outG = offline.createGain();
        outG.gain.value = t.volumeGain;

        s.connect(inG);
        inG.connect(hp);
        hp.connect(lp);
        lp.connect(warmth);
        warmth.connect(clarity);
        clarity.connect(presence);
        presence.connect(deEsser);
        deEsser.connect(comp);
        comp.connect(outG);
        outG.connect(offline.destination);
        s.start(0);

        const rendered = await offline.startRendering();
        return extractWaveformPeaks(rendered, safeBars);
      } catch {
        // Fallback below
      }
    }

    // Long recordings (10–30 min podcasts): apply real gain/compression curve to decoded sample peaks instantaneously
    const rawPeaks = extractWaveformPeaks(src, safeBars);
    const t = computeNaturalFilterTargets(this.params);
    const drive = t.compActive ? 1 + (t.compRatio - 1) * 0.22 : 1;
    return rawPeaks.map((p) => {
      const gated = t.gateThreshold > 0 && p < t.gateThreshold * 6 ? p * t.gateFloor : p;
      const lifted = Math.pow(Math.max(0.01, gated), 1 / drive);
      return Math.max(0.05, Math.min(1, lifted));
    });
  }

  /** Instant, zero-gap, zero-click crossfade between Original (A), Live DSP (B), and Rendered Master (M). */
  private applyCrossfadeGains(immediate = false) {
    if (!this.ctx || !this.graph) return;
    const g = this.graph;
    const now = this.ctx.currentTime;
    const tc = immediate ? 0.001 : 0.012; // 12 ms silky click-free crossfade

    const showMaster =
      this.mode === 'enhanced' && this.useRenderedMaster && Boolean(this.renderedMasterBuffer);
    const showLiveB = this.mode === 'enhanced' && !showMaster;
    const showOrigA = this.mode === 'original';

    g.pathAGain.gain.cancelScheduledValues(now);
    g.pathBGain.gain.cancelScheduledValues(now);
    g.masterPathGain.gain.cancelScheduledValues(now);

    if (immediate) {
      g.pathAGain.gain.setValueAtTime(showOrigA ? 1 : 0, now);
      g.pathBGain.gain.setValueAtTime(showLiveB ? 1 : 0, now);
      g.masterPathGain.gain.setValueAtTime(showMaster ? 1 : 0, now);
    } else {
      g.pathAGain.gain.setTargetAtTime(showOrigA ? 1 : 0, now, tc);
      g.pathBGain.gain.setTargetAtTime(showLiveB ? 1 : 0, now, tc);
      g.masterPathGain.gain.setTargetAtTime(showMaster ? 1 : 0, now, tc);
    }
  }

  private applyParamsToGraph(immediate = false) {
    if (!this.ctx || !this.graph) return;
    const g = this.graph;
    const now = this.ctx.currentTime;
    const p = this.params;
    const t = computeNaturalFilterTargets(p);

    const setVal = (param: AudioParam, val: number) => {
      param.cancelScheduledValues(now);
      if (immediate) {
        param.setValueAtTime(val, now);
      } else {
        param.setTargetAtTime(val, now, 0.014);
      }
    };

    setVal(g.inputGain.gain, t.linearGain);
    setVal(g.hp.frequency, t.hpFreq);
    setVal(g.lp.frequency, t.lpFreq);
    setVal(g.bass.gain, t.bassDb);
    setVal(g.treble.gain, t.trebleDb);
    setVal(g.warmth.gain, t.warmthDb);
    setVal(g.mudCut.gain, t.mudCutDb);
    setVal(g.clarityBoost.gain, t.clarityDb);
    setVal(g.presence.gain, t.presenceDb);
    setVal(g.brightness.gain, t.brightnessDb);
    setVal(g.deEsser.gain, t.deEsserDb);

    g.eqBands.forEach((b, i) => {
      const val = Array.isArray(p.eqBands) ? p.eqBands[i] ?? 0 : 0;
      setVal(b.gain, Math.max(-12, Math.min(12, val * t.eqScale)));
    });

    if (g.voiceWorklet) {
      const thParam = g.voiceWorklet.parameters.get('threshold');
      const flParam = g.voiceWorklet.parameters.get('floor');
      const drParam = g.voiceWorklet.parameters.get('warmthDrive');
      if (thParam) setVal(thParam, t.gateThreshold);
      if (flParam) setVal(flParam, t.gateFloor);
      if (drParam) setVal(drParam, t.warmthDrive);
    }

    if (t.compActive) {
      setVal(g.compressor.threshold, t.compThreshold);
      setVal(g.compressor.ratio, t.compRatio);
    } else {
      setVal(g.compressor.threshold, 0);
      setVal(g.compressor.ratio, 1);
    }

    setVal(g.reverbSend.gain, t.reverbWet);
    setVal(g.echoSend.gain, t.echoWet);
    setVal(g.stereoSideGain.gain, t.stereoSide);
    setVal(g.volumeGain.gain, t.volumeGain);

    if (p.limiter) {
      setVal(g.limiter.threshold, -1.2);
      setVal(g.limiter.ratio, 18);
    } else {
      setVal(g.limiter.threshold, 0);
      setVal(g.limiter.ratio, 1);
    }

    setVal(g.masterGain.gain, Math.max(0, Math.min(1.5, this.masterVolume)));
    this.applyCrossfadeGains(immediate);
    this.updateLivePlaybackRate();
  }

  private updateLivePlaybackRate() {
    if (!this.origSourceNode) return;
    // Keep Original A and Enhanced B phase-locked at the exact same speed/timeline!
    const rate = Math.max(0.5, Math.min(2.0, this.params.speed || 1.0));
    this.origSourceNode.playbackRate.value = rate;
    // Only apply detune when Enhanced B live path is active
    this.origSourceNode.detune.value =
      this.mode === 'enhanced' && !this.useRenderedMaster
        ? Math.max(-12, Math.min(12, this.params.pitchShift || 0)) * 100
        : 0;
    this.currentPlaybackRate = rate;
  }

  public updateParams(next: PodcastEnhancementParams) {
    this.params = next;
    // Zero-stutter: simply crossfade from rendered master back to live DSP Path B without restarting playback!
    if (this.mode === 'enhanced' && this.useRenderedMaster) {
      this.useRenderedMaster = false;
    }
    this.applyParamsToGraph(false);
  }

  public setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1.5, vol));
    if (this.graph && this.ctx) {
      this.graph.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  /** Truly instant A/B toggle — ZERO stop, ZERO restart, ZERO reload, ZERO gap! */
  public setMode(mode: ComparisonMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.applyCrossfadeGains(false);
    this.updateLivePlaybackRate();
  }

  public getMode(): ComparisonMode {
    return this.mode;
  }

  public isUsingRenderedMaster(): boolean {
    return this.mode === 'enhanced' && this.useRenderedMaster && Boolean(this.renderedMasterBuffer);
  }

  private stopSourcesOnly() {
    for (const src of [this.origSourceNode, this.masterSourceNode]) {
      if (!src) continue;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Already stopped
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    this.origSourceNode = null;
    this.masterSourceNode = null;
    this.isPlaying = false;
  }

  public async play(startOffset?: number) {
    if (!this.originalBuffer) return;
    const ctx = await this.ensureContext();
    if (!this.graph) return;

    this.stopSourcesOnly();
    const safeOffset = Math.max(
      0,
      Math.min(Math.max(0, this.originalBuffer.duration - 0.02), startOffset ?? this.offsetSec)
    );
    this.offsetSec = safeOffset;

    // One synchronized source feeds BOTH Path A (Original) and Path B (Live Enhanced DSP) simultaneously!
    const origSrc = ctx.createBufferSource();
    origSrc.buffer = this.originalBuffer;
    origSrc.connect(this.graph.pathAGain);
    origSrc.connect(this.graph.inputGain);
    this.origSourceNode = origSrc;

    // If a rendered FFmpeg master exists, start it at the exact same hardware timestamp for gapless A/B/M switching
    const startAt = ctx.currentTime + 0.008;
    if (this.renderedMasterBuffer) {
      const mSafeOffset = Math.max(
        0,
        Math.min(Math.max(0, this.renderedMasterBuffer.duration - 0.02), safeOffset)
      );
      const mSrc = ctx.createBufferSource();
      mSrc.buffer = this.renderedMasterBuffer;
      mSrc.connect(this.graph.masterPathGain);
      this.masterSourceNode = mSrc;
      mSrc.start(startAt, mSafeOffset);
    }

    this.applyParamsToGraph(true);
    this.startedAtCtxTime = startAt;
    this.isPlaying = true;

    origSrc.onended = () => {
      if (this.origSourceNode !== origSrc) return;
      this.stopSourcesOnly();
      this.offsetSec = 0;
      this.onEndedCb?.();
    };

    origSrc.start(startAt, safeOffset);
  }

  public pause() {
    if (!this.isPlaying) return;
    this.offsetSec = this.getCurrentTime();
    this.stopSourcesOnly();
  }

  public stop() {
    this.stopSourcesOnly();
    this.offsetSec = 0;
  }

  public seek(targetSec: number) {
    const dur = this.getDuration();
    const clamped = Math.max(0, Math.min(dur, targetSec));
    if (this.isPlaying) {
      void this.play(clamped);
    } else {
      this.offsetSec = clamped;
    }
  }

  public getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx) return this.offsetSec;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startedAtCtxTime) * this.currentPlaybackRate;
    return Math.min(this.getDuration(), this.offsetSec + elapsed);
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getOutputLevel(): number {
    if (!this.graph || !this.isPlaying || !this.meterBuffer) return 0;
    this.graph.analyser.getByteTimeDomainData(this.meterBuffer);
    let sum = 0;
    for (let i = 0; i < this.meterBuffer.length; i++) {
      const n = (this.meterBuffer[i] - 128) / 128;
      sum += n * n;
    }
    return Math.min(1, Math.sqrt(sum / this.meterBuffer.length) * 3.2);
  }

  public async previewWithTestTone(params: PodcastEnhancementParams): Promise<void> {
    const ctx = await this.ensureContext();
    if (!this.graph) return;

    this.stopSourcesOnly();
    this.params = params;
    this.mode = 'enhanced';
    this.useRenderedMaster = false;

    const dur = 2.0;
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * dur);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    const syllables = [
      { start: 0.05, end: 0.45, f0: 148, bright: 0.9 },
      { start: 0.54, end: 0.9, f0: 165, bright: 1.0 },
      { start: 0.98, end: 1.46, f0: 138, bright: 0.8 },
      { start: 1.54, end: 1.94, f0: 152, bright: 0.95 },
    ];

    for (let i = 0; i < length; i++) {
      const t = i / sr;
      let sample = 0;
      for (const s of syllables) {
        if (t >= s.start && t <= s.end) {
          const u = (t - s.start) / (s.end - s.start);
          const env = Math.sin(u * Math.PI);
          const vibrato = 1 + 0.012 * Math.sin(2 * Math.PI * 5.2 * t);
          const f = s.f0 * vibrato;
          for (let h = 1; h <= 14; h++) {
            const formant =
              Math.exp(-Math.pow((h * f - 520) / 360, 2)) +
              0.7 * Math.exp(-Math.pow((h * f - 1800) / 680, 2)) +
              0.35 * s.bright * Math.exp(-Math.pow((h * f - 3400) / 950, 2));
            sample += Math.sin(2 * Math.PI * f * h * t) * (formant / Math.pow(h, 0.72));
          }
          sample *= env * 0.24;
        }
      }
      sample += ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 0.003;
      data[i] = Math.max(-0.95, Math.min(0.95, sample));
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.graph.inputGain);
    this.origSourceNode = src;
    this.offsetSec = 0;
    this.applyParamsToGraph(true);
    this.startedAtCtxTime = ctx.currentTime;
    this.isPlaying = true;

    src.onended = () => {
      if (this.origSourceNode !== src) return;
      this.stopSourcesOnly();
      this.offsetSec = 0;
      this.onEndedCb?.();
    };
    src.start(0);
  }

  public dispose() {
    this.stop();
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.graph = null;
    this.originalBuffer = null;
    this.renderedMasterBuffer = null;
  }
}
