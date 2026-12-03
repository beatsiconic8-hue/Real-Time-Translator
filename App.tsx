import React, { useState, useRef, useCallback, useEffect } from 'react';
import { 
  Language, 
  TranscriptionEntry, 
  ConnectionStatus, 
  LatencyMode, 
  GeminiLiveVoice, 
  AudioSettings 
} from './types';
import { 
  SUPPORTED_LANGUAGES, 
  SAMPLE_RATE_INPUT, 
  SAMPLE_RATE_OUTPUT, 
  AVAILABLE_VOICES 
} from './constants';
import { decode, decodeAudioData, createPcmData } from './services/audioUtils';
import { exportToWav } from './services/wavExporter';
import LanguageSelector from './components/LanguageSelector';
import TranscriptionView from './components/TranscriptionView';
import AudioVisualizer from './components/AudioVisualizer';
import { 
  Mic, 
  Monitor, 
  Film, 
  Download, 
  Sparkles, 
  Zap, 
  VolumeX, 
  Volume2, 
  Volume1, 
  Headphones, 
  Globe, 
  ChevronDown, 
  Play, 
  Square, 
  Activity,
  Sliders,
  ShieldAlert,
  Layers,
  Subtitles,
  Tv
} from 'lucide-react';

type InputSource = 'mic' | 'system';

