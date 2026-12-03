export interface Language {
  code: string;
  name: string;
  nativeName?: string;
  flag: string;
  region?: 'Popular' | 'Europe' | 'Asia & Pacific' | 'Americas' | 'Middle East' | 'Africa' | 'Other';
  popular?: boolean;
}

export interface TranscriptionEntry {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  detectedLanguage?: string;
  latencyMs?: number;
}

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

export type LatencyMode = 'ultra-low' | 'balanced' | 'smooth';

export type GeminiLiveVoice = 'Fenrir' | 'Puck' | 'Charon' | 'Kore' | 'Zephyr';

export interface AudioSettings {
  latencyMode: LatencyMode;
  bufferSize: 1024 | 2048 | 4096;
  desktopMuteOriginal: boolean;
  desktopDucking: boolean;
  desktopVolume: number; // 0 - 100%
  translationVolume: number; // 0 - 150%
  cinemaDubbingMode: boolean; // Movie/video real-time follow along
  movieSpeechFilter: boolean; // Vocal isolation from background score/SFX
  voice: GeminiLiveVoice;
  whisperMode: boolean;
  modelEngine: 'gemini-3.8-live' | 'gemini-3.5-transcribe-live';
}
