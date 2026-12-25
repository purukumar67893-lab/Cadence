import { useCallback, useEffect, useRef, useState } from 'react';
import { encodePcmToWavBlob } from '../utils/audio';

interface UseAudioRecorderOptions {
  onRecordingComplete: (blob: Blob, filename: string) => void | Promise<void>;
  onError?: (message: string) => void;
}

export function useAudioRecorder({
  onRecordingComplete,
  onError,
}: UseAudioRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const usingPcmFallbackRef = useRef(false);
  const isPausedRef = useRef(false);
  const discardOnStopRef = useRef(false);
  const completeCbRef = useRef(onRecordingComplete);
  const errorCbRef = useRef(onError);

  useEffect(() => {
    completeCbRef.current = onRecordingComplete;
  }, [onRecordingComplete]);

  useEffect(() => {
    errorCbRef.current = onError;
  }, [onError]);

  const cleanupResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      processorRef.current?.disconnect();
    } catch {
      // Ignore
    }
    try {
      sourceNodeRef.current?.disconnect();
    } catch {
      // Ignore
    }
    processorRef.current = null;
    sourceNodeRef.current = null;
    analyserRef.current = null;

    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    isPausedRef.current = false;
    setIsPaused(false);
    setLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      cleanupResources();
    };
  }, [cleanupResources]);

  const formatMicError = (err: unknown): string => {
    const domName =
      err && typeof err === 'object' && 'name' in err
        ? String((err as { name: unknown }).name)
        : '';
    if (domName === 'NotAllowedError' || domName === 'PermissionDeniedError') {
      return 'Microphone permission was blocked. Click the lock/camera icon in your browser address bar to allow Microphone, or upload an audio file instead.';
    }
    if (domName === 'NotFoundError' || domName === 'DevicesNotFoundError') {
      return 'No microphone device was detected. Connect a mic or upload an audio file instead.';
    }
    if (domName === 'NotReadableError' || domName === 'TrackStartError') {
      return 'Your microphone is currently busy in another app. Close the other app or upload an audio file.';
    }
    if (domName === 'SecurityError') {
      return 'Microphone recording requires a secure HTTPS connection and iframe permission. Please refresh the page or upload an audio file.';
    }
    return 'Could not start microphone recording. Check browser mic permissions or upload an audio file instead.';
  };

  const startRecording = useCallback(async () => {
    if (isRecording) return;

    if (
      typeof window === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      errorCbRef.current?.(
        'Microphone recording is not supported in this browser or context. Please upload an audio file instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      discardOnStopRef.current = false;
      isPausedRef.current = false;
      setIsPaused(false);

      // Setup live mic level metering & PCM WAV fallback buffer
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const tickLevel = () => {
        if (!analyserRef.current) return;
        if (isPausedRef.current) {
          setLevel(0);
        } else {
          analyserRef.current.getByteTimeDomainData(dataArray);
          let sumSq = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const norm = (dataArray[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / dataArray.length);
          setLevel(Math.min(1, rms * 3.5));
        }
        rafRef.current = requestAnimationFrame(tickLevel);
      };
      rafRef.current = requestAnimationFrame(tickLevel);

      // Try MediaRecorder first with broad codec fallback; always keep PCM WAV ready as fallback
      pcmChunksRef.current = [];
      mediaChunksRef.current = [];
      usingPcmFallbackRef.current = false;

      let mediaRecorderStarted = false;
      if (typeof MediaRecorder !== 'undefined') {
        const candidates = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4',
          'audio/ogg;codecs=opus',
          'audio/ogg',
        ];
        const chosenMime = candidates.find((m) =>
          typeof MediaRecorder.isTypeSupported === 'function'
            ? MediaRecorder.isTypeSupported(m)
            : false
        );
        try {
          const recorder = chosenMime
            ? new MediaRecorder(stream, { mimeType: chosenMime })
            : new MediaRecorder(stream);

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0 && !discardOnStopRef.current) {
              mediaChunksRef.current.push(ev.data);
            }
          };

          recorder.onerror = () => {
            usingPcmFallbackRef.current = true;
          };

          recorder.onstop = async () => {
            const shouldDiscard = discardOnStopRef.current;
            const sampleRate = ctx.sampleRate || 44100;
            const pcmBackup = pcmChunksRef.current.slice();
            const mediaChunks = mediaChunksRef.current.slice();
            const recMime = recorder.mimeType || chosenMime || 'audio/webm';
            const forceFallback = usingPcmFallbackRef.current;

            cleanupResources();
            if (shouldDiscard) {
              discardOnStopRef.current = false;
              return;
            }

            let finalBlob: Blob | null = null;
            let filename = `recording-${Date.now()}.wav`;

            if (!forceFallback && mediaChunks.length > 0) {
              const candidate = new Blob(mediaChunks, { type: recMime });
              if (candidate.size >= 400) {
                finalBlob = candidate;
                const ext = recMime.includes('mp4')
                  ? 'm4a'
                  : recMime.includes('ogg')
                    ? 'ogg'
                    : 'webm';
                filename = `recording-${Date.now()}.${ext}`;
              }
            }

            if (!finalBlob && pcmBackup.length > 0) {
              finalBlob = encodePcmToWavBlob(pcmBackup, sampleRate);
              filename = `recording-${Date.now()}.wav`;
            }

            if (!finalBlob || finalBlob.size < 200) {
              errorCbRef.current?.(
                'Recording was empty or too short. Please speak into your mic for at least 1 second.'
              );
              return;
            }

            await completeCbRef.current(finalBlob, filename);
          };

          recorderRef.current = recorder;
          recorder.start(250);
          mediaRecorderStarted = true;
        } catch {
          mediaRecorderStarted = false;
        }
      }

      // Attach ScriptProcessor PCM capture (works as universal backup and primary if MediaRecorder fails)
      if (typeof ctx.createScriptProcessor === 'function') {
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        processor.onaudioprocess = (ev) => {
          if (isPausedRef.current) return;
          const input = ev.inputBuffer.getChannelData(0);
          pcmChunksRef.current.push(new Float32Array(input));
        };
        source.connect(processor);
        processor.connect(ctx.destination);
      }

      if (!mediaRecorderStarted) {
        usingPcmFallbackRef.current = true;
      }

      setSeconds(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        if (!isPausedRef.current) {
          setSeconds((s) => s + 1);
        }
      }, 1000);
    } catch (err) {
      cleanupResources();
      errorCbRef.current?.(formatMicError(err));
    }
  }, [cleanupResources, isRecording]);

  const pauseRecording = useCallback(() => {
    if (!isRecording || isPausedRef.current) return;
    isPausedRef.current = true;
    setIsPaused(true);
    setLevel(0);
    const recorder = recorderRef.current;
    if (recorder && recorder.state === 'recording' && typeof recorder.pause === 'function') {
      try {
        recorder.pause();
      } catch {
        // Fallback relies on isPausedRef
      }
    }
  }, [isRecording]);

  const resumeRecording = useCallback(() => {
    if (!isRecording || !isPausedRef.current) return;
    isPausedRef.current = false;
    setIsPaused(false);
    const recorder = recorderRef.current;
    if (recorder && recorder.state === 'paused' && typeof recorder.resume === 'function') {
      try {
        recorder.resume();
      } catch {
        // Fallback relies on isPausedRef
      }
    }
  }, [isRecording]);

  const stopRecording = useCallback(() => {
    if (!isRecording) return;
    isPausedRef.current = false;
    setIsPaused(false);
    setIsRecording(false);

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.requestData();
      } catch {
        // Ignore if unsupported
      }
      recorder.stop();
      return;
    }

    // Direct PCM WAV fallback finish
    const sampleRate = audioCtxRef.current?.sampleRate || 44100;
    const pcmBackup = pcmChunksRef.current.slice();
    cleanupResources();
    if (pcmBackup.length === 0) {
      errorCbRef.current?.('No audio was captured from the microphone.');
      return;
    }
    const wavBlob = encodePcmToWavBlob(pcmBackup, sampleRate);
    void completeCbRef.current(wavBlob, `recording-${Date.now()}.wav`);
  }, [cleanupResources, isRecording]);

  const discardRecording = useCallback(() => {
    if (!isRecording) return;
    discardOnStopRef.current = true;
    isPausedRef.current = false;
    setIsPaused(false);
    setIsRecording(false);
    setSeconds(0);

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        cleanupResources();
      }
      return;
    }
    cleanupResources();
  }, [cleanupResources, isRecording]);

  return {
    isRecording,
    isPaused,
    seconds,
    level,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    discardRecording,
  };
}
