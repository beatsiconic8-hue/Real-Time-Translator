import React, { useEffect, useRef } from 'react';
import { TranscriptionEntry } from '../types';
import { Volume2, Copy, Check, Clock, Globe } from 'lucide-react';

interface TranscriptionViewProps {
  entries: TranscriptionEntry[];
  currentInput: string;
  currentOutput: string;
  onPlayTTS?: (text: string) => void;
  targetLanguageName: string;
}

export const TranscriptionView: React.FC<TranscriptionViewProps> = ({
  entries,
  currentInput,
  currentOutput,
  onPlayTTS,
  targetLanguageName,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, currentInput, currentOutput]);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex flex-col flex-1 h-full overflow-hidden">
      <div className="flex items-center justify-between mb-4 pb-3 border-b border-white/5">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-blue-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300">
            Live Stream Transcripts & Speech
          </h3>
        </div>
        <div className="flex items-center gap-3 text-xs text-gray-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-[10px] font-semibold text-emerald-300 uppercase tracking-wider">
              Instant Sync
            </span>
          </span>
          <span className="text-[10px] bg-white/5 px-2 py-0.5 rounded text-gray-400 border border-white/5">
            Target: {targetLanguageName}
          </span>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto space-y-4 pr-2 custom-scrollbar"
      >
        {entries.map((entry) => (
          <div
            key={entry.id}
            className={`flex flex-col group ${
              entry.role === 'user' ? 'items-end' : 'items-start'
            }`}
          >
            <div className="flex items-center gap-1 text-[10px] text-gray-400 mb-1 px-1">
              <span>{entry.role === 'user' ? 'Input Audio' : `Translated (${targetLanguageName})`}</span>
              <span>•</span>
              <span className="flex items-center gap-0.5">
                <Clock className="w-3 h-3 text-gray-500" />
                {new Date(entry.timestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
              {entry.latencyMs && (
                <>
                  <span>•</span>
                  <span className="text-emerald-400 font-mono">
                    ⚡ {entry.latencyMs}ms
                  </span>
                </>
              )}
            </div>

            <div className="relative flex items-center gap-2 max-w-[90%]">
              {entry.role === 'model' && onPlayTTS && (
                <button
                  onClick={() => onPlayTTS(entry.text)}
                  className="p-2 rounded-xl bg-white/5 opacity-80 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-white hover:bg-white/10 shrink-0"
                  title="Replay Audio"
                >
                  <Volume2 className="w-4 h-4 text-blue-400" />
                </button>
              )}

              <div
                className={`px-4 py-3 rounded-2xl text-sm leading-relaxed backdrop-blur-sm ${
                  entry.role === 'user'
                    ? 'bg-blue-600/90 text-white rounded-tr-none shadow-md shadow-blue-600/20'
                    : 'bg-white/10 text-gray-100 rounded-tl-none border border-white/10 shadow-md'
                }`}
              >
                {entry.text}
              </div>

              {entry.role === 'user' && onPlayTTS && (
                <button
                  onClick={() => onPlayTTS(entry.text)}
                  className="p-2 rounded-xl bg-white/5 opacity-80 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-white hover:bg-white/10 shrink-0"
                  title="Replay Audio"
                >
                  <Volume2 className="w-4 h-4 text-blue-400" />
                </button>
              )}

              <button
                onClick={() => handleCopy(entry.id, entry.text)}
                className="p-2 rounded-xl bg-white/5 opacity-0 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-white hover:bg-white/10 shrink-0"
                title="Copy text"
              >
                {copiedId === entry.id ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        ))}

        {/* Live Streaming Input preview */}
        {currentInput && (
          <div className="flex flex-col items-end opacity-85 animate-in fade-in duration-100">
            <span className="text-[10px] text-blue-300 mb-1 px-1 font-mono">
              Capturing audio...
            </span>
            <div className="max-w-[85%] px-4 py-2.5 rounded-2xl text-sm bg-blue-600/40 border border-blue-400/30 text-blue-100 rounded-tr-none italic animate-pulse">
              {currentInput}
            </div>
          </div>
        )}

        {/* Live Streaming Output preview */}
        {currentOutput && (
          <div className="flex flex-col items-start opacity-90 animate-in fade-in duration-100">
            <span className="text-[10px] text-emerald-400 mb-1 px-1 font-mono flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping"></span>
              Translating to {targetLanguageName}...
            </span>
            <div className="max-w-[85%] px-4 py-2.5 rounded-2xl text-sm bg-emerald-950/40 border border-emerald-500/30 text-emerald-100 rounded-tl-none font-medium">
              {currentOutput}
            </div>
          </div>
        )}

        {entries.length === 0 && !currentInput && !currentOutput && (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 text-gray-500">
            <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-4 text-blue-400/70">
              <Volume2 className="w-7 h-7" />
            </div>
            <p className="text-sm font-semibold text-gray-300">
              Awaiting Live Audio Feed
            </p>
            <p className="text-xs text-gray-500 max-w-sm mt-1">
              Select Desktop or Microphone input, choose your target world language, and click &ldquo;Begin Session&rdquo;.
            </p>
            <div className="flex items-center gap-2 mt-4 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-[10px] font-bold text-blue-400 uppercase tracking-widest">
              <span>⚡ Ultra-Low Latency Neural Engine Active</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TranscriptionView;
