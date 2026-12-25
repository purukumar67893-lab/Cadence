import { EQ_BAND_FREQUENCIES } from '../data/podcastPresets';
import type { PodcastEnhancementParams } from '../types/studio';
import { base64ToBlob, triggerBlobDownload } from './audio';

export type ComparisonMode = 'original' | 'enhanced';

const NOISE_GATE_PROCESSOR_CODE = `
class CadenceNoiseGateProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: 0.0, minValue: 0.0, maxValue: 0.25, automationRate: 'k-rate' },
      { name: 'floor', defaultValue: 0.12, minValue: 0.02, maxValue: 1.0, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this._env = 0;
    this._gain = 1;
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !output || !output.length) return true;
    const threshold = parameters.threshold[0];
    const floor = parameters.floor[0];
    const channels = Math.min(input.length, output.length);
    const frameCount = input[0].length;

    if (threshold <= 0.0001) {
      for (let ch = 0; ch < channels; ch++) {
        output[ch].set(input[ch]);
      }
      return true;
    }

    const attackEnv = 0.035;
    const releaseEnv = 0.004;
    const attackGain = 0.09;
    const releaseGain = 0.006;

    for (let i = 0; i < frameCount; i++) {
      let peak = 0;
      for (let ch = 0; ch < channels; ch++) {
        const a = Math.abs(input[ch][i]);
        if (a > peak) peak = a;
      }
      const envCoeff = peak > this._env ? attackEnv : releaseEnv;
      this._env += (peak - this._env) * envCoeff;
      const targetGain = this._env >= threshold ? 1.0 : floor;
      const gCoeff = targetGain > this._gain ? attackGain : releaseGain;
      this._gain += (targetGain - this._gain) * gCoeff;

      for (let ch = 0; ch < channels; ch++) {
        output[ch][i] = input[ch][i] * this._gain;
      }
    }
    return true;
  }
}
registerProcessor('cadence-noise-gate', CadenceNoiseGateProcessor);
`;

