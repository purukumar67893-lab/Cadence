import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Send,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  AGENT_PRESETS,
  LANGUAGE_OPTIONS,
} from '../data/voices';
import type {
  AgentMessage,
  GeneratedAudioItem,
  StudioVoice,
  VoiceAgentPreset,
} from '../types/studio';
import { VoiceAvatar } from './VoiceAvatar';

interface VoiceAgentsViewProps {
  voices: StudioVoice[];
  onPlayGeneratedAudio: (item: GeneratedAudioItem) => void;
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onPromptSignIn: () => void;
}

interface SpeechRecognitionEventLike {
  results: {
    [index: number]: {
      [index: number]: {
        transcript: string;
      };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function VoiceAgentsView({
  voices,
  onPlayGeneratedAudio,
  isSignedIn,
  getAuthHeaders,
  onPromptSignIn,
}: VoiceAgentsViewProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    AGENT_PRESETS[0].id
  );
  const [agentName, setAgentName] = useState<string>(AGENT_PRESETS[0].name);
  const [voiceId, setVoiceId] = useState<string>(AGENT_PRESETS[0].voiceId);
  const [language, setLanguage] = useState<string>(AGENT_PRESETS[0].language);
  const [systemPrompt, setSystemPrompt] = useState<string>(
    AGENT_PRESETS[0].systemPrompt
  );
  const [greeting, setGreeting] = useState<string>(AGENT_PRESETS[0].greeting);

  const [messages, setMessages] = useState<AgentMessage[]>([
    {
      id: 'greet-0',
      role: 'assistant',
      text: AGENT_PRESETS[0].greeting,
      createdAt: new Date().toISOString(),
    },
  ]);

  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSpeakingGreeting, setIsSpeakingGreeting] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const activeVoice: StudioVoice =
    voices.find((v) => v.id === voiceId) || voices[0];

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const selectPreset = (preset: VoiceAgentPreset) => {
    setSelectedPresetId(preset.id);
    setAgentName(preset.name);
    setVoiceId(preset.voiceId);
    setLanguage(preset.language);
    setSystemPrompt(preset.systemPrompt);
    setGreeting(preset.greeting);
    setError(null);
    setMessages([
      {
        id: `greet-${Date.now()}`,
        role: 'assistant',
        text: preset.greeting,
        createdAt: new Date().toISOString(),
      },
    ]);
  };

  const speakText = async (textToSpeak: string, label: string) => {
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/tts/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        text: textToSpeak,
        voiceId,
        geminiVoice: activeVoice.geminiVoice,
        language,
        model: 'gemini-3.8-flash-tts',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not synthesize agent speech.');
    }
    onPlayGeneratedAudio({
      id: `agent-${Date.now()}`,
      mode: 'agent',
      title: label,
      text: textToSpeak,
      voiceId,
      voiceName: activeVoice.name,
      model: data.model || 'gemini-3.8-flash-tts',
      style: activeVoice.defaultStyle,
      characterCount: textToSpeak.length,
      durationSeconds: data.durationSeconds || 0,
      createdAt: new Date().toISOString(),
      audioBase64: data.audioBase64,
      mimeType: 'audio/wav',
    });
  };

  const handlePlayGreeting = async () => {
    if (!greeting.trim() || isSpeakingGreeting) return;
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    setIsSpeakingGreeting(true);
    setError(null);
    try {
      await speakText(greeting, `${activeVoice.name} · Agent Greeting`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to speak greeting.'
      );
    } finally {
      setIsSpeakingGreeting(false);
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || isSending) return;
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }

