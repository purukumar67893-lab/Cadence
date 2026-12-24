import type { TranscriptSegment } from '../types/studio';

export const AUDIO_FILE_ACCEPT =
  '.wav,.mp3,.m4a,.aac,.ogg,.opus,.webm,.flac,.mp4,.amr,.3gp,audio/*';

const EXT_TO_MIME: Record<string, string> = {
  wav: 'audio/wav',
  wave: 'audio/wav',
  mp3: 'audio/mpeg',
  mpeg: 'audio/mpeg',
  mpga: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  webm: 'audio/webm',
  flac: 'audio/flac',
  amr: 'audio/amr',
  '3gp': 'audio/3gpp',
};

export function getFileExtension(name?: string): string {
  if (!name) return '';
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase().trim() : '';
}

export function inferAudioMimeType(file: File | Blob, fileName?: string): string {
  const rawType = (file.type || '').toLowerCase().split(';')[0].trim();
  if (rawType.startsWith('audio/')) {
    if (rawType === 'audio/x-wav' || rawType === 'audio/wave') return 'audio/wav';
    if (rawType === 'audio/x-m4a') return 'audio/mp4';
    if (rawType === 'audio/mp3') return 'audio/mpeg';
    return rawType;
  }
  const ext = getFileExtension(
    fileName || (file instanceof File ? file.name : undefined)
  );
  if (ext && EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  if (rawType === 'video/webm') return 'audio/webm';
  if (rawType === 'video/mp4') return 'audio/mp4';
  return 'audio/wav';
}

export function isSupportedAudioFile(file: File): boolean {
  const rawType = (file.type || '').toLowerCase().split(';')[0].trim();
  if (rawType.startsWith('audio/')) return true;
  if (rawType === 'video/webm' || rawType === 'video/mp4') return true;
  const ext = getFileExtension(file.name);
  return Boolean(ext && EXT_TO_MIME[ext]);
}

export function encodePcmToWavBlob(
  chunks: Float32Array[],
  sampleRate: number
): Blob {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;
  const pcmBuffer = new ArrayBuffer(44 + totalLength * 2);
  const view = new DataView(pcmBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalLength * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, totalLength * 2, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const sample = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([pcmBuffer], { type: 'audio/wav' });
}

export function base64ToBlob(base64: string, mimeType = 'audio/wav'): Blob {
  const stripped = base64.includes(',') ? base64.split(',').pop() || '' : base64;
  const bin = atob(stripped);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadBase64Direct(
  base64: string,
  mimeType: string,
  filename: string
) {
  triggerBlobDownload(base64ToBlob(base64, mimeType), filename);
}

export async function downloadConvertedAudio(params: {
  audioBase64: string;
  mimeType?: string;
  outputFormat: 'wav' | 'mp3' | 'm4a';
  filenameBase: string;
}) {
  const slug =
    params.filenameBase
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'cadence-audio';

  if (
    params.outputFormat === 'wav' &&
    (!params.mimeType || params.mimeType.includes('wav'))
  ) {
    downloadBase64Direct(params.audioBase64, 'audio/wav', `${slug}.wav`);
    return;
  }

  const res = await fetch('/api/audio/convert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64: params.audioBase64,
      mimeType: params.mimeType || 'audio/wav',
      outputFormat: params.outputFormat,
      filename: slug,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Conversion failed.' }));
    throw new Error(err.error || 'Could not convert audio format.');
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, `${slug}.${params.outputFormat}`);
}

export function readFileAsBase64(
  file: File | Blob,
  fileName?: string
): Promise<{
  base64: string;
  mimeType: string;
}> {
  return new Promise((resolve, reject) => {
    const inferredMime = inferAudioMimeType(file, fileName);
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      const base64 = comma >= 0 ? result.slice(comma + 1) : result;
      if (!base64) {
        reject(new Error('The selected audio file appears to be empty.'));
        return;
      }
      resolve({
        base64,
        mimeType: inferredMime,
      });
    };
    reader.onerror = () =>
      reject(new Error('Could not read audio file. Try another WAV, MP3, or M4A file.'));
    reader.readAsDataURL(file);
  });
}

export function extractWaveformBars(base64Audio?: string, barCount = 64): number[] {
  if (!base64Audio) {
    return Array.from({ length: barCount }, (_, i) =>
      0.22 + 0.55 * Math.abs(Math.sin(i * 0.42)) * Math.cos(i * 0.13)
    );
  }
  try {
    const raw = atob(
      base64Audio.includes(',') ? base64Audio.split(',').pop() || '' : base64Audio
    );
    const headerOffset = Math.min(44, raw.length);
    const pcmLen = raw.length - headerOffset;
    if (pcmLen < 4) {
      return Array.from({ length: barCount }, () => 0.3);
    }
    const sampleCount = Math.floor(pcmLen / 2);
    const step = Math.max(1, Math.floor(sampleCount / barCount));
    const bars: number[] = [];

    for (let i = 0; i < barCount; i++) {
      const startSample = i * step;
      let peak = 0;
      const windowSize = Math.min(step, 180);
      for (let j = 0; j < windowSize; j++) {
        const byteIdx = headerOffset + (startSample + j) * 2;
        if (byteIdx + 1 >= raw.length) break;
        const lo = raw.charCodeAt(byteIdx);
        const hi = raw.charCodeAt(byteIdx + 1);
        let val = (hi << 8) | lo;
        if (val >= 0x8000) val -= 0x10000;
        const abs = Math.abs(val) / 32768;
        if (abs > peak) peak = abs;
      }
      bars.push(Math.max(0.1, Math.min(1, peak * 1.15)));
    }
    return bars;
  } catch {
    return Array.from({ length: barCount }, () => 0.35);
  }
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function buildSrtFromSegments(
  segments: TranscriptSegment[],
  fallbackText: string
): string {
  if (!segments.length) {
    return `1\n00:00:00,000 --> 00:00:10,000\n${fallbackText}\n`;
  }
  return segments
    .map(
      (seg, i) =>
        `${i + 1}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(
          seg.endSec > seg.startSec ? seg.endSec : seg.startSec + 2.5
        )}\n${seg.text}`
    )
    .join('\n\n');
}

export async function measureBlobDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const d = Number.isFinite(audio.duration) ? audio.duration : 0;
      URL.revokeObjectURL(url);
      resolve(Math.round(d * 10) / 10);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    audio.src = url;
  });
}

export async function fetchServerAudioAsBase64(
  url: string,
  authHeaders: Record<string, string>
): Promise<{ base64: string; mimeType: string }> {
  const res = await fetch(url, { headers: authHeaders });
  if (!res.ok) throw new Error('Audio clip could not be loaded.');
  const blob = await res.blob();
  return readFileAsBase64(blob);
}
