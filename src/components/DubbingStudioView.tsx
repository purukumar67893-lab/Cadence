import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Globe,
  Loader2,
  Mic,
  Square,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { LANGUAGE_OPTIONS } from '../data/voices';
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

interface DubbingStudioViewProps {
  voices: StudioVoice[];
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onPromptSignIn: () => void;
  onPlayGeneratedAudio: (item: GeneratedAudioItem) => void;
}

const TARGET_LANGUAGES = LANGUAGE_OPTIONS.filter((l) => l !== 'Auto-detect');

export function DubbingStudioView({
  voices,
  isSignedIn,
  getAuthHeaders,
  onPromptSignIn,
  onPlayGeneratedAudio,
}: DubbingStudioViewProps) {
  const [targetLanguage, setTargetLanguage] = useState('Hindi (हिन्दी)');
  const [voiceId, setVoiceId] = useState(
    voices.find((v) => v.id === 'aarav')?.id || voices[0]?.id || 'roger'
  );

  const [sourceBase64, setSourceBase64] = useState<string | null>(null);
  const [sourceMimeType, setSourceMimeType] = useState('audio/wav');
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [sourceDuration, setSourceDuration] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const [detectedSourceLang, setDetectedSourceLang] = useState<string | null>(null);
  const [sourceTranscript, setSourceTranscript] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [dubbedBase64, setDubbedBase64] = useState<string | null>(null);
  const [dubbedMimeType, setDubbedMimeType] = useState('audio/wav');
  const [dubbedDuration, setDubbedDuration] = useState(0);

  const [isDubbing, setIsDubbing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceUrlRef = useRef<string | null>(null);

  const selectedVoice = voices.find((v) => v.id === voiceId) || voices[0];

  useEffect(() => {
    sourceUrlRef.current = sourceUrl;
  }, [sourceUrl]);

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    };
  }, []);

  const loadBlob = useCallback(async (blob: Blob, label: string) => {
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
      setDubbedBase64(null);
      setError(null);
      setNotice(`Loaded "${label}"${dur > 0 ? ` (${dur.toFixed(1)}s)` : ''}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read audio file.');
    }
  }, []);

  const recorder = useAudioRecorder({
    onRecordingComplete: loadBlob,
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
    await loadBlob(file, file.name);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    await handleFileChange(e.dataTransfer.files?.[0]);
  };

  const handleDub = async (reSynthesizeOnly = false) => {
    setError(null);
    setNotice(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (!reSynthesizeOnly && !sourceBase64 && !sourceTranscript.trim()) {
      setError('Upload or record source audio first.');
      return;
    }
    if (reSynthesizeOnly && !translatedText.trim()) {
      setError('Translation script is empty.');
      return;
    }

    setIsDubbing(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/dubbing/dub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          audioBase64: reSynthesizeOnly ? undefined : sourceBase64,
          mimeType: sourceMimeType,
          targetLanguage,
          geminiVoice: selectedVoice.geminiVoice,
          style: selectedVoice.defaultStyle,
          sourceTranscript: sourceTranscript.trim() || undefined,
          overrideTranslation: reSynthesizeOnly ? translatedText.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Dubbing failed.');
      if (data.sourceLanguage) setDetectedSourceLang(data.sourceLanguage);
      if (data.sourceTranscript) setSourceTranscript(data.sourceTranscript);
      if (data.translatedText) setTranslatedText(data.translatedText);
      setDubbedBase64(data.audioBase64 || null);
      setDubbedMimeType(data.mimeType || 'audio/wav');
      setDubbedDuration(Number(data.durationSeconds) || 0);
      setNotice(`Dubbed into ${targetLanguage} with ${selectedVoice.name}.`);

      if (data.audioBase64) {
        onPlayGeneratedAudio({
          id: `dub-${Date.now()}`,
          mode: 'dubbing',
          title: `Dubbed (${targetLanguage.split(' ')[0]}) · ${selectedVoice.name}`,
          text: data.translatedText || '',
          voiceId: selectedVoice.id,
          voiceName: selectedVoice.name,
          model: 'gemini-3.8-flash-tts',
          style: `Dubbing in ${targetLanguage}`,
          characterCount: (data.translatedText || '').length,
          durationSeconds: Number(data.durationSeconds) || 0,
          createdAt: new Date().toISOString(),
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to dub audio.');
    } finally {
      setIsDubbing(false);
    }
  };

  const handleDownload = async (format: 'wav' | 'mp3') => {
    if (!dubbedBase64) return;
    try {
      if (format === 'wav' && dubbedMimeType.includes('wav')) {
        downloadBase64Direct(dubbedBase64, 'audio/wav', 'cadence-dubbed-audio.wav');
      } else {
        await downloadConvertedAudio({
          audioBase64: dubbedBase64,
          mimeType: dubbedMimeType,
          outputFormat: format,
          filenameBase: 'cadence-dubbed-audio',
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
            <Globe className="w-6 h-6 text-indigo-400" />
            <span>Dubbing Studio</span>
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
            Upload or record speech in any language, transcribe it automatically, translate it while preserving tone, and synthesize a natural dubbed voice track.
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
          {/* Source Input & Controls */}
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
                    : 'border-dashed border-zinc-300 dark:border-zinc-700 hover:border-indigo-500 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100'
                }`}
              >
                {recorder.isRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4 text-indigo-500" />}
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
                    {sourceName || 'Source'} {sourceDuration > 0 ? `· ${sourceDuration.toFixed(1)}s` : ''}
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

            <div>
              <label htmlFor="dub-lang" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Target Dubbing Language
              </label>
              <select
                id="dub-lang"
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              >
                {TARGET_LANGUAGES.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="dub-voice" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Dubbing Voice
              </label>
              <select
                id="dub-voice"
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              >
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {v.accent} ({v.gender})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => handleDub(false)}
              disabled={isDubbing || (!sourceBase64 && !sourceTranscript.trim())}
              className="w-full h-11 px-5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {isDubbing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Transcribing & Dubbing...</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4" />
                  <span>Translate & Dub Audio</span>
                </>
              )}
            </button>
          </section>

          {/* Transcript + Translation + Dubbed Output */}
          <section className="lg:col-span-3 p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="dub-source-txt" className="font-medium text-zinc-500 dark:text-zinc-400">
                  Original Transcript {detectedSourceLang ? `· ${detectedSourceLang}` : ''}
                </label>
                {sourceTranscript && (
                  <button type="button" onClick={() => setSourceTranscript('')} className="text-red-500 hover:underline">
                    Clear
                  </button>
                )}
              </div>
              <textarea
                id="dub-source-txt"
                rows={3}
                value={sourceTranscript}
                onChange={(e) => setSourceTranscript(e.target.value)}
                placeholder="Original detected speech (or paste text directly to dub without uploading audio)..."
                className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950 text-xs leading-relaxed text-zinc-950 dark:text-zinc-100 resize-y"
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="dub-translated-txt" className="font-medium text-zinc-500 dark:text-zinc-400">
                  Translated Script · {targetLanguage} (editable)
                </label>
                {translatedText && (
                  <button
                    type="button"
                    onClick={() => setTranslatedText('')}
                    className="text-red-500 hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
              <textarea
                id="dub-translated-txt"
                rows={4}
                value={translatedText}
                onChange={(e) => setTranslatedText(e.target.value)}
                placeholder="Natural translated script will appear here..."
                className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950 text-sm leading-relaxed text-zinc-950 dark:text-zinc-100 resize-y"
              />
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleDub(true)}
                  disabled={isDubbing || !translatedText.trim()}
                  className="h-10 px-5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {isDubbing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Re-Dubbing Script...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-4 h-4" />
                      <span>Re-Dub Edited Script</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {dubbedBase64 && (
              <div className="p-4 rounded-xl border border-violet-300 dark:border-violet-800/70 bg-violet-50/40 dark:bg-violet-950/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-white">
                    Dubbed Audio · {targetLanguage} ({dubbedDuration.toFixed(1)}s)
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
                        setDubbedBase64(null);
                        setDubbedDuration(0);
                      }}
                      aria-label="Delete dubbed audio"
                      className="h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
                <audio controls src={`data:${dubbedMimeType};base64,${dubbedBase64}`} className="w-full h-10" />
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