    const userMsg: AgentMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!overrideText) setInput('');
    setIsSending(true);
    setError(null);

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          systemPrompt,
          voiceId,
          geminiVoice: activeVoice.geminiVoice,
          language,
          agentName: activeVoice.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Agent response failed.');
      }

      const replyMsg: AgentMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: data.replyText,
        audioBase64: data.audioBase64,
        durationSeconds: data.durationSeconds,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, replyMsg]);

      if (data.audioBase64) {
        onPlayGeneratedAudio({
          id: replyMsg.id,
          mode: 'agent',
          title: `${activeVoice.name} · Agent Reply`,
          text: data.replyText,
          voiceId,
          voiceName: activeVoice.name,
          model: data.model || 'gemini-3.8-flash-tts',
          style: activeVoice.defaultStyle,
          characterCount: data.replyText.length,
          durationSeconds: data.durationSeconds || 0,
          createdAt: replyMsg.createdAt,
          audioBase64: data.audioBase64,
          mimeType: 'audio/wav',
        });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Agent conversation failed.'
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleToggleMic = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const RecognitionCtor =
      win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!RecognitionCtor) {
      setError(
        'Voice microphone dictation is not supported in this browser. Type your message below to talk with the agent.'
      );
      return;
    }

    try {
      const recognition = new RecognitionCtor();
      recognition.lang = language.includes('Hindi') ? 'hi-IN' : 'en-US';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        setIsListening(false);
        if (transcript.trim()) {
          handleSendMessage(transcript.trim());
        }
      };
      recognition.onerror = () => {
        setIsListening(false);
        setError(
          'Microphone capture was blocked or unavailable. You can type your message directly below.'
        );
      };
      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      setError(null);
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setError('Could not start microphone recognition.');
    }
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden bg-white dark:bg-zinc-950">
      {/* Left/Center Conversational Agent Stage */}
      <section className="flex-1 flex flex-col min-w-0 min-h-[480px] lg:min-h-0">
        {/* Preset Bar */}
        <div className="px-4 sm:px-8 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2 overflow-x-auto shrink-0">
          {AGENT_PRESETS.map((preset) => {
            const active = selectedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-zinc-950 dark:border-zinc-100 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        {/* Agent Active Banner */}
        <div className="px-4 sm:px-8 py-4 border-b border-zinc-100 dark:border-zinc-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <VoiceAvatar voice={activeVoice} size="md" />
            <div className="min-w-0">
              <div className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                {agentName}
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Voice: {activeVoice.name} · {language}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePlayGreeting}
              disabled={isSpeakingGreeting}
              className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              {isSpeakingGreeting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
              <span>Speak Greeting</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMessages([
                  {
                    id: `greet-${Date.now()}`,
                    role: 'assistant',
                    text: greeting,
                    createdAt: new Date().toISOString(),
                  },
                ]);
                setError(null);
              }}
              className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Chat</span>
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mx-4 sm:mx-8 mt-4 px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start justify-between gap-3 shrink-0"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs font-medium underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Chat Thread */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 space-y-4">
          <div className="max-w-3xl mx-auto space-y-4">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-[75%] px-4 py-3 rounded-xl text-sm leading-relaxed ${
                      isUser
                        ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                        : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-100'
                    }`}
                  >
                    <p>{msg.text}</p>
                    <div className="mt-2 flex items-center justify-between gap-3">
                      {!isUser && msg.audioBase64 ? (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayGeneratedAudio({
                              id: msg.id,
                              mode: 'agent',
                              title: `${activeVoice.name} · Agent Reply`,
                              text: msg.text,
                              voiceId,
                              voiceName: activeVoice.name,
                              model: 'gemini-3.8-flash-lite-tts',
                              style: activeVoice.defaultStyle,
                              characterCount: msg.text.length,
                              durationSeconds: msg.durationSeconds || 0,
                              createdAt: msg.createdAt,
                              audioBase64: msg.audioBase64,
                              mimeType: 'audio/wav',
                            })
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Replay audio ({msg.durationSeconds?.toFixed(1)}s)</span>
                        </button>
                      ) : (
                        <span />
                      )}
                      {messages.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setMessages((prev) => prev.filter((m) => m.id !== msg.id))
                          }
                          aria-label="Delete message"
                          title="Delete output"
                          className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors ${
                            isUser
                              ? 'text-zinc-300 hover:text-red-300 dark:text-zinc-600 dark:hover:text-red-600'
                              : 'text-zinc-400 hover:text-red-500'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {isSending && (
              <div className="flex justify-start">
                <div className="px-4 py-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{activeVoice.name} is thinking & synthesizing voice...</span>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
        </div>

        {/* Quick Prompts + Input Bar */}
        <div className="px-4 sm:px-8 py-4 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shrink-0">
          <div className="max-w-3xl mx-auto space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {[
                'Tell me a quick studio tip in your style.',
                'नमस्ते! आप मेरी किस तरह मदद कर सकते हैं?',
                'Write a 2-line podcast intro for me.',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleSendMessage(prompt)}
                  disabled={isSending}
                  className="px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                onClick={handleToggleMic}
                aria-label={isListening ? 'Stop microphone' : 'Speak via microphone'}
                className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  isListening
                    ? 'border-red-500 bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {isListening ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  language.includes('Hindi')
                    ? 'यहाँ हिंदी या अंग्रेज़ी में लिखें...'
                    : `Talk to ${activeVoice.name}...`
                }
                className="flex-1 h-10 px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
              />

              <button
                type="submit"
                disabled={isSending || !input.trim()}
                className="h-10 px-4 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-45 transition-colors text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSignedIn ? 'Send' : 'Sign In'}</span>
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Right Agent Configuration Inspector */}
      <aside className="w-full lg:w-[348px] xl:w-[368px] shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-y-auto p-5 space-y-5">
        <div>
          <h2 className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Agent Configuration
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Customize persona, voice, and spoken language.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
            Agent Name
          </label>
          <input
            type="text"
            value={agentName}
            onChange={(e) => setAgentName(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
            Voice Persona
          </label>
          <select
            value={voiceId}
            onChange={(e) => setVoiceId(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
          >
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} — {v.toneSummary}{v.isCustom ? ' (Custom)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
            Language
          </label>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
            First Message / Greeting
          </label>
          <textarea
            rows={2}
            value={greeting}
            onChange={(e) => setGreeting(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs leading-relaxed text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 resize-y"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
            System Prompt
          </label>
          <textarea
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs leading-relaxed text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 resize-y"
          />
        </div>
      </aside>
    </div>
  );
}
