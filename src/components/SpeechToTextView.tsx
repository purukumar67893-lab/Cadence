import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  Captions,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  Mic,
  Square,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { LANGUAGE_OPTIONS } from '../data/voices';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import type { TranscriptRecord, TranscriptSegment } from '../types/studio';
import {
  AUDIO_FILE_ACCEPT,
  buildSrtFromSegments,
  formatTimecode,
  inferAudioMimeType,
  isSupportedAudioFile,
  measureBlobDuration,
  readFileAsBase64,
  triggerBlobDownload,
} from '../utils/audio';

interface SpeechToTextViewProps {
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onPromptSignIn: () => void;
}

export function SpeechToTextView({
  isSignedIn,
  getAuthHeaders,
  onPromptSignIn,
}: SpeechToTextViewProps) {
  const [language, setLanguage] = useState('Auto-detect');
  const [title, setTitle] = useState('');
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMimeType, setAudioMimeType] = useState('audio/wav');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const [playbackTime, setPlaybackTime] = useState(0);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [activeTranscriptId, setActiveTranscriptId] = useState<string | null>(null);
  const [transcriptText, setTranscriptText] = useState('');
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [savedTranscripts, setSavedTranscripts] = useState<TranscriptRecord[]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    audioUrlRef.current = audioUrl;
  }, [audioUrl]);

  const loadSaved = async () => {
    if (!isSignedIn) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/stt/transcripts', { headers });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.transcripts)) setSavedTranscripts(data.transcripts);
    } catch {
      // Ignore load failure
    }
  };

  useEffect(() => {
    void loadSaved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  useEffect(() => {
    return () => {
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

  const setAudioBlob = useCallback(async (blob: Blob, label: string) => {
    try {
      const inferredMime = inferAudioMimeType(blob, label);
      const { base64 } = await readFileAsBase64(blob, label);
      const dur = await measureBlobDuration(blob);
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
      setFileName(label);
      setAudioDuration(dur);
      setTitle((prev) => prev.trim() || label.replace(/\.[^.]+$/, ''));
      setAudioBase64(base64);
      setAudioMimeType(inferredMime);
      setError(null);
      setNotice(`Loaded "${label}"${dur > 0 ? ` (${dur.toFixed(1)}s)` : ''}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read audio file.');
    }
  }, []);

  const recorder = useAudioRecorder({
    onRecordingComplete: setAudioBlob,
    onError: (msg) => setError(msg),
  });

  const handleFileChange = async (file?: File | null) => {
    if (!file) return;
    setNotice(null);
    if (!isSupportedAudioFile(file)) {
      setError('Unsupported file format. Please upload WAV, MP3, M4A, AAC, OGG, FLAC, or WebM audio.');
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
    await setAudioBlob(file, file.name);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    await handleFileChange(e.dataTransfer.files?.[0]);
  };

  const handleTranscribe = async () => {
    setError(null);
    setNotice(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (!audioBase64) {
      setError('Upload or record audio first.');
      return;
    }

    setIsTranscribing(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/stt/transcribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          audioBase64,
          mimeType: audioMimeType,
          language,
          title: title.trim() || fileName || 'Audio Transcript',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Transcription failed.');
      if (data.transcript) {
        const rec = data.transcript as TranscriptRecord;
        setActiveTranscriptId(rec.id);
        setTranscriptText(rec.transcriptText);
        setSegments(rec.segments || []);
        setSavedTranscripts((prev) => [rec, ...prev]);
        setNotice('Transcription complete.');
      }
      if (data.audioBase64) {
        if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
        setAudioUrl(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleSeek = (sec: number) => {
    const el = audioPlayerRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, sec);
    el.play().catch(() => {});
  };

  const handleCopy = async () => {
    if (!transcriptText) return;
    await navigator.clipboard.writeText(transcriptText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadTxt = () => {
    if (!transcriptText) return;
    triggerBlobDownload(
      new Blob([transcriptText], { type: 'text/plain;charset=utf-8' }),
      `${(title || 'cadence-transcript').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`
    );
  };

  const handleDownloadSrt = () => {
    if (!transcriptText) return;
    const srt = buildSrtFromSegments(segments, transcriptText);
    triggerBlobDownload(
      new Blob([srt], { type: 'text/plain;charset=utf-8' }),
      `${(title || 'cadence-transcript').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.srt`
    );
  };

  const handleLoadSaved = async (rec: TranscriptRecord) => {
    setActiveTranscriptId(rec.id);
    setTitle(rec.title);
    setTranscriptText(rec.transcriptText);
    setSegments(rec.segments || []);
    setError(null);
    if (rec.hasAudio) {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/stt/transcripts/${encodeURIComponent(rec.id)}/audio`, {
          headers,
        });
        if (res.ok) {
          const blob = await res.blob();
          if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
          setAudioUrl(URL.createObjectURL(blob));
        }
      } catch {
        // Ignore
      }
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/stt/transcripts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      setSavedTranscripts((prev) => prev.filter((r) => r.id !== id));
      if (activeTranscriptId === id) {
        setActiveTranscriptId(null);
        setTranscriptText('');
        setSegments([]);
      }
    } catch {
      // Ignore
    }
  };

  const handleDeleteCurrentOutput = async () => {
    const idToDelete = activeTranscriptId;
    setActiveTranscriptId(null);
    setTranscriptText('');
    setSegments([]);
    setNotice(null);
    if (idToDelete) {
      await handleDeleteSaved(idToDelete);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="pb-6 border-b border-zinc-200 dark:border-zinc-800 space-y-2">
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
            <Captions className="w-6 h-6 text-indigo-500" />
            <span>Speech to Text</span>
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
            Upload or record audio in English, Hindi, Japanese, Arabic, or any supported language. Powered by Gemini 3.5 Transcribe with synchronized timestamps and SRT export.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && !error && (
          <div
            role="status"
            className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-xs flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Input Panel */}
          <section className="lg:col-span-2 p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept={AUDIO_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const selected = e.target.files?.[0];
                e.target.value = '';
                void handleFileChange(selected);
              }}
            />

            <div className="grid grid-cols-2 gap-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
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
                  <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    Upload Audio
                  </span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    WAV, MP3, M4A...
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={recorder.isRecording ? recorder.stopRecording : recorder.startRecording}
                className={`w-full h-28 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition-colors px-2 ${
                  recorder.isRecording
                    ? 'border-red-500 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                    : 'border-dashed border-zinc-300 dark:border-zinc-700 hover:border-blue-500 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100'
                }`}
              >
                {recorder.isRecording ? (
                  <Square className="w-4 h-4 fill-current" />
                ) : (
                  <Mic className="w-4 h-4 text-blue-500" />
                )}
                <span className="text-xs font-medium">
                  {recorder.isRecording ? `Stop (${recorder.seconds}s)` : 'Record Mic'}
                </span>
                {recorder.isRecording ? (
                  <div className="w-20 h-1.5 rounded-full bg-red-200 dark:bg-red-900/50 overflow-hidden">
                    <div
                      className="h-full bg-red-500 transition-all duration-75"
                      style={{ width: `${Math.max(8, Math.round(recorder.level * 100))}%` }}
                    />
                  </div>
                ) : (
                  <span className="text-[10px] opacity-75">Live capture</span>
                )}
              </button>
            </div>

            {audioUrl && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-200 truncate">
                    {fileName || 'Audio Clip'}
                    {audioDuration > 0 ? ` · ${audioDuration.toFixed(1)}s` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
                      setAudioUrl(null);
                      setAudioBase64(null);
                      setAudioDuration(0);
                      setFileName(null);
                    }}
                    className="text-red-500 hover:underline shrink-0"
                  >
                    Clear
                  </button>
                </div>
                <audio
                  ref={audioPlayerRef}
                  controls
                  src={audioUrl}
                  onTimeUpdate={(e) => setPlaybackTime(e.currentTarget.currentTime)}
                  className="w-full h-9"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Transcript Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Interview Clip #4"
                className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Spoken Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              >
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleTranscribe}
              disabled={isTranscribing || !audioBase64}
              className="w-full h-11 px-5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {isTranscribing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Transcribing...</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4" />
                  <span>Transcribe Audio</span>
                </>
              )}
            </button>
          </section>

          {/* Transcript Output Panel */}
          <section className="lg:col-span-3 p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                Editable Transcript
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!transcriptText}
                  className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  disabled={!transcriptText}
                  className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>TXT</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSrt}
                  disabled={!transcriptText}
                  className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>SRT</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleDeleteCurrentOutput();
                  }}
                  disabled={!transcriptText && segments.length === 0}
                  aria-label="Delete transcript output"
                  title="Delete output"
                  className="h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>

            <textarea
              rows={8}
              value={transcriptText}
              onChange={(e) => setTranscriptText(e.target.value)}
              placeholder="Your transcribed speech will appear here — edit freely before copying or downloading."
              className="w-full px-3.5 py-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950 text-sm leading-relaxed text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-violet-500 resize-y"
            />

            {segments.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Synchronized Timestamps (click any line to seek)
                </div>
                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {segments.map((seg, i) => {
                    const isActive =
                      playbackTime >= seg.startSec &&
                      playbackTime <=
                        (seg.endSec > seg.startSec ? seg.endSec : seg.startSec + 3);
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => handleSeek(seg.startSec)}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-start gap-3 ${
                          isActive
                            ? 'bg-violet-500/15 text-violet-900 dark:text-violet-100 border border-violet-500/40'
                            : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 border border-transparent'
                        }`}
                      >
                        <span className="font-mono tabular-nums text-violet-600 dark:text-violet-400 shrink-0">
                          {formatTimecode(seg.startSec)}
                        </span>
                        <span className="leading-relaxed">{seg.text}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Saved Transcripts */}
        {savedTranscripts.length > 0 && (
          <section className="space-y-3 pb-6">
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
              Saved Transcripts ({savedTranscripts.length})
            </h2>
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900/40">
              {savedTranscripts.map((rec) => (
                <div
                  key={rec.id}
                  className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-zinc-50 dark:hover:bg-zinc-900/70"
                >
                  <button
                    type="button"
                    onClick={() => handleLoadSaved(rec)}
                    className="text-left min-w-0 flex-1"
                  >
                    <div className="text-sm font-medium text-zinc-950 dark:text-zinc-100 truncate">
                      {rec.title}
                      <span className="text-zinc-400 font-normal"> · {rec.language}</span>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {rec.transcriptText}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSaved(rec.id)}
                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0"
                    aria-label={`Delete transcript ${rec.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