export const App: React.FC = () => {
  // Connection & Translation States
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [targetLanguage, setTargetLanguage] = useState<Language>(
    SUPPORTED_LANGUAGES.find(l => l.code === 'es') || SUPPORTED_LANGUAGES[1]
  );
  const [inputSource, setInputSource] = useState<InputSource>('system');
  const [transcriptions, setTranscriptions] = useState<TranscriptionEntry[]>([]);
  const [streamingInput, setStreamingInput] = useState('');
  const [streamingOutput, setStreamingOutput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [hasRecording, setHasRecording] = useState(false);
  const [isProcessingIntelligence, setIsProcessingIntelligence] = useState(false);
  const [summary, setSummary] = useState<{ text: string; sources?: any[] } | null>(null);
  const [currentAmplitude, setCurrentAmplitude] = useState(0);
  const [outputAmplitude, setOutputAmplitude] = useState(0);

  // Cinema & Movie Follow-Along Mode Controls
  const [cinemaDubbingMode, setCinemaDubbingMode] = useState(true);
  const [desktopVolume, setDesktopVolume] = useState<number>(18); // Default 18% for subdued movie background
  const [translationVolume, setTranslationVolume] = useState<number>(100); // 100% translated voice
  const [desktopDucking, setDesktopDucking] = useState(true);
  const [movieSpeechFilter, setMovieSpeechFilter] = useState(true); // Vocal bandpass isolation

  // Language Selector Modal
  const [isLanguageModalOpen, setIsLanguageModalOpen] = useState(false);

  // Latency & Settings Panel State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [latencyMode, setLatencyMode] = useState<LatencyMode>('ultra-low');
  const [bufferSize, setBufferSize] = useState<1024 | 2048 | 4096>(1024);
  const [selectedVoice, setSelectedVoice] = useState<GeminiLiveVoice>('Fenrir');
  const [whisperMode, setWhisperMode] = useState(false);
  const [engineModel, setEngineModel] = useState<'gemini-3.8-live' | 'gemini-3.5-transcribe-live'>('gemini-3.8-live');

  // Real-time Latency Diagnostic
  const [measuredLatencyMs, setMeasuredLatencyMs] = useState<number | null>(null);
  const lastInputChunkTimeRef = useRef<number>(0);

  // Web Audio Context & Gain Node Refs
  const audioContextInRef = useRef<AudioContext | null>(null);
  const audioContextOutRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionRef = useRef<WebSocket | null>(null);
  const retryTimeoutRef = useRef<number | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Int16Array[]>([]);

  // Gain nodes for real-time mixer control
  const desktopAudioGainRef = useRef<GainNode | null>(null);
  const translationGainRef = useRef<GainNode | null>(null);

  // Live setting refs to avoid stale closures in audio/socket callbacks
  const desktopVolumeRef = useRef(desktopVolume);
  const desktopDuckingRef = useRef(desktopDucking);
  const translationVolumeRef = useRef(translationVolume);
  const measuredLatencyMsRef = useRef<number | null>(measuredLatencyMs);

  useEffect(() => {
    desktopVolumeRef.current = desktopVolume;
  }, [desktopVolume]);

  useEffect(() => {
    desktopDuckingRef.current = desktopDucking;
  }, [desktopDucking]);

  useEffect(() => {
    translationVolumeRef.current = translationVolume;
  }, [translationVolume]);

  useEffect(() => {
    measuredLatencyMsRef.current = measuredLatencyMs;
  }, [measuredLatencyMs]);

  // Transcription buffer refs
  const inputBufferRef = useRef('');
  const outputBufferRef = useRef('');

  // Real-time desktop volume updates without reconnecting
  const handleDesktopVolumeChange = (newVolume: number) => {
    setDesktopVolume(newVolume);
    if (desktopAudioGainRef.current && audioContextOutRef.current) {
      const targetGain = newVolume / 100;
      desktopAudioGainRef.current.gain.cancelScheduledValues(audioContextOutRef.current.currentTime);
      desktopAudioGainRef.current.gain.setValueAtTime(targetGain, audioContextOutRef.current.currentTime);
    }
  };

  // Real-time translation volume updates
  const handleTranslationVolumeChange = (newVolume: number) => {
    setTranslationVolume(newVolume);
    if (translationGainRef.current && audioContextOutRef.current) {
      const targetGain = newVolume / 100;
      translationGainRef.current.gain.cancelScheduledValues(audioContextOutRef.current.currentTime);
      translationGainRef.current.gain.setValueAtTime(targetGain, audioContextOutRef.current.currentTime);
    }
  };

  // Preset volume configurations
  const applyPreset = (preset: 'cinema' | 'solo' | 'balanced') => {
    if (preset === 'cinema') {
      handleDesktopVolumeChange(18);
      handleTranslationVolumeChange(110);
      setDesktopDucking(true);
      setCinemaDubbingMode(true);
    } else if (preset === 'solo') {
      handleDesktopVolumeChange(0);
      handleTranslationVolumeChange(100);
      setDesktopDucking(false);
    } else {
      handleDesktopVolumeChange(50);
      handleTranslationVolumeChange(100);
      setDesktopDucking(true);
    }
  };

  // Sync buffer size with latency mode
  const handleLatencyModeChange = (mode: LatencyMode) => {
    setLatencyMode(mode);
    if (mode === 'ultra-low') {
      setBufferSize(1024);
    } else if (mode === 'balanced') {
      setBufferSize(2048);
    } else {
      setBufferSize(4096);
    }
  };

  const cleanup = useCallback(() => {
    if (retryTimeoutRef.current !== null) {
      window.clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }
    if (sessionRef.current) {
      const ws = sessionRef.current;
      sessionRef.current = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch (e) {}
    }
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
      } catch (e) {}
      scriptProcessorRef.current = null;
    }
    if (desktopAudioGainRef.current) {
      try {
        desktopAudioGainRef.current.disconnect();
      } catch (e) {}
      desktopAudioGainRef.current = null;
    }
    if (translationGainRef.current) {
      try {
        translationGainRef.current.disconnect();
      } catch (e) {}
      translationGainRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (e) {}
      });
      mediaStreamRef.current = null;
    }
    sourcesRef.current.forEach((source) => {
      try {
        source.stop();
      } catch (e) {}
    });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setStatus('idle');
    setCurrentAmplitude(0);
    setOutputAmplitude(0);
    setStreamingInput('');
    setStreamingOutput('');
  }, []);

  const handleDownloadRecording = () => {
    if (recordedChunksRef.current.length === 0) return;
    const blob = exportToWav(recordedChunksRef.current, SAMPLE_RATE_OUTPUT);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omnitranslate-${targetLanguage.code}-${Date.now()}.wav`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Connect to server-side Gemini Live WebSocket bridge with Cinema & Movie Follow-Along Tuning
  const connectToLiveAPI = useCallback((retries = 0) => {
    const MAX_RETRIES = 4;
    const BASE_DELAY_MS = 1000;

    if (retries > 0) {
      setStatus(`connecting - retry ${retries}/${MAX_RETRIES}` as ConnectionStatus);
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/api/live`;
    const ws = new WebSocket(wsUrl);
    sessionRef.current = ws;

    let hasConnected = false;
    let handledFailure = false;

    const handleConnectionFailure = (message?: string) => {
      if (handledFailure) return;
      handledFailure = true;

      if (sessionRef.current === ws) {
        sessionRef.current = null;
      }
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch (e) {}

      if (!hasConnected && retries < MAX_RETRIES) {
        const delay = BASE_DELAY_MS * Math.pow(1.8, retries) + Math.random() * 300;
        console.warn(`Connection retry ${retries + 1}/${MAX_RETRIES} in ${Math.round(delay)}ms`);
        retryTimeoutRef.current = window.setTimeout(() => {
          retryTimeoutRef.current = null;
          connectToLiveAPI(retries + 1);
        }, delay);
      } else {
        console.error('Gemini Live Session Error:', message);
        setError(
          hasConnected
            ? `Stream error: ${message || 'Connection lost'}. Check audio permissions or try reconnecting.`
            : `Failed to connect to Live Translator: ${message || 'Service unavailable'}. Please verify your network and retry.`
        );
        cleanup();
      }
    };

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'init',
          model: engineModel,
          voice: selectedVoice,
          targetLanguageName: targetLanguage.name,
          targetLanguageCode: targetLanguage.code,
          cinemaDubbingMode,
        })
      );
    };

    ws.onmessage = async (event: MessageEvent) => {
      let message: any;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      if (message.type === 'ready') {
        hasConnected = true;
        setStatus('connected');
        const inCtx = audioContextInRef.current;
        const stream = mediaStreamRef.current;
        if (!inCtx || !stream) return;

        const sourceNode = inCtx.createMediaStreamSource(stream);
        let lastNode: AudioNode = sourceNode;

        // Cinema Vocal Bandpass Filter: Strips sub-bass rumble (<100Hz) & extreme highs (>7200Hz)
        // so movie explosions and score don't confuse or delay the speech engine
        if (cinemaDubbingMode && movieSpeechFilter && inputSource === 'system') {
          const highPass = inCtx.createBiquadFilter();
          highPass.type = 'highpass';
          highPass.frequency.setValueAtTime(100, inCtx.currentTime);

          const lowPass = inCtx.createBiquadFilter();
          lowPass.type = 'lowpass';
          lowPass.frequency.setValueAtTime(7200, inCtx.currentTime);

          lastNode.connect(highPass);
          highPass.connect(lowPass);
          lastNode = lowPass;
        }

        // Optional Whisper Booster
        if (whisperMode) {
          const compressor = inCtx.createDynamicsCompressor();
          compressor.threshold.setValueAtTime(-50, inCtx.currentTime);
          compressor.knee.setValueAtTime(40, inCtx.currentTime);
          compressor.ratio.setValueAtTime(12, inCtx.currentTime);
          compressor.attack.setValueAtTime(0, inCtx.currentTime);
          compressor.release.setValueAtTime(0.2, inCtx.currentTime);

          const gainNode = inCtx.createGain();
          gainNode.gain.setValueAtTime(2.8, inCtx.currentTime);

          lastNode.connect(compressor);
          compressor.connect(gainNode);
          lastNode = gainNode;
        }

        // High-throughput low-latency buffer processor
        const processor = inCtx.createScriptProcessor(bufferSize, 1, 1);
        scriptProcessorRef.current = processor;

        processor.onaudioprocess = (e) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const inputData = e.inputBuffer.getChannelData(0);
          lastInputChunkTimeRef.current = performance.now();

          // Convert Float32 directly to base64 PCM 16kHz
          const base64Audio = createPcmData(inputData);
          ws.send(JSON.stringify({ type: 'audio', data: base64Audio }));
        };

        lastNode.connect(processor);
        processor.connect(inCtx.destination);
        return;
      }

      if (message.type === 'error') {
        handleConnectionFailure(message.message);
        return;
      }

      // Measure first response latency
      if (lastInputChunkTimeRef.current > 0) {
        const latency = Math.round(performance.now() - lastInputChunkTimeRef.current);
        if (latency > 0 && latency < 5000) {
          setMeasuredLatencyMs((prev) => (prev ? Math.round(prev * 0.7 + latency * 0.3) : latency));
        }
      }

      if (message.type === 'audio' && message.data && audioContextOutRef.current) {
        const decoded = decode(message.data);
        recordedChunksRef.current.push(new Int16Array(decoded.buffer));
        setHasRecording(true);

        const outCtx = audioContextOutRef.current;
        const currentTime = outCtx.currentTime;

        // Anti-Drift Scheduling: Keep translated voice tightly synced with live video
        const maxAllowedDrift = latencyMode === 'ultra-low' ? 0.28 : latencyMode === 'balanced' ? 0.45 : 0.7;
        if (nextStartTimeRef.current - currentTime > maxAllowedDrift) {
          nextStartTimeRef.current = currentTime + 0.05;
        } else {
          nextStartTimeRef.current = Math.max(nextStartTimeRef.current, currentTime);
        }

        const audioBuffer = await decodeAudioData(decoded, outCtx, SAMPLE_RATE_OUTPUT, 1);
        const source = outCtx.createBufferSource();
        source.buffer = audioBuffer;

        // Route through master translation gain node
        if (!translationGainRef.current) {
          const transGain = outCtx.createGain();
          transGain.gain.setValueAtTime(translationVolumeRef.current / 100, outCtx.currentTime);
          transGain.connect(outCtx.destination);
          translationGainRef.current = transGain;
        }
        source.connect(translationGainRef.current);

        // Auto-Ducking: Smoothly dip desktop audio further while translation is speaking
        if (desktopDuckingRef.current && desktopAudioGainRef.current) {
          const duckedLevel = Math.max(0.03, (desktopVolumeRef.current / 100) * 0.25);
          desktopAudioGainRef.current.gain.cancelScheduledValues(currentTime);
          desktopAudioGainRef.current.gain.linearRampToValueAtTime(duckedLevel, currentTime + 0.04);
        }

        source.addEventListener('ended', () => {
          sourcesRef.current.delete(source);
          if (sourcesRef.current.size === 0) {
            setOutputAmplitude(0);
            // Recover desktop audio to user's selected volume
            if (desktopDuckingRef.current && desktopAudioGainRef.current) {
              const now = audioContextOutRef.current?.currentTime || 0;
              const normalLevel = desktopVolumeRef.current / 100;
              desktopAudioGainRef.current.gain.cancelScheduledValues(now);
              desktopAudioGainRef.current.gain.linearRampToValueAtTime(normalLevel, now + 0.25);
            }
          }
        });

        source.start(nextStartTimeRef.current);
        nextStartTimeRef.current += audioBuffer.duration;
        sourcesRef.current.add(source);
        setOutputAmplitude(0.85);
      }

      // Handle interruption
      if (message.type === 'interrupted') {
        sourcesRef.current.forEach((s) => {
          try {
            s.stop();
          } catch (e) {}
        });
        sourcesRef.current.clear();
        nextStartTimeRef.current = 0;
        setOutputAmplitude(0);
      }

      // Live streaming transcriptions
      if (message.type === 'inputTranscription') {
        const text = message.text || '';
        inputBufferRef.current += text;
        setStreamingInput(inputBufferRef.current);
      }
      if (message.type === 'outputTranscription') {
        const text = message.text || '';
        outputBufferRef.current += text;
        setStreamingOutput(outputBufferRef.current);
      }

      // Commit turn on completion
      if (message.type === 'turnComplete') {
        const finalInput = inputBufferRef.current;
        const finalOutput = outputBufferRef.current;
        const currentLatency = measuredLatencyMsRef.current || undefined;

        setTranscriptions((prev) => {
          const entries: TranscriptionEntry[] = [...prev];
          if (finalInput.trim()) {
            entries.push({
              id: `u-${Date.now()}`,
              role: 'user',
              text: finalInput.trim(),
              timestamp: Date.now(),
            });
          }
          if (finalOutput.trim()) {
            entries.push({
              id: `m-${Date.now()}`,
              role: 'model',
              text: finalOutput.trim(),
              timestamp: Date.now(),
              latencyMs: currentLatency,
            });
          }
          return entries;
        });

        inputBufferRef.current = '';
        outputBufferRef.current = '';
        setStreamingInput('');
        setStreamingOutput('');
      }
    };

    ws.onerror = () => {
      handleConnectionFailure('Connection lost');
    };

    ws.onclose = () => {
      if (handledFailure) return;
      if (!hasConnected) {
        handleConnectionFailure('Connection closed before session ready');
      } else {
        cleanup();
      }
    };
  }, [
    targetLanguage.name,
    targetLanguage.code,
    cinemaDubbingMode,
    movieSpeechFilter,
    inputSource,
    engineModel,
    selectedVoice,
    whisperMode,
    latencyMode,
    bufferSize,
    cleanup,
  ]);

  const handleStart = async () => {
    try {
      cleanup();
      recordedChunksRef.current = [];
      inputBufferRef.current = '';
      outputBufferRef.current = '';
      setHasRecording(false);
      setTranscriptions([]);
      setStatus('connecting');
      setError(null);
      setMeasuredLatencyMs(null);

      // Initialize Web Audio contexts
      if (!audioContextInRef.current || audioContextInRef.current.state === 'closed') {
        audioContextInRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
          sampleRate: SAMPLE_RATE_INPUT,
        });
      }
      if (audioContextInRef.current.state === 'suspended') {
        await audioContextInRef.current.resume();
      }

      if (!audioContextOutRef.current || audioContextOutRef.current.state === 'closed') {
        audioContextOutRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
          sampleRate: SAMPLE_RATE_OUTPUT,
        });
      }
      if (audioContextOutRef.current.state === 'suspended') {
        await audioContextOutRef.current.resume();
      }

      // Initialize translation master gain
      const transGain = audioContextOutRef.current.createGain();
      transGain.gain.setValueAtTime(translationVolume / 100, audioContextOutRef.current.currentTime);
      transGain.connect(audioContextOutRef.current.destination);
      translationGainRef.current = transGain;

      let stream: MediaStream;

      if (inputSource === 'system') {
        try {
          // Display media capture with lightweight 1x1 video frame
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: {
              width: { ideal: 1 },
              height: { ideal: 1 },
              frameRate: { ideal: 1 },
            },
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });

          // Verify audio track
          const audioTracks = stream.getAudioTracks();
          if (audioTracks.length === 0) {
            stream.getTracks().forEach((t) => t.stop());
            throw new Error(
              "No audio track was selected. When the browser prompt opens, please make sure to tick 'Share system audio' or 'Share tab audio'."
            );
          }

          // Terminate video tracks immediately to free CPU/GPU and eliminate audio buffer lock
          stream.getVideoTracks().forEach((vTrack) => {
            vTrack.stop();
          });

          // Route desktop audio through the volume gain node to speakers
          const desktopGain = audioContextOutRef.current.createGain();
          desktopGain.gain.setValueAtTime(desktopVolume / 100, audioContextOutRef.current.currentTime);
          desktopAudioGainRef.current = desktopGain;

          const desktopSource = audioContextOutRef.current.createMediaStreamSource(stream);
          desktopSource.connect(desktopGain);
          desktopGain.connect(audioContextOutRef.current.destination);

        } catch (err: any) {
          if (err.name === 'NotAllowedError' || err.message?.includes('denied')) {
            throw new Error("Display capture permission was cancelled. Please click 'Begin Session' and check 'Share Audio'.");
          }
          throw err;
        }
      } else {
        // Microphone input
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: !whisperMode,
            channelCount: 1,
            sampleRate: SAMPLE_RATE_INPUT,
          },
        });
      }

      mediaStreamRef.current = stream;
      connectToLiveAPI();
    } catch (err: any) {
      console.error('Audio Setup Error:', err);
      setError(err.message || 'Capture initialization failed.');
      setStatus('idle');
    }
  };

  // Replay TTS via server-side endpoint
  const playTTS = async (text: string) => {
    try {
      if (!audioContextOutRef.current || audioContextOutRef.current.state === 'closed') {
        audioContextOutRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
          sampleRate: SAMPLE_RATE_OUTPUT,
        });
      }
      if (audioContextOutRef.current.state === 'suspended') {
        await audioContextOutRef.current.resume();
      }

      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: selectedVoice }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'TTS playback failed.');
      }

      const base64Audio = data?.audio;
      if (base64Audio && audioContextOutRef.current) {
        const ctx = audioContextOutRef.current;
        const decoded = decode(base64Audio);
        const isWav =
          (typeof data.mimeType === 'string' && data.mimeType.includes('wav')) ||
          (decoded.length >= 4 &&
            decoded[0] === 0x52 &&
            decoded[1] === 0x49 &&
            decoded[2] === 0x46 &&
            decoded[3] === 0x46);

        const audioBuffer = isWav
          ? await ctx.decodeAudioData(
              decoded.buffer.slice(decoded.byteOffset, decoded.byteOffset + decoded.byteLength)
            )
          : await decodeAudioData(decoded, ctx, SAMPLE_RATE_OUTPUT, 1);

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);
        source.start();
      }
    } catch (err: any) {
      console.error('TTS Playback Error:', err);
      setError(`TTS playback error: ${err?.message || 'Failed to play audio.'}`);
    }
  };

  // Conversation Intelligence via server-side endpoint
  const performAdvancedIntelligence = async () => {
    if (transcriptions.length === 0) return;
    setIsProcessingIntelligence(true);
    setSummary(null);
    try {
      const response = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcriptions: transcriptions.map((t) => ({ role: t.role, text: t.text })),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Failed');
      }

      setSummary({
        text: data.text || 'Analysis completed.',
      });
    } catch (err: any) {
      setError(`Intel Analysis error: ${err.message || 'Failed'}`);
    } finally {
      setIsProcessingIntelligence(false);
    }
  };

  const popularLanguages = SUPPORTED_LANGUAGES.filter((l) => l.popular);

  return (
    <div className="min-h-screen flex flex-col p-4 md:p-8 max-w-7xl mx-auto selection:bg-blue-500/30">
      {/* Top Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between mb-6 gap-6 border-b border-white/10 pb-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-blue-500/25 ring-1 ring-white/20">
            <Film className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-white flex items-center gap-2">
              OmniTranslate <span className="bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">Cinema Live</span>
            </h1>
            <div className="flex items-center gap-2 mt-1">
              <span className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-400 uppercase bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                Movie & Video Dubbing Active
              </span>
              <span className="text-gray-400 text-[10px] font-medium uppercase tracking-wider">
                {engineModel}
              </span>
              {measuredLatencyMs && (
                <span className="text-[10px] font-mono text-cyan-300 bg-cyan-950/40 border border-cyan-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                  <Zap className="w-3 h-3 text-cyan-400" />
                  {measuredLatencyMs} ms
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Primary Controls */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Input Source Toggle */}
          <div className="flex bg-white/5 p-1 rounded-2xl border border-white/10 shadow-inner">
            <button
              onClick={() => {
                if (status === 'idle') setInputSource('system');
              }}
              disabled={status !== 'idle'}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                inputSource === 'system'
                  ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-600/30 ring-1 ring-white/20'
                  : 'text-gray-400 hover:text-white'
              } disabled:opacity-50`}
              title="Capture desktop audio (YouTube, Netflix, Movies, Video Players)"
            >
              <Monitor className="w-3.5 h-3.5" />
              Desktop Video
            </button>
            <button
              onClick={() => {
                if (status === 'idle') setInputSource('mic');
              }}
              disabled={status !== 'idle'}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                inputSource === 'mic'
                  ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-600/30 ring-1 ring-white/20'
                  : 'text-gray-400 hover:text-white'
              } disabled:opacity-50`}
              title="Capture microphone"
            >
              <Mic className="w-3.5 h-3.5" />
              Microphone
            </button>
          </div>

          {/* Target World Language Modal Launcher */}
          <button
            onClick={() => setIsLanguageModalOpen(true)}
            disabled={status !== 'idle'}
            className="flex items-center gap-2.5 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-2xl text-xs font-bold text-white transition-all disabled:opacity-50"
            title="Choose from 80+ World Languages"
          >
            <span className="text-lg leading-none">{targetLanguage.flag}</span>
            <div className="text-left">
              <span className="text-[10px] text-gray-400 block -mb-0.5">Dubbed to:</span>
              <span className="truncate max-w-[110px] inline-block font-semibold">{targetLanguage.name}</span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-gray-400 ml-1" />
          </button>

          {/* Settings / Latency Tuner Toggle */}
          <button
            onClick={() => setIsSettingsOpen(!isSettingsOpen)}
            className={`p-2.5 rounded-2xl border transition-all ${
              isSettingsOpen
                ? 'bg-blue-600/20 border-blue-500 text-blue-300 shadow-md shadow-blue-500/20'
                : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
            }`}
            title="Audio & Latency Optimizer"
          >
            <Sliders className="w-4 h-4" />
          </button>

          {/* Session Start / Stop */}
          {status === 'connected' ? (
            <button
              onClick={cleanup}
              className="flex items-center gap-2 px-6 py-2.5 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white rounded-2xl font-bold shadow-lg shadow-red-600/25 transition-all text-sm"
            >
              <Square className="w-4 h-4 fill-white" />
              Stop Dubbing
            </button>
          ) : (
            <button
              onClick={handleStart}
              disabled={status === 'connecting'}
              className="flex items-center gap-2 px-7 py-2.5 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white rounded-2xl font-bold shadow-lg shadow-blue-600/30 transition-all disabled:opacity-50 text-sm ring-1 ring-white/20"
            >
              {status === 'connecting' ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                  <span>Connecting...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-white" />
                  <span>Start Movie Dubbing</span>
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* DEDICATED CINEMA DUBBING & DESKTOP VOLUME MASTER BAR */}
      <div className="glass rounded-3xl p-5 mb-6 border border-cyan-500/30 bg-gradient-to-r from-cyan-950/20 via-blue-950/30 to-indigo-950/20 shadow-xl shadow-cyan-950/20">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          {/* Cinema Follow-Along Header & Quick Presets */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center">
                <Tv className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  Movie & Video Follow-Along Mixer
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 font-semibold uppercase tracking-wider">
                    Real-Time Dub
                  </span>
                </h3>
                <p className="text-[11px] text-gray-400">
                  Lowers original movie audio so you hear the real-time translated voice loud and clear
                </p>
              </div>
            </div>

            {/* Quick Presets */}
            <div className="flex items-center gap-1.5 sm:ml-4 bg-black/40 p-1 rounded-xl border border-white/5">
              <button
                type="button"
                onClick={() => applyPreset('cinema')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                  desktopVolume === 18 && desktopDucking
                    ? 'bg-cyan-600 text-white shadow-sm'
                    : 'text-gray-400 hover:text-white'
                }`}
                title="Subdued movie background (18%) + Clear Translated Voice (110%) + Ducking"
              >
                🎬 Cinema Dub (18%)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('solo')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                  desktopVolume === 0
                    ? 'bg-cyan-600 text-white shadow-sm'
                    : 'text-gray-400 hover:text-white'
                }`}
                title="Mute original movie completely (0%) - hear translation only"
              >
                🔇 Voice Solo
              </button>
              <button
                type="button"
                onClick={() => applyPreset('balanced')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                  desktopVolume === 50
                    ? 'bg-cyan-600 text-white shadow-sm'
                    : 'text-gray-400 hover:text-white'
                }`}
                title="50% movie volume + 100% translation"
              >
                50 / 50 Mix
              </button>
            </div>
          </div>

          {/* Live Volume Sliders & Ducking Toggle */}
          <div className="flex flex-wrap items-center gap-6 text-xs">
            {/* Desktop Movie Volume Slider */}
            <div className="flex items-center gap-2.5 min-w-[210px]">
              <div className="flex items-center gap-1.5 text-gray-300 font-medium">
                {desktopVolume === 0 ? (
                  <VolumeX className="w-4 h-4 text-rose-400" />
                ) : (
                  <Volume1 className="w-4 h-4 text-cyan-400" />
                )}
                <span>Movie Volume:</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={desktopVolume}
                onChange={(e) => handleDesktopVolumeChange(Number(e.target.value))}
                className="w-24 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-cyan-400"
              />
              <span className="font-mono text-cyan-300 font-bold min-w-[32px] text-right">
                {desktopVolume}%
              </span>
            </div>

            {/* Translated Voice Volume Slider */}
            <div className="flex items-center gap-2.5 min-w-[210px]">
              <div className="flex items-center gap-1.5 text-gray-300 font-medium">
                <Volume2 className="w-4 h-4 text-emerald-400" />
                <span>Dub Voice:</span>
              </div>
              <input
                type="range"
                min="0"
                max="150"
                value={translationVolume}
                onChange={(e) => handleTranslationVolumeChange(Number(e.target.value))}
                className="w-24 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-emerald-400"
              />
              <span className="font-mono text-emerald-300 font-bold min-w-[36px] text-right">
                {translationVolume}%
              </span>
            </div>

            {/* Auto Ducking Checkbox */}
            <label className="flex items-center gap-2 cursor-pointer text-gray-300 select-none bg-black/30 px-3 py-1.5 rounded-xl border border-white/5 hover:border-white/10">
              <input
                type="checkbox"
                checked={desktopDucking}
                onChange={(e) => setDesktopDucking(e.target.checked)}
                className="rounded accent-cyan-400"
              />
              <span className="text-[11px] font-semibold text-gray-200">
                Auto-Ducking Active
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Quick Switch World Language Chips */}
      <div className="flex items-center gap-2 mb-6 overflow-x-auto pb-1 text-xs custom-scrollbar">
        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest shrink-0 flex items-center gap-1 mr-1">
          <Globe className="w-3 h-3 text-blue-400" />
          Quick Switch:
        </span>
        {popularLanguages.map((lang) => {
          const isSelected = targetLanguage.code === lang.code;
          return (
            <button
              key={lang.code}
              disabled={status !== 'idle'}
              onClick={() => setTargetLanguage(lang)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-all ${
                isSelected
                  ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-600/25 ring-1 ring-blue-400/50'
                  : 'bg-white/5 text-gray-300 hover:bg-white/10 hover:text-white border border-white/5'
              } disabled:opacity-40`}
            >
              <span>{lang.flag}</span>
              <span>{lang.name}</span>
            </button>
          );
        })}
        <button
          onClick={() => setIsLanguageModalOpen(true)}
          disabled={status !== 'idle'}
          className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white/5 text-blue-400 hover:bg-blue-500/20 border border-blue-500/30 whitespace-nowrap transition-all"
        >
          + More ({SUPPORTED_LANGUAGES.length} Languages)
        </button>
      </div>

      {/* Latency & Advanced Settings Accordion */}
      {isSettingsOpen && (
        <div className="glass rounded-3xl p-6 mb-6 border border-blue-500/30 bg-blue-950/20 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2 text-white">
              <Zap className="w-4 h-4 text-cyan-400" />
              <h3 className="font-bold text-sm">Advanced Cinema Dubbing & Latency Engine</h3>
            </div>
            <span className="text-xs text-gray-400">Settings applied before connecting</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
            {/* Latency Mode Selector */}
            <div className="space-y-2">
              <label className="font-bold text-gray-300 flex items-center justify-between">
                <span>Latency Profile</span>
                <span className="text-[10px] text-cyan-400 font-mono">
                  {bufferSize} samples (~{Math.round((bufferSize / 16000) * 1000)}ms)
                </span>
              </label>
              <div className="grid grid-cols-3 gap-1.5 bg-black/30 p-1 rounded-xl border border-white/5">
                <button
                  type="button"
                  disabled={status !== 'idle'}
                  onClick={() => handleLatencyModeChange('ultra-low')}
                  className={`py-2 px-1 rounded-lg font-bold text-center transition-all ${
                    latencyMode === 'ultra-low'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  ⚡ Ultra-Low
                </button>
                <button
                  type="button"
                  disabled={status !== 'idle'}
                  onClick={() => handleLatencyModeChange('balanced')}
                  className={`py-2 px-1 rounded-lg font-bold text-center transition-all ${
                    latencyMode === 'balanced'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  Balanced
                </button>
                <button
                  type="button"
                  disabled={status !== 'idle'}
                  onClick={() => handleLatencyModeChange('smooth')}
                  className={`py-2 px-1 rounded-lg font-bold text-center transition-all ${
                    latencyMode === 'smooth'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  Smooth
                </button>
              </div>
              <p className="text-[11px] text-gray-400">
                Ultra-Low streams chunks in 64ms increments with aggressive drift control for video lip sync.
              </p>
            </div>

            {/* Vocal Isolation & Movie Filter */}
            <div className="space-y-2">
              <label className="font-bold text-gray-300">Vocal Isolation Filters</label>
              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer text-gray-300">
                  <input
                    type="checkbox"
                    checked={movieSpeechFilter}
                    onChange={(e) => setMovieSpeechFilter(e.target.checked)}
                    className="rounded accent-cyan-400"
                  />
                  <span>Dialogue Bandpass Filter (isolates speech from explosions & score)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-gray-300">
                  <input
                    type="checkbox"
                    checked={cinemaDubbingMode}
                    onChange={(e) => setCinemaDubbingMode(e.target.checked)}
                    className="rounded accent-cyan-400"
                  />
                  <span>Cinema Follow-Along Prompting (real-time actor pacing)</span>
                </label>
              </div>
              <p className="text-[11px] text-gray-400">
                Prevents loud background movie music or action SFX from confusing the AI translator.
              </p>
            </div>

            {/* Voice & Whisper */}
            <div className="space-y-2">
              <label className="font-bold text-gray-300">Dubbing Voice Actor Persona</label>
              <select
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value as GeminiLiveVoice)}
                disabled={status !== 'idle'}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white font-medium focus:outline-none focus:border-blue-500"
              >
                {AVAILABLE_VOICES.map((v) => (
                  <option key={v.id} value={v.id} className="bg-slate-900 text-white">
                    {v.name} - {v.desc}
                  </option>
                ))}
              </select>

              <div className="pt-1 flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer text-gray-300">
                  <input
                    type="checkbox"
                    checked={whisperMode}
                    onChange={(e) => setWhisperMode(e.target.checked)}
                    disabled={status !== 'idle'}
                    className="rounded accent-purple-600"
                  />
                  <span>Whisper Focus (300% boost for soft dialogue)</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="mb-6 p-4 bg-red-500/10 border border-red-500/20 rounded-2xl text-red-400 text-xs flex items-start justify-between animate-in fade-in duration-200">
          <div className="flex gap-3">
            <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Audio Connection Alert</p>
              <p className="text-gray-300 mt-0.5">{error}</p>
            </div>
          </div>
          <button
            onClick={() => setError(null)}
            className="text-red-400 hover:text-white font-bold px-2 py-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* LIVE CINEMA FOLLOW-ALONG SUBTITLE RIBBON (Visible when streaming) */}
      {(streamingOutput || streamingInput) && (
        <div className="glass rounded-2xl p-4 mb-6 border border-amber-400/30 bg-amber-950/20 shadow-2xl flex items-center gap-4 animate-in fade-in slide-in-from-top-2">
          <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
            <Subtitles className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="text-[10px] uppercase font-bold tracking-widest text-amber-400 flex items-center gap-1 mb-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping"></span>
              Live Movie Subtitle Dub ({targetLanguage.name})
            </span>
            <p className="text-lg font-bold text-amber-100 tracking-wide truncate">
              {streamingOutput || streamingInput}
            </p>
          </div>
        </div>
      )}

      {/* Main Grid: Transcripts & Dual Audio Visualizer Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1 min-h-0">
        {/* Left Column: Live Transcripts & AI Insights */}
        <div className="lg:col-span-8 flex flex-col gap-6 h-full min-h-[580px]">
          <div className="glass rounded-3xl p-6 flex flex-col h-full relative overflow-hidden">
            <TranscriptionView
              entries={transcriptions}
              currentInput={streamingInput}
              currentOutput={streamingOutput}
              onPlayTTS={playTTS}
              targetLanguageName={targetLanguage.name}
            />

            {/* Bottom Actions inside Transcript View */}
            <div className="mt-4 pt-4 border-t border-white/5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {hasRecording && (
                  <button
                    onClick={handleDownloadRecording}
                    className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white rounded-xl text-xs font-semibold border border-white/10 transition-colors"
                    title="Download recorded WAV audio"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-400" />
                    Export Audio (.wav)
                  </button>
                )}
                {transcriptions.length > 0 && (
                  <button
                    onClick={() => {
                      const text = transcriptions
                        .map((t) => `[${t.role.toUpperCase()}] ${t.text}`)
                        .join('\n\n');
                      navigator.clipboard.writeText(text);
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white rounded-xl text-xs font-medium border border-white/5 transition-colors"
                  >
                    Copy All Subtitles
                  </button>
                )}
              </div>

              {transcriptions.length > 0 && status === 'idle' && (
                <button
                  onClick={performAdvancedIntelligence}
                  disabled={isProcessingIntelligence}
                  className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-indigo-600/30 transition-all disabled:opacity-50"
                >
                  {isProcessingIntelligence ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  Movie Scene Intelligence
                </button>
              )}
            </div>
          </div>

          {/* AI Intelligence Summary Card */}
          {summary && (
            <div className="glass rounded-3xl p-6 border border-indigo-500/30 bg-indigo-950/20 animate-in slide-in-from-bottom-4 duration-300">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-indigo-400">
                  <Sparkles className="w-4 h-4" />
                  <h4 className="font-bold text-xs uppercase tracking-wider">
                    Movie Scene Intelligence Summary
                  </h4>
                </div>
                <button
                  onClick={() => setSummary(null)}
                  className="text-gray-400 hover:text-white text-xs font-bold"
                >
                  ✕
                </button>
              </div>
              <div className="text-gray-200 text-sm leading-relaxed whitespace-pre-wrap">
                {summary.text}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Audio Meters & Controls */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          {/* Main Audio Monitor Orb */}
          <div className="glass rounded-3xl p-8 flex flex-col items-center justify-center text-center relative overflow-hidden">
            {whisperMode && (
              <div className="absolute inset-0 bg-purple-500/5 animate-pulse pointer-events-none"></div>
            )}

            {/* Glowing reactive ring */}
            <div
              style={{
                transform: `scale(${1 + currentAmplitude * 0.25})`,
              }}
              className={`relative w-40 h-40 rounded-full flex items-center justify-center mb-6 transition-transform duration-75 ${
                status === 'connected'
                  ? 'bg-cyan-600/20 shadow-[0_0_90px_rgba(6,182,212,0.4)] ring-2 ring-cyan-400/50'
                  : 'bg-white/5 border border-white/10'
              }`}
            >
              <div className="flex flex-col items-center justify-center z-10">
                <Film
                  className={`w-12 h-12 ${
                    status === 'connected' ? 'text-cyan-400 animate-pulse' : 'text-gray-500'
                  }`}
                />
                <span className="text-[10px] font-bold mt-2 uppercase tracking-widest text-gray-400">
                  {status === 'connected' ? 'Dubbing Live' : 'Cinema Standby'}
                </span>
              </div>
            </div>

            {/* Real-Time Live Visualizer */}
            {status === 'connected' && mediaStreamRef.current && (
              <div className="mb-4 w-full flex justify-center">
                <AudioVisualizer
                  stream={mediaStreamRef.current}
                  isActive={true}
                  onAmplitudeChange={setCurrentAmplitude}
                  accentColor="emerald"
                />
              </div>
            )}

            <h3 className="text-lg font-bold text-white mb-1">
              {status === 'connected'
                ? 'Cinema Audio Synchronized'
                : 'Ready for Movie Stream'}
            </h3>
            <p className="text-xs text-gray-400 flex items-center gap-1.5 font-medium">
              <span>Voice Actor:</span>
              <strong className="text-cyan-300 font-semibold">{selectedVoice}</strong>
              <span>•</span>
              <span className="flex items-center gap-1">
                <span>{targetLanguage.flag}</span>
                <span className="text-white">{targetLanguage.name}</span>
              </span>
            </p>
          </div>

          {/* Active Cinema Dubbing Diagnostics */}
          <div className="glass rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/5">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-cyan-400" />
                Cinema Mode Specifications
              </span>
              <span className="text-[10px] bg-cyan-500/10 text-cyan-300 font-bold px-2 py-0.5 rounded-full border border-cyan-500/20">
                Auto Follow-Along
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-cyan-500/10 text-cyan-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Volume1 className="w-3.5 h-3.5" />
                </div>
                <div>
                  <p className="font-semibold text-white">Desktop Audio Attenuated ({desktopVolume}%)</p>
                  <p className="text-[11px] text-gray-400 leading-normal">
                    Original movie audio is lowered to background level, ducking automatically during dialogue lines.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Volume2 className="w-3.5 h-3.5" />
                </div>
                <div>
                  <p className="font-semibold text-white">Dubbed Voice Master ({translationVolume}%)</p>
                  <p className="text-[11px] text-gray-400 leading-normal">
                    Translated speech is amplified and prioritized in the front soundstage in real time.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-purple-500/10 text-purple-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Activity className="w-3.5 h-3.5" />
                </div>
                <div>
                  <p className="font-semibold text-white">Vocal Isolation Bandpass</p>
                  <p className="text-[11px] text-gray-400 leading-normal">
                    Frequencies below 100Hz and above 7.2kHz are filtered, preventing explosions/score from interrupting dialogue.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Language Selection Modal */}
      <LanguageSelector
        isOpen={isLanguageModalOpen}
        onClose={() => setIsLanguageModalOpen(false)}
        selectedLanguage={targetLanguage}
        onSelect={(lang) => setTargetLanguage(lang)}
        disabled={status !== 'idle'}
      />

      {/* Footer */}
      <footer className="mt-8 text-center py-4 border-t border-white/5 text-gray-500 text-[11px] flex flex-col sm:flex-row items-center justify-between gap-3">
        <span>OmniTranslate Cinema Live • Real-Time Movie & Video Voice Dubbing</span>
        <div className="flex items-center gap-4 text-gray-400">
          <span>80+ World Languages</span>
          <span>•</span>
          <span>Low-Volume Movie Background</span>
          <span>•</span>
          <span>Instant Voice Dubbing</span>
        </div>
      </footer>
    </div>
  );
};

export default App;