export function extractWaveformPeaks(buffer: AudioBuffer, barCount = 140): number[] {
  const safeBars = Math.max(16, Math.min(400, Math.floor(barCount)));
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const total = ch0.length;
  if (total === 0) return Array.from({ length: safeBars }, () => 0.08);

  const blockSize = Math.max(1, Math.floor(total / safeBars));
  const peaks: number[] = [];
  let maxPeak = 0.01;

  for (let i = 0; i < safeBars; i++) {
    const start = i * blockSize;
    const end = Math.min(total, start + blockSize);
    const step = Math.max(1, Math.floor((end - start) / 180));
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

function createStereoReverbImpulse(ctx: AudioContext, durationSec = 1.4, decay = 2.8): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let seed = ch === 0 ? 13379 : 73319;
    for (let i = 0; i < length; i++) {
      // Deterministic pseudo-random velvet-ish tail
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      const env = Math.pow(1 - i / length, decay);
      // Slight pre-delay ramp over first 12 ms for vocal clarity
      const preRamp = i < sampleRate * 0.012 ? i / (sampleRate * 0.012) : 1;
      data[i] = white * env * preRamp * 0.55;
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
      // User cancelled share sheet -> treat as handled; otherwise fall back to download
      if (err && typeof err === 'object' && 'name' in err && String((err as { name: unknown }).name) === 'AbortError') {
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
  format: 'mp3' | 'wav' | 'wav24' | 'm4a';
  bitrate: 128 | 192 | 256 | 320;
  stereo: boolean;
}): number {
  const dur = Math.max(0.5, params.durationSec || 0);
  if (params.format === 'mp3' || params.format === 'm4a') {
    return Math.round((params.bitrate * 1000 * dur) / 8);
  }
  const channels = params.stereo ? 2 : 1;
  const bytesPerSample = params.format === 'wav24' ? 3 : 2;
  return Math.round(dur * 48000 * channels * bytesPerSample + 44);
}

interface GraphNodes {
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
  noiseGate: AudioWorkletNode | null;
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

export interface EngineStateSnapshot {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  mode: ComparisonMode;
  usingWorkletGate: boolean;
}

export class RealtimePodcastAudioEngine {
  private ctx: AudioContext | null = null;
  private workletLoaded = false;
  private workletBlobUrl: string | null = null;
  private graph: GraphNodes | null = null;

  private originalBuffer: AudioBuffer | null = null;
  private renderedMasterBuffer: AudioBuffer | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;

  private params: PodcastEnhancementParams;
  private mode: ComparisonMode = 'enhanced';
  private useRenderedMaster = false;
  private masterVolume = 1.0;

  private isPlaying = false;
  private offsetSec = 0; // Normalized against current active buffer timeline
  private startedAtCtxTime = 0;
  private currentPlaybackRate = 1.0;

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
      this.ctx = new AudioCtx();
      this.graph = null;
      this.workletLoaded = false;
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    if (!this.workletLoaded && typeof this.ctx.audioWorklet?.addModule === 'function') {
      try {
        if (!this.workletBlobUrl) {
          const blob = new Blob([NOISE_GATE_PROCESSOR_CODE], {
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
      this.applyParamsToGraph();
    }
    return this.ctx;
  }

  private buildGraph(ctx: AudioContext): GraphNodes {
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.Q.value = 0.71;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.71;

    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 110;

    const treble = ctx.createBiquadFilter();
    treble.type = 'highshelf';
    treble.frequency.value = 6500;

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'peaking';
    warmth.frequency.value = 185;
    warmth.Q.value = 1.1;

    const mudCut = ctx.createBiquadFilter();
    mudCut.type = 'peaking';
    mudCut.frequency.value = 320;
    mudCut.Q.value = 1.4;

    const clarityBoost = ctx.createBiquadFilter();
    clarityBoost.type = 'peaking';
    clarityBoost.frequency.value = 2800;
    clarityBoost.Q.value = 1.2;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3800;
    presence.Q.value = 1.1;

    const brightness = ctx.createBiquadFilter();
    brightness.type = 'highshelf';
    brightness.frequency.value = 10500;

    const deEsser = ctx.createBiquadFilter();
    deEsser.type = 'peaking';
    deEsser.frequency.value = 6800;
    deEsser.Q.value = 2.0;

    const eqBands = EQ_BAND_FREQUENCIES.map((freq) => {
      const f = ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.4;
      return f;
    });

    let noiseGate: AudioWorkletNode | null = null;
    if (this.workletLoaded && typeof AudioWorkletNode !== 'undefined') {
      try {
        noiseGate = new AudioWorkletNode(ctx, 'cadence-noise-gate', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
      } catch {
        noiseGate = null;
      }
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.attack.value = 0.008;
    compressor.release.value = 0.11;
    compressor.knee.value = 12;

    // Parallel reverb & echo bus
    const dryGain = ctx.createGain();
    dryGain.gain.value = 1;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0;
    const reverbNode = ctx.createConvolver();
    reverbNode.buffer = createStereoReverbImpulse(ctx, 1.35, 2.7);

    const echoSend = ctx.createGain();
    echoSend.gain.value = 0;
    const echoDelay = ctx.createDelay(1.0);
    echoDelay.delayTime.value = 0.21;
    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.28;
    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 4200;

    // Mid-side stereo enhancement matrix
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
    limiter.threshold.value = -1.0;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.06;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.masterVolume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;

    // Wire serial vocal chain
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
      ...(noiseGate ? [noiseGate] : []),
      compressor,
    ]) {
      tail.connect(node);
      tail = node;
    }

    // Parallel wet/dry routing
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

    // Subtle stereo difference channel boost
    stereoSplitter.connect(stereoSideGain, 0);
    stereoSplitter.connect(invR, 1);
    invR.connect(stereoSideGain);
    stereoSideGain.connect(stereoMerger, 0, 0);
    stereoSideGain.connect(invSide);
    invSide.connect(stereoMerger, 0, 1);

    stereoDryGain.connect(volumeGain);
    stereoMerger.connect(volumeGain);

    volumeGain.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    return {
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
      noiseGate,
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
    return Boolean(this.graph?.noiseGate);
  }

  public async decodeAudioFromBlob(blob: Blob): Promise<AudioBuffer> {
    const ctx = await this.ensureContext();
    const arrayBuf = await blob.arrayBuffer();
    return ctx.decodeAudioData(arrayBuf.slice(0));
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
    const wasPlaying = this.isPlaying;
    const prevRatio = this.getProgressRatio();
    if (wasPlaying) this.pause();

    this.renderedMasterBuffer = buffer;
    this.useRenderedMaster = Boolean(buffer);
    const nextDur = this.getDuration();
    this.offsetSec = nextDur > 0 ? prevRatio * nextDur : 0;

    if (wasPlaying) {
      void this.play(this.offsetSec);
    }
  }

  public clearRenderedMaster() {
    this.renderedMasterBuffer = null;
    this.useRenderedMaster = false;
    this.applyParamsToGraph();
  }

  public getOriginalDuration(): number {
    return this.originalBuffer?.duration || 0;
  }

  public getDuration(): number {
    const active = this.getActiveBuffer();
    return active?.duration || 0;
  }

  private getActiveBuffer(): AudioBuffer | null {
    if (this.mode === 'enhanced' && this.useRenderedMaster && this.renderedMasterBuffer) {
      return this.renderedMasterBuffer;
    }
    return this.originalBuffer;
  }

  private getProgressRatio(): number {
    const dur = this.getDuration();
    if (dur <= 0) return 0;
    return Math.max(0, Math.min(1, this.getCurrentTime() / dur));
  }

  private shouldBypassLiveDsp(): boolean {
    return (
      this.mode === 'original' ||
      (this.mode === 'enhanced' && this.useRenderedMaster && Boolean(this.renderedMasterBuffer))
    );
  }

  private applyParamsToGraph() {
    if (!this.ctx || !this.graph) return;
    const g = this.graph;
    const now = this.ctx.currentTime;
    const p = this.params;
    const bypass = this.shouldBypassLiveDsp();

    const setSmooth = (param: AudioParam, val: number) => {
      param.cancelScheduledValues(now);
      param.setTargetAtTime(val, now, 0.015);
    };

    if (bypass) {
      setSmooth(g.hp.frequency, 20);
      setSmooth(g.lp.frequency, 20000);
      setSmooth(g.bass.gain, 0);
      setSmooth(g.treble.gain, 0);
      setSmooth(g.warmth.gain, 0);
      setSmooth(g.mudCut.gain, 0);
      setSmooth(g.clarityBoost.gain, 0);
      setSmooth(g.presence.gain, 0);
      setSmooth(g.brightness.gain, 0);
      setSmooth(g.deEsser.gain, 0);
      g.eqBands.forEach((b) => setSmooth(b.gain, 0));
      if (g.noiseGate) {
        const thresh = g.noiseGate.parameters.get('threshold');
        if (thresh) setSmooth(thresh, 0);
      }
      setSmooth(g.compressor.threshold, 0);
      setSmooth(g.compressor.ratio, 1);
      setSmooth(g.reverbSend.gain, 0);
      setSmooth(g.echoSend.gain, 0);
      setSmooth(g.stereoSideGain.gain, 0);
      setSmooth(g.volumeGain.gain, 1.0);
      setSmooth(g.limiter.threshold, -0.3);
      setSmooth(g.limiter.ratio, 12);
    } else {
      setSmooth(g.hp.frequency, Math.max(20, Math.min(400, p.highPassHz)));
      setSmooth(g.lp.frequency, Math.max(4000, Math.min(20000, p.lowPassHz)));
      setSmooth(g.bass.gain, Math.max(-12, Math.min(12, p.bass)));
      setSmooth(g.treble.gain, Math.max(-12, Math.min(12, p.treble)));
      setSmooth(g.warmth.gain, (p.warmth / 100) * 3.8);
      setSmooth(g.mudCut.gain, -(p.vocalClarity / 100) * 3.2);
      setSmooth(g.clarityBoost.gain, (p.vocalClarity / 100) * 2.8);
      setSmooth(g.presence.gain, (p.vocalPresence / 100) * 4.2);
      setSmooth(g.brightness.gain, (p.brightness / 100) * 4.5);
      // Real-time high-band sibilance taming approximation (full dynamic de-esser runs in FFmpeg)
      setSmooth(g.deEsser.gain, -(p.deEsser / 100) * 6.5);

      g.eqBands.forEach((b, i) => {
        const val = Array.isArray(p.eqBands) ? p.eqBands[i] ?? 0 : 0;
        setSmooth(b.gain, Math.max(-12, Math.min(12, val)));
      });

      if (g.noiseGate) {
        const thresh = g.noiseGate.parameters.get('threshold');
        const floor = g.noiseGate.parameters.get('floor');
        const gateActive = p.noiseGate || p.breathReduction || p.noiseReduction > 30;
        if (thresh) {
          const tVal = gateActive
            ? 0.008 + (p.breathReduction ? 0.01 : 0) + (p.noiseReduction / 100) * 0.012
            : 0;
          setSmooth(thresh, tVal);
        }
        if (floor) {
          setSmooth(floor, p.breathReduction ? 0.08 : 0.16);
        }
      }

      if (p.compression > 3) {
        const th = -8 - (p.compression / 100) * 24;
        const ratio = 1.6 + (p.compression / 100) * 4.6;
        setSmooth(g.compressor.threshold, th);
        setSmooth(g.compressor.ratio, ratio);
      } else {
        setSmooth(g.compressor.threshold, 0);
        setSmooth(g.compressor.ratio, 1);
      }

      setSmooth(g.reverbSend.gain, p.reverb > 2 ? (p.reverb / 100) * 0.42 : 0);
      setSmooth(g.echoSend.gain, p.echo > 2 ? (p.echo / 100) * 0.48 : 0);
      setSmooth(
        g.stereoSideGain.gain,
        p.stereoEnhancement > 3 ? (p.stereoEnhancement / 100) * 0.35 : 0
      );

      // Volume + gentle normalization compensation when autoNormalize is enabled
      const normBoost = p.autoNormalize ? 1.18 : 1.0;
      setSmooth(g.volumeGain.gain, Math.max(0, Math.min(2.2, (p.volume / 100) * normBoost)));

      if (p.limiter) {
        setSmooth(g.limiter.threshold, -1.0);
        setSmooth(g.limiter.ratio, 20);
      } else {
        setSmooth(g.limiter.threshold, 0);
        setSmooth(g.limiter.ratio, 1);
      }
    }

    setSmooth(g.masterGain.gain, Math.max(0, Math.min(1.5, this.masterVolume)));
    this.updateLivePlaybackRate();
  }

  private updateLivePlaybackRate() {
    if (!this.sourceNode) return;
    if (this.shouldBypassLiveDsp()) {
      this.sourceNode.playbackRate.value = 1.0;
      this.sourceNode.detune.value = 0;
      this.currentPlaybackRate = 1.0;
    } else {
      const rate = Math.max(0.5, Math.min(2.0, this.params.speed || 1.0));
      this.sourceNode.playbackRate.value = rate;
      // Preview pitch shift immediately in Web Audio (FFmpeg rubberband preserves formants on master render)
      this.sourceNode.detune.value = Math.max(-12, Math.min(12, this.params.pitchShift || 0)) * 100;
      this.currentPlaybackRate = rate;
    }
  }

  public updateParams(next: PodcastEnhancementParams) {
    this.params = next;
    if (this.mode === 'enhanced' && this.useRenderedMaster) {
      // User tweaked a slider after rendering master -> switch back to live Web Audio DSP preview seamlessly
      const wasPlaying = this.isPlaying;
      const ratio = this.getProgressRatio();
      this.useRenderedMaster = false;
      if (wasPlaying) {
        this.stopSourceOnly();
        const dur = this.getDuration();
        void this.play(dur > 0 ? ratio * dur : 0);
        return;
      }
    }
    this.applyParamsToGraph();
  }

  public setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1.5, vol));
    if (this.graph && this.ctx) {
      this.graph.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  public setMode(mode: ComparisonMode) {
    if (this.mode === mode) return;
    const ratio = this.getProgressRatio();
    const wasPlaying = this.isPlaying;
    this.mode = mode;

    if (wasPlaying) {
      this.stopSourceOnly();
      const nextDur = this.getDuration();
      void this.play(nextDur > 0 ? ratio * nextDur : 0);
    } else {
      const nextDur = this.getDuration();
      this.offsetSec = nextDur > 0 ? ratio * nextDur : 0;
      this.applyParamsToGraph();
    }
  }

  public getMode(): ComparisonMode {
    return this.mode;
  }

  public isUsingRenderedMaster(): boolean {
    return this.mode === 'enhanced' && this.useRenderedMaster && Boolean(this.renderedMasterBuffer);
  }

  private stopSourceOnly() {
    if (this.sourceNode) {
      this.sourceNode.onended = null;
      try {
        this.sourceNode.stop();
      } catch {
        // Already stopped
      }
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }
    this.isPlaying = false;
  }

  public async play(startOffset?: number) {
    const buffer = this.getActiveBuffer();
    if (!buffer) return;
    const ctx = await this.ensureContext();
    if (!this.graph) return;

    this.stopSourceOnly();
    const safeOffset = Math.max(
      0,
      Math.min(Math.max(0, buffer.duration - 0.02), startOffset ?? this.offsetSec)
    );
    this.offsetSec = safeOffset;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.graph.hp);
    this.sourceNode = src;

    this.applyParamsToGraph();
    this.startedAtCtxTime = ctx.currentTime;
    this.isPlaying = true;

    src.onended = () => {
      if (this.sourceNode !== src) return;
      this.sourceNode = null;
      this.isPlaying = false;
      this.offsetSec = 0;
      this.onEndedCb?.();
    };

    src.start(0, safeOffset);
  }

  public pause() {
    if (!this.isPlaying) return;
    this.offsetSec = this.getCurrentTime();
    this.stopSourceOnly();
  }

  public stop() {
    this.stopSourceOnly();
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
    const elapsed = (this.ctx.currentTime - this.startedAtCtxTime) * this.currentPlaybackRate;
    return Math.min(this.getDuration(), this.offsetSec + Math.max(0, elapsed));
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getOutputLevel(): number {
    if (!this.graph || !this.isPlaying) return 0;
    const data = new Uint8Array(this.graph.analyser.frequencyBinCount);
    this.graph.analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const n = (data[i] - 128) / 128;
      sum += n * n;
    }
    return Math.min(1, Math.sqrt(sum / data.length) * 3.2);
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
  }
}
