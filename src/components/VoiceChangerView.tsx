import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Mic,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import type { GeneratedAudioItem, StudioVoice } from '../types/studio';
import {
  AUDIO_FILE_ACCEPT,
  downloadBase64Direct,
  downloadConvertedAudio,
  inferAudioMimeType,
  isSupportedAudioFile,
  measureBlobDuration,
  readFileAsBase64,
} from '../utils/audio';
import { VoiceAvatar } from './VoiceAvatar';

interface VoiceChangerViewProps {
  voices: StudioVoice[];
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onPromptSignIn: () => void;
  onPlayGeneratedAudio: (item: GeneratedAudioItem) => void;
}

export function VoiceChangerView({
  voices,
  isSignedIn,
  getAuthHeaders,
  onPromptSignIn,
  onPlayGeneratedAudio,
}: VoiceChangerViewProps) {
  const [targetVoiceId, setTargetVoiceId] = useState(
    voices.find((v) => v.id === 'roger')?.id || voices[0]?.id || 'roger'
  );
  const [pitchShift, setPitchShift] = useState(0);
  const [reverb, setReverb] = useState(0);

  const [sourceBase64, setSourceBase64] = useState<string | null>(null);
  const [sourceMimeType, setSourceMimeType] = useState('audio/wav');
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [sourceDuration, setSourceDuration] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const [transcriptText, setTranscriptText] = useState('');
  const [resultBase64, setResultBase64] = useState<string | null>(null);
  const [resultMimeType, setResultMimeType] = useState('audio/wav');
  const [resultDuration, setResultDuration] = useState(0);

  const [isTransforming, setIsTransforming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceUrlRef = useRef<string | null>(null);

  const selectedVoice = voices.find((v) => v.id === targetVoiceId) || voices[0];

  useEffect(() => {
    sourceUrlRef.current = sourceUrl;
  }, [sourceUrl]);

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    };
  }, []);

  const loadAudioBlob = useCallback(async (blob: Blob, label: string) => {
    try {
      const mime = inferAudioMimeType(blob, label);
      const { base64 } = await readFileAsBase64(blob, label);
      const dur = await measureBlobDuration(blob);
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      setSourceUrl(URL.createObjectURL(blob));
      setSourceBase64(base64);
      setSourceMimeType(mime);
      setSourceName(label);
      setSourceDuration(dur);
      setResultBase64(null);
      setError(null);
      setNotice(`Loaded "${label}"${dur > 0 ? ` (${dur.toFixed(1)}s)` : ''}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read audio file.');
    }
  }, []);

  const recorder = useAudioRecorder({
    onRecordingComplete: loadAudioBlob,
    onError: (msg) => setError(msg),
  });

  const handleFileChange = async (file?: File | null) => {
    if (!file) return;
    if (!isSupportedAudioFile(file)) {
      setError('Unsupported format. Upload WAV, MP3, M4A, AAC, OGG, FLAC, or WebM audio.');
      return;
    }
    if (file.size === 0) {
      setError('The selected audio file is empty.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Audio file must be under 20 MB.');
      return;
    }
    await loadAudioBlob(file, file.name);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    await handleFileChange(e.dataTransfer.files?.[0]);
  };

  const handleTransform = async (useEditedTranscript = false) => {
    setError(null);
    setNotice(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (!sourceBase64 && !transcriptText.trim()) {
      setError('Upload or record audio first.');
      return;
    }

    setIsTransforming(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/voice-changer/transform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          audioBase64: useEditedTranscript ? undefined : sourceBase64,
          mimeType: sourceMimeType,
          geminiVoice: selectedVoice.geminiVoice,
          style: selectedVoice.defaultStyle,
          pitchShift,
          reverb,
          overrideText: useEditedTranscript ? transcriptText.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice conversion failed.');
      setTranscriptText(data.transcriptText || '');
      setResultBase64(data.audioBase64 || null);
      setResultMimeType(data.mimeType || 'audio/wav');
      setResultDuration(Number(data.durationSeconds) || 0);
      setNotice(`Converted to ${selectedVoice.name}.`);

      if (data.audioBase64) {
        onPlayGeneratedAudio({
          id: `vc-${Date.now()}`,
          mode: 'changer',
          title: `Voice Change → ${selectedVoice.name}`,
          text: data.transcriptText || sourceName || 'Converted speech',
          voiceId: selectedVoice.id,
          voiceName: selectedVoice.name,
          model: 'gemini-3.8-flash-tts',
          style: selectedVoice.defaultStyle,
          characterCount: (data.transcriptText || '').length,
          durationSeconds: Number(data.durationSeconds) || 0,
          createdAt: new Date().toISOString(),
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert voice.');
    } finally {
      setIsTransforming(false);
    }
  };

  const handleDownload = async (format: 'wav' | 'mp3') => {
    if (!resultBase64) return;
    try {
      if (format === 'wav' && resultMimeType.includes('wav')) {
        downloadBase64Direct(resultBase64, 'audio/wav', `cadence-changed-${selectedVoice.name.toLowerCase()}.wav`);
      } else {
        await downloadConvertedAudio({
          audioBase64: resultBase64,
          mimeType: resultMimeType,
          outputFormat: format,
          filenameBase: `cadence-changed-${selectedVoice.name}`,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="pb-6 border-b border-zinc-200 dark:border-zinc-800 space-y-1.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
            <RefreshCw className="w-6 h-6 text-violet-500" />
            <span>Voice Changer</span>
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
            Record or upload any spoken clip and re-voice it using any studio voice persona while keeping your wording intact, with optional pitch and room reverb shaping.
          </p>
        </div>

        {error && (
          <div role="alert" className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && !error && (
          <div role="status" className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-xs flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Source Input */}
          <section className="lg:col-span-2 p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept={AUDIO_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleFileChange(file);
              }}
            />

            <div className="grid grid-cols-2 gap-3">
              <div
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
              >
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`w-full h-28 rounded-xl border border-dashed flex flex-col items-center justify-center gap-1.5 text-center px-2 transition-colors ${
                    isDragging
                      ? 'border-violet-500 bg-violet-500/10'
                      : 'border-zinc-300 dark:border-zinc-700 hover:border-violet-500 bg-white dark:bg-zinc-950'
                  }`}
                >
                  <Upload className="w-4 h-4 text-violet-500" />
                  <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">Upload Audio</span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">WAV, MP3, M4A...</span>
                </button>
              </div>

              <button
                type="button"
                onClick={recorder.isRecording ? recorder.stopRecording : recorder.startRecording}
                className={`w-full h-28 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition-colors px-2 ${
                  recorder.isRecording
                    ? 'border-red-500 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                    : 'border-dashed border-zinc-300 dark:border-zinc-700 hover:border-violet-500 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100'
                }`}
              >
                {recorder.isRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4 text-violet-500" />}
                <span className="text-xs font-medium">
                  {recorder.isRecording ? `Stop (${recorder.seconds}s)` : 'Record Mic'}
                </span>
                {recorder.isRecording ? (
                  <div className="w-20 h-1.5 rounded-full bg-red-200 dark:bg-red-900/50 overflow-hidden">
                    <div className="h-full bg-red-500 transition-all duration-75" style={{ width: `${Math.max(8, Math.round(recorder.level * 100))}%` }} />
                  </div>
                ) : (
                  <span className="text-[10px] opacity-75">Live capture</span>
                )}
              </button>
            </div>

            {sourceUrl && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-200 truncate">
                    Original: {sourceName || 'Clip'} {sourceDuration > 0 ? `· ${sourceDuration.toFixed(1)}s` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
                      setSourceUrl(null);
                      setSourceBase64(null);
                      setSourceName(null);
                      setSourceDuration(0);
                    }}
                    className="text-red-500 hover:underline shrink-0"
                  >
                    Clear
                  </button>
                </div>
                <audio controls src={sourceUrl} className="w-full h-9" />
              </div>
            )}

            <div className="space-y-3 pt-1">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-zinc-600 dark:text-zinc-300">Pitch Shift</span>
                  <span className="font-mono tabular-nums text-violet-500">{pitchShift > 0 ? `+${pitchShift}` : pitchShift} st</span>
                </div>
                <input
                  type="range"
                  min={-8}
                  max={8}
                  step={1}
                  value={pitchShift}
                  onChange={(e) => setPitchShift(Number(e.target.value))}
                  className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-zinc-600 dark:text-zinc-300">Studio Reverb</span>
                  <span className="font-mono tabular-nums text-violet-500">{reverb}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={5}
                  value={reverb}
                  onChange={(e) => setReverb(Number(e.target.value))}
                  className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
                />
              </div>
            </div>
          </section>

          {/* Target Voice & Output */}
          <section className="lg:col-span-3 p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 space-y-5">
            <div className="space-y-2">
              <label htmlFor="vc-voice-select" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Target Studio Voice
              </label>
              <div className="flex items-center gap-3">
                <VoiceAvatar voice={selectedVoice} size="md" />
                <select
                  id="vc-voice-select"
                  value={targetVoiceId}
                  onChange={(e) => setTargetVoiceId(e.target.value)}
                  className="flex-1 h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-medium text-zinc-950 dark:text-zinc-100"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} — {v.gender} · {v.accent} ({v.category})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => handleTransform(false)}
                disabled={isTransforming || !sourceBase64}
                className="flex-1 min-w-[200px] h-11 px-5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {isTransforming ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Converting Voice...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4" />
                    <span>{`Convert to ${selectedVoice.name}`}</span>
                  </>
                )}
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="vc-transcript" className="font-medium text-zinc-500 dark:text-zinc-400">
                  Detected Speech (editable)
                </label>
                {transcriptText && (
                  <button
                    type="button"
                    onClick={() => setTranscriptText('')}
                    className="text-red-500 hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
              <textarea
                id="vc-transcript"
                rows={4}
                value={transcriptText}
                onChange={(e) => setTranscriptText(e.target.value)}
                placeholder="Transcribed speech from your uploaded or recorded audio appears here..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950 text-sm text-zinc-950 dark:text-zinc-100 resize-y"
              />
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleTransform(true)}
                  disabled={isTransforming || !transcriptText.trim()}
                  className="h-10 px-5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  {isTransforming ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Re-voicing...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-4 h-4" />
                      <span>Re-voice Edited Text</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {resultBase64 && (
              <div className="p-4 rounded-xl border border-violet-300 dark:border-violet-800/70 bg-violet-50/40 dark:bg-violet-950/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-white">
                    Converted Audio · {selectedVoice.name} ({resultDuration.toFixed(1)}s)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownload('wav')}
                      className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>WAV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload('mp3')}
                      className="h-8 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>MP3</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResultBase64(null);
                        setResultDuration(0);
                      }}
                      aria-label="Delete converted audio"
                      className="h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
                <audio controls src={`data:${resultMimeType};base64,${resultBase64}`} className="w-full h-10" />
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
