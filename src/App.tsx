import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { AudioEffectsStudioView } from './components/AudioEffectsStudioView';
import { AudiobookGeneratorView } from './components/AudiobookGeneratorView';
import { CustomVoiceModal } from './components/CustomVoiceModal';
import { DashboardView } from './components/DashboardView';
import { DialogueStudioView } from './components/DialogueStudioView';
import { DubbingStudioView } from './components/DubbingStudioView';
import { HistoryView } from './components/HistoryView';
import { MyVoicesView } from './components/MyVoicesView';
import { PodcastStudioView } from './components/PodcastStudioView';
import { ProjectsView } from './components/ProjectsView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { SoundEffectsView } from './components/SoundEffectsView';
import { SpeechToTextView } from './components/SpeechToTextView';
import { StoriesEditorView } from './components/StoriesEditorView';
import { TextToSpeechView } from './components/TextToSpeechView';
import { TopBar } from './components/TopBar';
import { VoiceAgentsView } from './components/VoiceAgentsView';
import { VoiceChangerView } from './components/VoiceChangerView';
import { VoiceCloningView } from './components/VoiceCloningView';
import { VoiceDesignView } from './components/VoiceDesignView';
import { VoiceLibraryView } from './components/VoiceLibraryView';
import { VoicePickerModal } from './components/VoicePickerModal';
import { SCRIPT_STARTERS, STUDIO_VOICES } from './data/voices';
import type {
  DialogueLine,
  DialogueSpeakerConfig,
  GeneratedAudioItem,
  StudioView,
  StudioVoice,
  TtsGenerationSettings,
  UserStudioSettings,
  VoiceCategory,
  VoiceProfile,
} from './types/studio';
import { fetchServerAudioAsBase64 } from './utils/audio';
import { AudioLines, Home, Library, RefreshCw, Waves } from 'lucide-react';

