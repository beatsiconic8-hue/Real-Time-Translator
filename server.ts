import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_VOICES = new Set(['Fenrir', 'Puck', 'Charon', 'Kore', 'Zephyr']);
const ALLOWED_LIVE_MODELS = new Set(['gemini-3.8-live', 'gemini-3.5-transcribe-live']);

let cachedAi: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  if (!cachedAi) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

function buildLiveSystemInstruction(targetLanguageName: string, cinemaDubbingMode: boolean): string {
  if (cinemaDubbingMode) {
    return `You are an elite real-time cinema and video dubbing voice interpreter.
You are listening to a movie or video playing in real time.
Your mission is to continuously follow along with the video dialogue, translating all spoken character lines into ${targetLanguageName} in real time with natural cinematic pacing.

CRITICAL CINEMA & VIDEO DUBBING RULES:
1. AUTOMATIC REAL-TIME DUBBING: Speak the translated speech out loud chunk-by-chunk in real time, staying tightly synchronized with the characters on screen.
2. DIALOGUE ONLY: Ignore background explosions, gunshots, car chases, ambient noise, score, or music. Translate ONLY spoken character lines.
3. ZERO FILLER: Never say "He said", "Character says", "Subtitles:", or provide summaries. Speak directly as the dubbing actor.
4. ACTING & CADENCE: Mirror character emotion, whisper, tension, humor, or urgency.
5. If the dialogue is already in ${targetLanguageName}, translate into English.
6. Provide immediate, continuous, low-latency audio output.`;
  }

  return `You are a real-time simultaneous voice interpreter.
Translate all speech automatically into ${targetLanguageName} with instantaneous, zero-latency response.
Provide fluid, continuous spoken translation that mimics natural conversation pacing.
If already in ${targetLanguageName}, interpret into English.
Respond ONLY with the translated speech. No preambles, no filler.`;
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  app.use(express.json({ limit: '2mb' }));

  // Replay TTS endpoint
  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!rawText) {
        res.status(400).json({ error: 'Text is required for TTS playback.' });
        return;
      }
      const text = rawText.slice(0, 5000);
      const voice = ALLOWED_VOICES.has(req.body?.voice) ? req.body.voice : 'Fenrir';

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [{ text: `Speak in clear native pronunciation: ${text}` }],
          },
        ],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: voice },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts || [];
      const audioPart = parts.find((part) => part.inlineData?.data);
      const base64Audio = audioPart?.inlineData?.data;
      const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

      if (!base64Audio) {
        res.status(502).json({ error: 'No audio returned by TTS model.' });
        return;
      }

      res.json({ audio: base64Audio, mimeType });
    } catch (err: any) {
      console.error('Server TTS Error:', err);
      res.status(500).json({ error: err?.message || 'TTS playback failed.' });
    }
  });

  // Conversation / Movie Scene Intelligence endpoint
  app.post('/api/intelligence', async (req: Request, res: Response) => {
    try {
      const entries = Array.isArray(req.body?.transcriptions) ? req.body.transcriptions : [];
      if (entries.length === 0) {
        res.status(400).json({ error: 'At least one transcription entry is required.' });
        return;
      }

      const conversationText = entries
        .slice(0, 500)
        .map((t: any) => {
          const role = typeof t?.role === 'string' ? t.role.toUpperCase() : 'UNKNOWN';
          const text = typeof t?.text === 'string' ? t.text : '';
          return `${role}: ${text}`;
        })
        .join('\n');

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: `Analyze this live translated movie or dialogue transcript:
1. Executive Synopsis / Scene Summary (2-3 concise sentences).
2. Key Quotes & Character Moments.
3. Cultural Context & Language Nuance.

CONVERSATION DATA:
${conversationText}`,
      });

      res.json({ text: response.text || 'Analysis completed.' });
    } catch (err: any) {
      console.error('Server Intelligence Error:', err);
      res.status(500).json({ error: err?.message || 'Intelligence analysis failed.' });
    }
  });

  // WebSocket bridge for Gemini Live API
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/api/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: any = null;
    let isInitializing = false;
    let isClosed = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeLiveSession = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: any;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        return;
      }

      if (msg?.type === 'init') {
        if (liveSession || isInitializing || isClosed) return;
        isInitializing = true;

        try {
          const model = ALLOWED_LIVE_MODELS.has(msg.model) ? msg.model : 'gemini-3.8-live';
          const voice = ALLOWED_VOICES.has(msg.voice) ? msg.voice : 'Fenrir';
          const targetLanguageName =
            typeof msg.targetLanguageName === 'string' && msg.targetLanguageName.trim()
              ? msg.targetLanguageName.trim().slice(0, 100)
              : 'Spanish';
          const targetLanguageCode =
            typeof msg.targetLanguageCode === 'string' && msg.targetLanguageCode.trim()
              ? msg.targetLanguageCode.trim().slice(0, 20)
              : 'es';
          const cinemaDubbingMode = Boolean(msg.cinemaDubbingMode);

          const systemInstruction = buildLiveSystemInstruction(targetLanguageName, cinemaDubbingMode);

          const config: Record<string, any> = {
            responseModalities: [Modality.AUDIO],
            systemInstruction,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: voice },
              },
            },
          };

          if (model === 'gemini-3.5-transcribe-live') {
            config.translationConfig = {
              targetLanguageCode,
              echoTargetLanguage: false,
            };
          }

          const ai = getGeminiClient();
          const session = await ai.live.connect({
            model,
            config,
            callbacks: {
              onopen: () => {
                safeSend({ type: 'ready' });
              },
              onmessage: (message: LiveServerMessage) => {
                const parts = message.serverContent?.modelTurn?.parts;
                if (parts) {
                  for (const part of parts) {
                    if (part.inlineData?.data) {
                      safeSend({ type: 'audio', data: part.inlineData.data });
                    }
                  }
                }

                if (message.serverContent?.interrupted) {
                  safeSend({ type: 'interrupted' });
                }

                const inputText = message.serverContent?.inputTranscription?.text;
                if (inputText) {
                  safeSend({ type: 'inputTranscription', text: inputText });
                }

                const outputText = message.serverContent?.outputTranscription?.text;
                if (outputText) {
                  safeSend({ type: 'outputTranscription', text: outputText });
                }

                if (message.serverContent?.turnComplete) {
                  safeSend({ type: 'turnComplete' });
                }
              },
              onerror: (e: any) => {
                console.error('Gemini Live Session Error:', e);
                safeSend({
                  type: 'error',
                  message: e?.message || 'Connection lost',
                });
                closeLiveSession();
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.close();
                }
              },
              onclose: () => {
                liveSession = null;
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.close();
                }
              },
            },
          });

          if (isClosed) {
            try {
              session.close();
            } catch {
              // Ignore close errors
            }
            return;
          }

          liveSession = session;
        } catch (err: any) {
          console.error('Gemini Live Init Error:', err);
          safeSend({
            type: 'error',
            message: err?.message || 'Service unavailable',
          });
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close();
          }
        } finally {
          isInitializing = false;
        }
        return;
      }

      if (msg?.type === 'audio' && typeof msg.data === 'string' && liveSession) {
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch (err) {
          console.error('Error forwarding audio to Gemini Live:', err);
        }
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      closeLiveSession();
    });

    clientWs.on('error', () => {
      isClosed = true;
      closeLiveSession();
    });
  });

  // Serve Vite dev middleware in development, or static dist files in production
  const distPath = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production';

  let mountedVite = false;
  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      mountedVite = true;
    } catch (err) {
      if (!fs.existsSync(path.join(distPath, 'index.html'))) {
        throw err;
      }
    }
  }

  if (!mountedVite) {
    app.use(express.static(distPath));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
