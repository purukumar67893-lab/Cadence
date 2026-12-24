import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Fingerprint,
  Info,
  Loader2,
  Mic,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { ACCENT_OPTIONS, LANGUAGE_OPTIONS } from '../data/voices';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import type { VoiceProfile } from '../types/studio';
import {
  AUDIO_FILE_ACCEPT,
  inferAudioMimeType,
  isSupportedAudioFile,
  measureBlobDuration,
  readFileAsBase64,
} from '../utils/audio';

interface VoiceCloningViewProps {
  profiles: VoiceProfile[];
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onProfileCreated: (profile: VoiceProfile) => void;
  onDeleteProfile: (id: string) => Promise<void>;
  onUseProfileInTts: (profileId: string) => void;
  onPromptSignIn: () => void;
}

export function VoiceCloningView({
  profiles,
  isSignedIn,
  getAuthHeaders,
  onProfileCreated,
  onDeleteProfile,
  onUseProfileInTts,
  onPromptSignIn,
}: VoiceCloningViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('English');
  const [gender, setGender] = useState<'Female' | 'Male' | 'Neutral'>('Neutral');
  const [accent, setAccent] = useState('Voice Default');
  const [category, setCategory] = useState('Conversational');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMimeType, setAudioMimeType] = useState<string>('audio/wav');
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number>(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const clonedProfiles = profiles.filter((p) => p.kind === 'clone');

  useEffect(() => {
    previewUrlRef.current = audioPreviewUrl;
  }, [audioPreviewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const setSampleBlob = useCallback(async (blob: Blob, label: string) => {
    try {
      const inferredMime = inferAudioMimeType(blob, label);
      const { base64 } = await readFileAsBase64(blob, label);
      const dur = await measureBlobDuration(blob);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const url = URL.createObjectURL(blob);
      setAudioPreviewUrl(url);
      setFileName(label);
      setAudioDuration(dur);
      setAudioBase64(base64);
      setAudioMimeType(inferredMime);
      setError(null);
      setSuccessMsg(`Loaded "${label}"${dur > 0 ? ` (${dur.toFixed(1)}s)` : ''}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audio sample.');
    }
  }, []);

  const recorder = useAudioRecorder({
    onRecordingComplete: setSampleBlob,
    onError: (msg) => setError(msg),
  });

  const handleFileUpload = async (file?: File | null) => {
    if (!file) return;
    setSuccessMsg(null);
    if (!isSupportedAudioFile(file)) {
      setError('Unsupported file type. Upload a WAV, MP3, M4A, AAC, OGG, FLAC, or WebM audio file.');
      return;
    }
    if (file.size === 0) {
      setError('The selected audio file is empty.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Audio sample must be smaller than 20 MB.');
      return;
    }
    await setSampleBlob(file, file.name);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    await handleFileUpload(file);
  };

  const handleCreateProfile = async () => {
    setError(null);
    setSuccessMsg(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (!consentAccepted) {
      setError('Please confirm voice ownership or explicit speaker permission before creating a profile.');
      return;
    }
    if (!name.trim()) {
      setError('Enter a name for your voice profile.');
      return;
    }
    if (!audioBase64) {
      setError('Upload a reference audio clip or record your voice first.');
      return;
    }

    setIsSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/voice-clone/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          language,
          category,
          gender,
          accent,
          audioBase64,
          mimeType: audioMimeType,
          consentAccepted: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not create voice clone profile.');
      }
      if (data.profile) {
        onProfileCreated(data.profile as VoiceProfile);
        setSuccessMsg(
          `Created private voice profile "${data.profile.name}". You can now use it in Text to Speech, Dialogue, and Audiobooks.`
        );
        setName('');
        setDescription('');
        setConsentAccepted(false);
        setAudioBase64(null);
        setAudioDuration(0);
        setFileName(null);
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        setAudioPreviewUrl(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create voice profile.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePlayStoredRef = async (profileId: string) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/voice-profiles/${encodeURIComponent(profileId)}/audio`, {
        headers,
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch {
      // Ignore playback errors
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="pb-6 border-b border-zinc-200 dark:border-zinc-800 space-y-2">
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
            <Fingerprint className="w-6 h-6 text-violet-500" />
            <span>AI Voice Cloning</span>
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
            Record or upload a clean 5–30 second reference sample to build a private, reusable voice profile tailored to your speaker’s pitch, accent, and cadence.
          </p>
        </div>

        <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/25 text-xs text-blue-950 dark:text-blue-200 flex items-start gap-3">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
          <div className="leading-relaxed">
            <strong>Engine note:</strong> Optional local zero-shot weights (Qwen3-TTS, Chatterbox, LuxTTS) are not installed in this container runtime. Uploaded samples are securely analyzed using Gemini audio profiling to configure the closest expressive voice timbre, accent, and pacing profile, and stored in this studio so you can delete them anytime.
          </div>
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

        {successMsg && (
          <div
            role="status"
            className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-xs flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Reference Capture Card */}
          <section className="p-5 sm:p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                1. Reference Audio Sample
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Quiet environment, single speaker. Supports WAV, MP3, M4A, AAC, OGG, FLAC & WebM.
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept={AUDIO_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const selected = e.target.files?.[0];
                e.target.value = '';
                void handleFileUpload(selected);
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  className={`w-full h-32 rounded-xl border border-dashed flex flex-col items-center justify-center gap-2 transition-colors text-center px-3 ${
                    isDragging
                      ? 'border-violet-500 bg-violet-500/10'
                      : 'border-zinc-300 dark:border-zinc-700 hover:border-violet-500 bg-white dark:bg-zinc-950'
                  }`}
                >
                  <Upload className="w-5 h-5 text-violet-500" />
                  <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    Upload Audio File
                  </span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Click or drop · Max 20 MB
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={recorder.isRecording ? recorder.stopRecording : recorder.startRecording}
                className={`w-full h-32 rounded-xl border flex flex-col items-center justify-center gap-2 transition-colors px-3 ${
                  recorder.isRecording
                    ? 'border-red-500 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                    : 'border-dashed border-zinc-300 dark:border-zinc-700 hover:border-blue-500 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100'
                }`}
              >
                {recorder.isRecording ? (
                  <Square className="w-5 h-5 fill-current" />
                ) : (
                  <Mic className="w-5 h-5 text-blue-500" />
                )}
                <span className="text-xs font-medium">
                  {recorder.isRecording
                    ? `Stop Recording (${recorder.seconds}s)`
                    : 'Record with Mic'}
                </span>
                {recorder.isRecording ? (
                  <div className="w-28 h-1.5 rounded-full bg-red-200 dark:bg-red-900/50 overflow-hidden">
                    <div
                      className="h-full bg-red-500 transition-all duration-75"
                      style={{ width: `${Math.max(8, Math.round(recorder.level * 100))}%` }}
                    />
                  </div>
                ) : (
                  <span className="text-[11px] opacity-75">Speak for 5–20 seconds</span>
                )}
              </button>
            </div>

            {audioPreviewUrl && (
              <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                    {fileName || 'Reference Audio'}
                    {audioDuration > 0 ? ` · ${audioDuration.toFixed(1)}s` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
                      setAudioPreviewUrl(null);
                      setAudioBase64(null);
                      setAudioDuration(0);
                      setFileName(null);
                    }}
                    className="text-red-600 dark:text-red-400 hover:underline shrink-0"
                  >
                    Remove
                  </button>
                </div>
                <audio controls src={audioPreviewUrl} className="w-full h-9" />
              </div>
            )}
          </section>

          {/* Profile Details + Consent */}
          <section className="p-5 sm:p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-4">
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
              2. Voice Profile Details
            </h2>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                  Voice Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={64}
                  placeholder="e.g. Studio Rohan, My Narrator Voice"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                  Description / Speaking Style (optional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Calm, conversational storytelling voice with gentle warmth"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-violet-500 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                    Language
                  </label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                  >
                    {LANGUAGE_OPTIONS.filter((l) => l !== 'Auto-detect').map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                    Accent Hint
                  </label>
                  <select
                    value={accent}
                    onChange={(e) => setAccent(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                  >
                    {ACCENT_OPTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                    Gender Hint
                  </label>
                  <select
                    value={gender}
                    onChange={(e) =>
                      setGender(e.target.value as 'Female' | 'Male' | 'Neutral')
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                  >
                    <option value="Neutral">Auto-detect</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                  >
                    <option value="Conversational">Conversational</option>
                    <option value="Storytelling">Storytelling</option>
                    <option value="Podcast">Podcast</option>
                    <option value="Professional Narration">Professional Narration</option>
                    <option value="Anime">Anime-style Fictional</option>
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 accent-violet-600"
                />
                <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <ShieldCheck className="w-3.5 h-3.5 inline mr-1 text-emerald-500" />
                  I confirm that this recording is my own voice or that I have explicit permission from the speaker, and I will not use it for impersonation or deception.
                </span>
              </label>

              <button
                type="button"
                onClick={handleCreateProfile}
                disabled={isSubmitting || !consentAccepted || !audioBase64 || !name.trim()}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold flex items-center justify-center gap-2 transition-all"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Analyzing & Saving Profile...</span>
                  </>
                ) : (
                  <span>{isSignedIn ? 'Create Voice Profile' : 'Sign In & Create Profile'}</span>
                )}
              </button>
            </div>
          </section>
        </div>

        {/* Saved Cloned Voice Profiles */}
        <section className="space-y-3 pb-6">
          <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
            Saved Private Voice Profiles ({clonedProfiles.length})
          </h2>

          {clonedProfiles.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {isSignedIn
                ? 'No cloned voice profiles saved yet. Record or upload a sample above to create your first private profile.'
                : 'Sign in with Google to save and manage private voice profiles.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {clonedProfiles.map((p) => (
                <article
                  key={p.id}
                  className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white truncate">
                        {p.name}
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {p.gender} · {p.accent} · {p.language}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteProfile(p.id)}
                      aria-label={`Delete voice profile ${p.name}`}
                      className="p-1.5 rounded-md text-zinc-400 hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {p.description}
                  </p>
                  <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                    Matched timbre: {p.geminiVoice} · Consent verified
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    {p.hasReferenceAudio && (
                      <button
                        type="button"
                        onClick={() => handlePlayStoredRef(p.id)}
                        className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Play Reference</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onUseProfileInTts(p.id)}
                      className="h-8 px-3.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
                    >
                      Use in TTS
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