const HISTORY_STORAGE_KEY = 'cadence_studio_history_v1';
const THEME_STORAGE_KEY = 'cadence_studio_theme_v1';
const CUSTOM_VOICES_STORAGE_KEY = 'cadence_custom_voices_v1';
const FAVORITE_VOICES_STORAGE_KEY = 'cadence_favorite_voices_v1';

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved ? saved === 'dark' : true; // Dark-first studio aesthetic
    } catch {
      return true;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [isDark]);

  const [activeView, setActiveView] = useState<StudioView>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [voicePickerOpen, setVoicePickerOpen] = useState(false);
  const [customVoiceModalOpen, setCustomVoiceModalOpen] = useState(false);

  const [voiceProfiles, setVoiceProfiles] = useState<VoiceProfile[]>([]);
  const [studioSettings, setStudioSettings] = useState<UserStudioSettings>({
    defaultLanguage: 'Auto-detect',
    defaultExportFormat: 'mp3',
    defaultTheme: 'dark',
    defaultVoiceId: 'roger',
    audioQuality: 'high',
    showAiDisclosure: true,
  });

  // Unlimited user-created custom AI voices persisted in localStorage
  const [customVoices, setCustomVoices] = useState<StudioVoice[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_VOICES_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as StudioVoice[]) : [];
    } catch {
      return [];
    }
  });

  const [favoriteVoiceIds, setFavoriteVoiceIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITE_VOICES_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        FAVORITE_VOICES_STORAGE_KEY,
        JSON.stringify(favoriteVoiceIds)
      );
    } catch {
      // Ignore storage failures
    }
  }, [favoriteVoiceIds]);

  const handleToggleFavoriteVoice = (voiceId: string) => {
    setFavoriteVoiceIds((prev) =>
      prev.includes(voiceId) ? prev.filter((id) => id !== voiceId) : [voiceId, ...prev]
    );
  };

  const serverProfileVoices = useMemo<StudioVoice[]>(
    () =>
      voiceProfiles.map((p) => ({
        id: p.id,
        name: p.name,
        geminiVoice: p.geminiVoice,
        category: (p.category as VoiceCategory) || 'Conversational',
        accent: p.accent,
        gender: p.gender,
        ageRange: p.ageRange,
        toneSummary: p.toneSummary,
        defaultStyle: p.defaultStyle,
        description: p.description,
        sampleText: p.sampleText,
        monogramBg:
          p.kind === 'clone'
            ? 'bg-purple-600 text-white'
            : 'bg-blue-600 text-white',
        isCustom: true,
        profileKind: p.kind,
        language: p.language,
        hasReferenceAudio: p.hasReferenceAudio,
        consentAcceptedAt: p.consentAcceptedAt,
      })),
    [voiceProfiles]
  );

  const allVoices = useMemo<StudioVoice[]>(() => {
    const seen = new Set<string>();
    const combined: StudioVoice[] = [];
    for (const v of [...serverProfileVoices, ...customVoices, ...STUDIO_VOICES]) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      combined.push(v);
    }
    return combined;
  }, [serverProfileVoices, customVoices]);

  useEffect(() => {
    try {
      localStorage.setItem(
        CUSTOM_VOICES_STORAGE_KEY,
        JSON.stringify(customVoices)
      );
    } catch {
      // Ignore storage failures
    }
  }, [customVoices]);

  // Register any stored custom voices with the backend on mount
  useEffect(() => {
    for (const v of customVoices) {
      fetch('/api/voices/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: v.id,
          name: v.name,
          geminiVoice: v.geminiVoice,
          defaultStyle: v.defaultStyle,
          accent: v.accent,
          category: v.category,
        }),
      }).catch(() => {
        // Best-effort sync
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    return {};
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [vpRes, histRes, setRes] = await Promise.all([
          fetch('/api/voice-profiles'),
          fetch('/api/history'),
          fetch('/api/settings'),
        ]);
        if (vpRes.ok) {
          const vpData = await vpRes.json();
          if (Array.isArray(vpData.profiles)) {
            setVoiceProfiles(vpData.profiles as VoiceProfile[]);
          }
        }
        if (histRes.ok) {
          const hData = await histRes.json();
          if (Array.isArray(hData.items) && hData.items.length > 0) {
            setHistory((prev) => {
              const localMap = new Map(prev.map((i) => [i.id, i]));
              const merged: GeneratedAudioItem[] = (hData.items as Array<Record<string, unknown>>).map((row) => {
                const id = String(row.id);
                const existing = localMap.get(id);
                return {
                  id,
                  mode: (row.mode as GeneratedAudioItem['mode']) || 'single',
                  title: String(row.title || ''),
                  text: String(row.text || ''),
                  voiceId: String(row.voiceId || 'roger'),
                  voiceName: String(row.voiceName || 'Roger'),
                  secondaryVoiceName: row.secondaryVoiceName ? String(row.secondaryVoiceName) : undefined,
                  model: String(row.model || 'gemini-3.8-flash-tts'),
                  style: String(row.style || ''),
                  characterCount: Number(row.characterCount) || 0,
                  durationSeconds: Number(row.durationSeconds) || 0,
                  createdAt: String(row.createdAt || new Date().toISOString()),
                  mimeType: String(row.mimeType || 'audio/wav'),
                  audioBase64: existing?.audioBase64,
                  hasServerAudio: Boolean(row.hasAudio),
                  isFavorite: Boolean(row.isFavorite),
                };
              });
              const seenIds = new Set<string>();
              const deduped: GeneratedAudioItem[] = [];
              for (const entry of [...merged, ...prev]) {
                if (!seenIds.has(entry.id)) {
                  seenIds.add(entry.id);
                  deduped.push(entry);
                }
              }
              return deduped.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            });
          }
        }
        if (setRes.ok) {
          const sData = await setRes.json();
          if (sData.settings) {
            setStudioSettings(sData.settings as UserStudioSettings);
          }
        }
      } catch {
        // Non-blocking sync
      }
    })();
  }, []);

  const noop = useCallback(() => {}, []);

  // Single-speaker TTS state (defaulting to Roger - Laid-Back, Casual, Resonant)
  const [ttsText, setTtsText] = useState<string>(SCRIPT_STARTERS[0].text);
  const [ttsSettings, setTtsSettings] = useState<TtsGenerationSettings>({
    voiceId: STUDIO_VOICES[0].id,
    model: 'gemini-3.8-flash-tts',
    language: 'Auto-detect',
    accent: 'Voice Default',
    emotion: 'Laid-Back & Casual',
    style: STUDIO_VOICES[0].defaultStyle,
    pace: 1.0,
    pitch: 0,
    stability: 55,
    similarity: 75,
    expressiveness: 55,
  });
  const [isGeneratingTts, setIsGeneratingTts] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);

  // Dual-speaker Dialogue state
  const [speakerA, setSpeakerA] = useState<DialogueSpeakerConfig>({
    label: 'Roger',
    voiceId: 'roger',
    language: 'English',
    accent: 'American',
    emotion: 'Laid-Back & Casual',
    style: 'Laid-back, casual, resonant podcast host',
  });
  const [speakerB, setSpeakerB] = useState<DialogueSpeakerConfig>({
    label: 'Aria',
    voiceId: 'aria',
    language: 'English',
    accent: 'American',
    emotion: 'Warm & Friendly',
    style: 'Curious, articulate co-host',
  });
  const [dialogueLines, setDialogueLines] = useState<DialogueLine[]>([
    {
      id: 'd-1',
      speaker: 'A',
      text: 'Welcome back to Soundstage! <breath> Today we are testing real-time dual-speaker synthesis right inside the studio.',
    },
    {
      id: 'd-2',
      speaker: 'B',
      text: '|Yeah|, and what really stands out is how relaxed and natural the pacing feels between turns <laugh>.',
    },
  ]);
  const [isGeneratingDialogue, setIsGeneratingDialogue] = useState(false);
  const [dialogueError, setDialogueError] = useState<string | null>(null);

  // History & Active Player state
  const [history, setHistory] = useState<GeneratedAudioItem[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as GeneratedAudioItem[];
      const seen = new Set<string>();
      return parsed.filter((item) => {
        if (!item?.id || seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
    } catch {
      return [];
    }
  });
  const [activeTrack, setActiveTrack] = useState<GeneratedAudioItem | null>(
    () => history[0] ?? null
  );
  const [autoPlaySignal, setAutoPlaySignal] = useState<number>(0);

  useEffect(() => {
    try {
      const trimmed = history.slice(0, 8);
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      try {
        const metaOnly = history.slice(0, 15).map((item) => ({
          ...item,
          audioBase64: undefined,
        }));
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(metaOnly));
      } catch {
        // Ignore
      }
    }
  }, [history]);

  // Voice sample preview player (with in-memory cache)
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewCacheRef = useRef<Record<string, string>>({});
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const [playingPreviewVoiceId, setPlayingPreviewVoiceId] = useState<string | null>(
    null
  );

  const stopPreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setPlayingPreviewVoiceId(null);
  };

  const handlePreviewVoice = async (voice: StudioVoice) => {
    if (playingPreviewVoiceId === voice.id) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();

    const playBase64 = (b64: string) => {
      const audio = new Audio(`data:audio/wav;base64,${b64}`);
      previewAudioRef.current = audio;
      setPlayingPreviewVoiceId(voice.id);
      audio.onended = () => setPlayingPreviewVoiceId(null);
      audio.onerror = () => setPlayingPreviewVoiceId(null);
      audio.play().catch(() => setPlayingPreviewVoiceId(null));
    };

    if (previewCacheRef.current[voice.id]) {
      playBase64(previewCacheRef.current[voice.id]);
      return;
    }

    setPreviewingVoiceId(voice.id);
    setTtsError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/tts/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          text: voice.sampleText,
          voiceId: voice.id,
          geminiVoice: voice.geminiVoice,
          model: 'gemini-3.8-flash-tts',
          style: voice.defaultStyle,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Voice preview failed.');
      }
      if (data.audioBase64) {
        previewCacheRef.current[voice.id] = data.audioBase64;
        playBase64(data.audioBase64);
      }
    } catch (err) {
      setTtsError(
        err instanceof Error ? err.message : 'Unable to preview voice.'
      );
    } finally {
      setPreviewingVoiceId(null);
    }
  };

  const pushGeneratedTrack = (item: GeneratedAudioItem) => {
    const alreadyInHistory = history.some((i) => i.id === item.id);
    setHistory((prev) => [item, ...prev.filter((i) => i.id !== item.id)]);
    setActiveTrack(item);
    setAutoPlaySignal((n) => n + 1);

    // Best-effort persist to server SQLite history
    if (item.audioBase64 && !alreadyInHistory) {
      void (async () => {
        try {
          const headers = await getAuthHeaders();
          await fetch('/api/history', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({
              id: item.id,
              mode: item.mode,
              title: item.title,
              text: item.text,
              voiceId: item.voiceId,
              voiceName: item.voiceName,
              secondaryVoiceName: item.secondaryVoiceName,
              model: item.model,
              style: item.style,
              characterCount: item.characterCount,
              durationSeconds: item.durationSeconds,
              audioBase64: item.audioBase64,
              mimeType: item.mimeType,
            }),
          });
        } catch {
          // Local copy remains active
        }
      })();
    }
  };

  const handlePlayHistoryItem = async (item: GeneratedAudioItem) => {
    if (item.audioBase64) {
      setActiveTrack(item);
      setAutoPlaySignal((n) => n + 1);
      return;
    }
    if (item.hasServerAudio) {
      try {
        const headers = await getAuthHeaders();
        const loaded = await fetchServerAudioAsBase64(
          `/api/history/${encodeURIComponent(item.id)}/audio`,
          headers
        );
        const hydrated = { ...item, audioBase64: loaded.base64, mimeType: loaded.mimeType };
        setHistory((prev) => prev.map((i) => (i.id === item.id ? hydrated : i)));
        setActiveTrack(hydrated);
        setAutoPlaySignal((n) => n + 1);
      } catch {
        setTtsError('Could not load saved audio from history.');
      }
    }
  };

  const handleToggleFavoriteHistory = async (item: GeneratedAudioItem) => {
    const nextFav = !item.isFavorite;
    setHistory((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, isFavorite: nextFav } : i))
    );
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/history/${encodeURIComponent(item.id)}/favorite`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ isFavorite: nextFav }),
      });
    } catch {
      // Ignore
    }
  };

  const handleGenerateTts = async () => {
    const trimmed = ttsText.trim();
    if (!trimmed || isGeneratingTts) return;

    const currentVoice =
      allVoices.find((v) => v.id === ttsSettings.voiceId) || allVoices[0];

    stopPreviewAudio();
    setIsGeneratingTts(true);
    setTtsError(null);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/tts/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          text: trimmed,
          voiceId: ttsSettings.voiceId,
          geminiVoice: currentVoice?.geminiVoice,
          model: ttsSettings.model,
          language: ttsSettings.language,
          accent: ttsSettings.accent,
          emotion: ttsSettings.emotion,
          style: ttsSettings.style,
          pace: ttsSettings.pace,
          pitch: ttsSettings.pitch || 0,
          stability: ttsSettings.stability,
          similarity: ttsSettings.similarity,
          expressiveness: ttsSettings.expressiveness,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Speech generation failed.');
      }

      const item: GeneratedAudioItem = {
        id: `gen-${Date.now()}`,
        mode: 'single',
        title:
          trimmed.slice(0, 48) + (trimmed.length > 48 ? '...' : ''),
        text: trimmed,
        voiceId: data.voiceId || ttsSettings.voiceId,
        voiceName: data.voiceName || currentVoice?.name || 'Roger',
        model: data.model || ttsSettings.model,
        style: data.style || ttsSettings.style,
        characterCount: data.characterCount || trimmed.length,
        durationSeconds: data.durationSeconds || 0,
        createdAt: new Date().toISOString(),
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
      };

      pushGeneratedTrack(item);
    } catch (err) {
      setTtsError(
        err instanceof Error ? err.message : 'Failed to synthesize speech.'
      );
    } finally {
      setIsGeneratingTts(false);
    }
  };

  const handleGenerateDialogue = async () => {
    const validLines = dialogueLines.filter((l) => l.text.trim().length > 0);
    if (validLines.length === 0 || isGeneratingDialogue) return;

    const voiceObjA = allVoices.find((v) => v.id === speakerA.voiceId);
    const voiceObjB = allVoices.find((v) => v.id === speakerB.voiceId);

    stopPreviewAudio();
    setIsGeneratingDialogue(true);
    setDialogueError(null);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/tts/dialogue', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          speakerA: {
            ...speakerA,
            geminiVoice: voiceObjA?.geminiVoice,
          },
          speakerB: {
            ...speakerB,
            geminiVoice: voiceObjB?.geminiVoice,
          },
          lines: validLines.map((l) => ({ speaker: l.speaker, text: l.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Dialogue synthesis failed.');
      }

      const combinedScript = validLines
        .map((l) => {
          const name = l.speaker === 'A' ? speakerA.label : speakerB.label;
          return `${name}: ${l.text.trim()}`;
        })
        .join('\n');

      const item: GeneratedAudioItem = {
        id: `dlg-${Date.now()}`,
        mode: 'dialogue',
        title: `${speakerA.label} & ${speakerB.label} Dialogue`,
        text: combinedScript,
        voiceId: speakerA.voiceId,
        voiceName: speakerA.label,
        secondaryVoiceName: speakerB.label,
        model: 'gemini-3.8-flash-tts',
        style: `${speakerA.style} / ${speakerB.style}`,
        characterCount: data.characterCount || combinedScript.length,
        durationSeconds: data.durationSeconds || 0,
        createdAt: new Date().toISOString(),
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
      };

      pushGeneratedTrack(item);
    } catch (err) {
      setDialogueError(
        err instanceof Error ? err.message : 'Failed to synthesize dialogue.'
      );
    } finally {
      setIsGeneratingDialogue(false);
    }
  };

  const handleSelectVoice = (voice: StudioVoice) => {
    setTtsError(null);
    setTtsSettings((prev) => ({
      ...prev,
      voiceId: voice.id,
      style: voice.defaultStyle,
      accent:
        voice.isCustom && voice.accent
          ? voice.accent
          : prev.accent,
      language:
        voice.accent.includes('Hindi') && prev.language === 'Auto-detect'
          ? 'Hindi (हिन्दी)'
          : prev.language,
    }));
  };

  const handleUseVoiceFromLibrary = (voice: StudioVoice) => {
    handleSelectVoice(voice);
    const trimmed = ttsText.trim();
    const isStarterOrSample =
      trimmed.length === 0 ||
      SCRIPT_STARTERS.some((s) => s.text.trim() === trimmed) ||
      allVoices.some((v) => v.sampleText.trim() === trimmed);

    if (isStarterOrSample && voice.sampleText) {
      setTtsText(voice.sampleText);
    }
    setActiveView('tts');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCreateCustomVoice = (newVoice: StudioVoice) => {
    setCustomVoices((prev) => [newVoice, ...prev]);
    handleSelectVoice(newVoice);

    fetch('/api/voices/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: newVoice.id,
        name: newVoice.name,
        geminiVoice: newVoice.geminiVoice,
        defaultStyle: newVoice.defaultStyle,
        accent: newVoice.accent,
        category: newVoice.category,
      }),
    }).catch(() => {
      // Handled via local state + geminiVoice fallback
    });
  };

  const handleDeleteCustomVoice = (id: string) => {
    setCustomVoices((prev) => prev.filter((v) => v.id !== id));
    setVoiceProfiles((prev) => prev.filter((p) => p.id !== id));
    if (ttsSettings.voiceId === id) {
      handleSelectVoice(STUDIO_VOICES[0]);
    }
    fetch(`/api/voices/custom/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).catch(() => {});
    if (id.startsWith('custom-')) {
      void (async () => {
        const headers = await getAuthHeaders();
        await fetch(`/api/voice-profiles/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers,
        }).catch(() => {});
      })();
    }
  };

  const handleDeleteVoiceProfile = async (id: string) => {
    setVoiceProfiles((prev) => prev.filter((p) => p.id !== id));
    if (ttsSettings.voiceId === id) handleSelectVoice(STUDIO_VOICES[0]);
    const headers = await getAuthHeaders();
    await fetch(`/api/voice-profiles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
    }).catch(() => {});
  };

  const handleSaveStudioSettings = async (next: UserStudioSettings) => {
    setStudioSettings(next);
    const headers = await getAuthHeaders();
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(next),
    }).catch(() => {});
  };

  const handleDeleteHistoryItem = (id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
    if (activeTrack?.id === id) {
      setActiveTrack(null);
    }
    void (async () => {
      const headers = await getAuthHeaders();
      await fetch(`/api/history/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      }).catch(() => {});
    })();
  };

  const handleClearAllHistory = () => {
    const idsToDelete = history.map((item) => item.id);
    setHistory([]);
    setActiveTrack(null);
    if (idsToDelete.length > 0) {
      void (async () => {
        const headers = await getAuthHeaders();
        await Promise.allSettled(
          idsToDelete.map((id) =>
            fetch(`/api/history/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              headers,
            })
          )
        );
      })();
    }
  };

  const savedVoicesForHome = useMemo(() => {
    const customAndFav = allVoices.filter(
      (v) => v.isCustom || favoriteVoiceIds.includes(v.id)
    );
    return customAndFav;
  }, [allVoices, favoriteVoiceIds]);

  const currentTrackIndex = activeTrack
    ? history.findIndex((i) => i.id === activeTrack.id)
    : -1;
  const hasPrevTrack = currentTrackIndex >= 0 && currentTrackIndex < history.length - 1;
  const hasNextTrack = currentTrackIndex > 0;

  const handleRegenerateFromPlayer = (track: GeneratedAudioItem) => {
    if (track.mode === 'single') {
      setTtsText(track.text);
      setTtsSettings((prev) => ({
        ...prev,
        voiceId: track.voiceId,
        model:
          track.model === 'gemini-3.8-flash-lite-tts'
            ? 'gemini-3.8-flash-lite-tts'
            : 'gemini-3.8-flash-tts',
        style: track.style,
      }));
      setTtsError(null);
      setActiveView('tts');
    } else if (track.mode === 'changer') {
      setActiveView('changer');
    } else if (track.mode === 'dubbing') {
      setActiveView('dubbing');
    } else if (track.mode === 'sfx') {
      setActiveView('sfx');
    } else if (track.mode === 'podcast') {
      setActiveView('podcast-studio');
    } else if (track.mode === 'effects') {
      setActiveView('effects');
    } else if (track.mode === 'story') {
      setActiveView('stories');
    } else if (track.mode === 'dialogue') {
      setActiveView('dialogue');
    } else {
      setActiveView('tts');
    }
  };

  const sessionCharsUsed = history.reduce(
    (sum, item) => sum + item.characterCount,
    0
  );

  return (
    <div className="min-h-screen lg:h-screen w-full flex overflow-x-hidden lg:overflow-hidden bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        sessionCharsUsed={sessionCharsUsed}
        historyCount={history.length}
        totalVoicesCount={allVoices.length}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-screen lg:min-h-0 lg:h-full lg:overflow-hidden">
        <TopBar
          activeView={activeView}
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <main className="flex-1 flex flex-col min-h-0 lg:overflow-hidden">
          {activeView === 'dashboard' && (
            <DashboardView
              totalVoicesCount={allVoices.length}
              customProfilesCount={voiceProfiles.length + customVoices.length}
              historyCount={history.length}
              recentItems={history}
              savedVoices={savedVoicesForHome}
              onUseVoice={handleUseVoiceFromLibrary}
              onNavigate={setActiveView}
              onPlayItem={(item) => {
                void handlePlayHistoryItem(item);
              }}
              onDeleteItem={handleDeleteHistoryItem}
            />
          )}

          {activeView === 'tts' && (
            <TextToSpeechView
              voices={allVoices}
              text={ttsText}
              onChangeText={setTtsText}
              settings={ttsSettings}
              onChangeSettings={setTtsSettings}
              onOpenVoicePicker={() => setVoicePickerOpen(true)}
              onSelectVoice={handleSelectVoice}
              previewingVoiceId={previewingVoiceId}
              playingPreviewVoiceId={playingPreviewVoiceId}
              onPreviewVoice={handlePreviewVoice}
              onGenerate={handleGenerateTts}
              isGenerating={isGeneratingTts}
              error={ttsError}
              onClearError={() => setTtsError(null)}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onPromptSignIn={noop}
            />
          )}

          {activeView === 'cloning' && (
            <VoiceCloningView
              profiles={voiceProfiles}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onProfileCreated={(p) => setVoiceProfiles((prev) => [p, ...prev])}
              onDeleteProfile={handleDeleteVoiceProfile}
              onUseProfileInTts={(profileId) => {
                const found = allVoices.find((v) => v.id === profileId);
                if (found) handleUseVoiceFromLibrary(found);
                else setActiveView('tts');
              }}
              onPromptSignIn={noop}
            />
          )}

          {activeView === 'design' && (
            <VoiceDesignView
              profiles={voiceProfiles}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onProfileSaved={(p) => setVoiceProfiles((prev) => [p, ...prev])}
              onDeleteProfile={handleDeleteVoiceProfile}
              onUseProfileInTts={(profileId) => {
                const found = allVoices.find((v) => v.id === profileId);
                if (found) handleUseVoiceFromLibrary(found);
                else setActiveView('tts');
              }}
              onPromptSignIn={noop}
            />
          )}

          {activeView === 'stt' && (
            <SpeechToTextView
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onPromptSignIn={noop}
            />
          )}

          {activeView === 'podcast-studio' && (
            <PodcastStudioView
              historyItems={history}
              onSaveToHistory={pushGeneratedTrack}
            />
          )}

          {activeView === 'effects' && (
            <AudioEffectsStudioView
              historyItems={history}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onPromptSignIn={noop}
              onSaveProcessedToHistory={pushGeneratedTrack}
            />
          )}

          {activeView === 'audiobook' && (
            <AudiobookGeneratorView
              voices={allVoices}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onPromptSignIn={noop}
            />
          )}

          {activeView === 'stories' && (
            <StoriesEditorView
              historyItems={history}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onPromptSignIn={noop}
              onSaveMixToHistory={pushGeneratedTrack}
            />
          )}

          {activeView === 'dialogue' && (
            <DialogueStudioView
              voices={allVoices}
              speakerA={speakerA}
              speakerB={speakerB}
              lines={dialogueLines}
              onChangeSpeakerA={setSpeakerA}
              onChangeSpeakerB={setSpeakerB}
              onChangeLines={setDialogueLines}
              onGenerateDialogue={handleGenerateDialogue}
              isGenerating={isGeneratingDialogue}
              error={dialogueError}
              onClearError={() => setDialogueError(null)}
              isSignedIn={true}
              onPromptSignIn={noop}
            />
          )}

          {activeView === 'agents' && (
            <VoiceAgentsView
              voices={allVoices}
              onPlayGeneratedAudio={pushGeneratedTrack}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onPromptSignIn={noop}
            />
          )}

          {activeView === 'changer' && (
            <VoiceChangerView
              voices={allVoices}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onPromptSignIn={noop}
              onPlayGeneratedAudio={pushGeneratedTrack}
            />
          )}

          {activeView === 'dubbing' && (
            <DubbingStudioView
              voices={allVoices}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onPromptSignIn={noop}
              onPlayGeneratedAudio={pushGeneratedTrack}
            />
          )}

          {activeView === 'sfx' && (
            <SoundEffectsView onPlayGeneratedAudio={pushGeneratedTrack} />
          )}

          {activeView === 'projects' && (
            <ProjectsView
              historyItems={history}
              isSignedIn={true}
              getAuthHeaders={getAuthHeaders}
              onNavigate={setActiveView}
              onPlayItem={(item) => {
                void handlePlayHistoryItem(item);
              }}
              onDeleteHistoryItem={handleDeleteHistoryItem}
            />
          )}

          {activeView === 'my-voices' && (
            <MyVoicesView
              voices={allVoices}
              favoriteVoiceIds={favoriteVoiceIds}
              selectedVoiceId={ttsSettings.voiceId}
              previewingVoiceId={previewingVoiceId}
              playingPreviewVoiceId={playingPreviewVoiceId}
              onToggleFavorite={handleToggleFavoriteVoice}
              onPreviewVoice={handlePreviewVoice}
              onUseVoice={handleUseVoiceFromLibrary}
              onDeleteCustomVoice={handleDeleteCustomVoice}
              onNavigate={setActiveView}
              onOpenCreateCustomVoice={() => setCustomVoiceModalOpen(true)}
            />
          )}

          {activeView === 'voices' && (
            <VoiceLibraryView
              voices={allVoices}
              selectedVoiceId={ttsSettings.voiceId}
              favoriteVoiceIds={favoriteVoiceIds}
              onToggleFavorite={handleToggleFavoriteVoice}
              onUseVoice={handleUseVoiceFromLibrary}
              previewingVoiceId={previewingVoiceId}
              playingPreviewVoiceId={playingPreviewVoiceId}
              onPreviewVoice={handlePreviewVoice}
              onOpenCreateCustomVoice={() => setCustomVoiceModalOpen(true)}
              onDeleteCustomVoice={handleDeleteCustomVoice}
              error={ttsError}
              onClearError={() => setTtsError(null)}
            />
          )}

          {activeView === 'history' && (
            <HistoryView
              items={history}
              activeTrackId={activeTrack?.id}
              onPlayItem={(item) => {
                void handlePlayHistoryItem(item);
              }}
              onLoadIntoEditor={(item) => {
                setTtsText(item.text);
                setTtsSettings((prev) => ({
                  ...prev,
                  voiceId: item.voiceId,
                  model:
                    item.model === 'gemini-3.8-flash-lite-tts'
                      ? 'gemini-3.8-flash-lite-tts'
                      : 'gemini-3.8-flash-tts',
                  style: item.style,
                }));
                setTtsError(null);
                setActiveView('tts');
              }}
              onRegenerateItem={(item) => {
                setTtsText(item.text);
                setTtsSettings((prev) => ({
                  ...prev,
                  voiceId: item.voiceId,
                  model:
                    item.model === 'gemini-3.8-flash-lite-tts'
                      ? 'gemini-3.8-flash-lite-tts'
                      : 'gemini-3.8-flash-tts',
                  style: item.style,
                }));
                setTtsError(null);
                setActiveView('tts');
              }}
              onToggleFavorite={(item) => {
                void handleToggleFavoriteHistory(item);
              }}
              onDeleteItem={handleDeleteHistoryItem}
              onClearAll={handleClearAllHistory}
              onGoToStudio={() => setActiveView('tts')}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              isDark={isDark}
              onToggleTheme={setIsDark}
              settings={studioSettings}
              onSaveSettings={handleSaveStudioSettings}
              voices={allVoices}
            />
          )}
        </main>

        <AudioPlayerBar
          track={activeTrack}
          autoPlaySignal={autoPlaySignal}
          onDelete={(t) => handleDeleteHistoryItem(t.id)}
          hasPrev={hasPrevTrack}
          hasNext={hasNextTrack}
          onPrev={() => {
            if (hasPrevTrack) {
              void handlePlayHistoryItem(history[currentTrackIndex + 1]);
            }
          }}
          onNext={() => {
            if (hasNextTrack) {
              void handlePlayHistoryItem(history[currentTrackIndex - 1]);
            }
          }}
          onRegenerate={handleRegenerateFromPlayer}
        />

        {/* Mobile Bottom Quick Nav */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#0c0c12]/95 backdrop-blur-sm grid grid-cols-5 h-14 shrink-0"
        >
          {(
            [
              { id: 'dashboard', label: 'Home', icon: Home },
              { id: 'tts', label: 'TTS', icon: AudioLines },
              { id: 'changer', label: 'Changer', icon: RefreshCw },
              { id: 'sfx', label: 'SFX', icon: Waves },
              { id: 'voices', label: 'Voices', icon: Library },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveView(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-violet-600 dark:text-violet-400'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <VoicePickerModal
        open={voicePickerOpen}
        voices={allVoices}
        selectedVoiceId={ttsSettings.voiceId}
        onSelectVoice={handleSelectVoice}
        onClose={() => setVoicePickerOpen(false)}
        previewingVoiceId={previewingVoiceId}
        playingPreviewVoiceId={playingPreviewVoiceId}
        onPreviewVoice={handlePreviewVoice}
        onOpenCreateCustomVoice={() => setCustomVoiceModalOpen(true)}
        error={ttsError}
        onClearError={() => setTtsError(null)}
      />

      <CustomVoiceModal
        open={customVoiceModalOpen}
        onClose={() => setCustomVoiceModalOpen(false)}
        onCreateVoice={handleCreateCustomVoice}
      />
    </div>
  );
}
