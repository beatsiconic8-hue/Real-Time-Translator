import React, { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  stream: MediaStream | null;
  isActive: boolean;
  onAmplitudeChange?: (amplitude: number) => void;
  accentColor?: 'blue' | 'purple' | 'emerald';
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  stream,
  isActive,
  onAmplitudeChange,
  accentColor = 'blue',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>(0);

  useEffect(() => {
    if (!isActive || !stream || stream.getAudioTracks().length === 0) {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      if (onAmplitudeChange) onAmplitudeChange(0);
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    let audioContext: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let analyzer: AnalyserNode | null = null;

    try {
      audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      source = audioContext.createMediaStreamSource(stream);
      analyzer = audioContext.createAnalyser();

      analyzer.fftSize = 128; // Smaller FFT size = faster processing, lower CPU, lower latency
      analyzer.smoothingTimeConstant = 0.65;

      source.connect(analyzer);
    } catch (e) {
      console.warn('AudioVisualizer setup error:', e);
      return;
    }

    const freqBufferLength = analyzer.frequencyBinCount;
    const freqDataArray = new Uint8Array(freqBufferLength);
    const waveDataArray = new Uint8Array(analyzer.fftSize);

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const colorConfig = {
      blue: { baseHue: 210, glow: 'rgba(59, 130, 246, 0.4)' },
      purple: { baseHue: 275, glow: 'rgba(168, 85, 247, 0.4)' },
      emerald: { baseHue: 155, glow: 'rgba(16, 185, 129, 0.4)' },
    }[accentColor];

    const draw = () => {
      animationRef.current = requestAnimationFrame(draw);

      if (!analyzer) return;
      analyzer.getByteFrequencyData(freqDataArray);
      analyzer.getByteTimeDomainData(waveDataArray);

      const width = canvas.width;
      const height = canvas.height;

      // Calculate RMS / average amplitude
      let sum = 0;
      for (let i = 0; i < freqBufferLength; i++) {
        sum += freqDataArray[i];
      }
      const avgAmplitude = sum / freqBufferLength / 255;

      if (onAmplitudeChange) {
        onAmplitudeChange(avgAmplitude);
      }

      ctx.clearRect(0, 0, width, height);

      // Draw Center Waveform
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = `hsla(${colorConfig.baseHue}, 90%, 65%, 0.4)`;
      ctx.beginPath();
      const sliceWidth = (width * 1.0) / analyzer.fftSize;
      let x = 0;
      for (let i = 0; i < analyzer.fftSize; i++) {
        const v = waveDataArray[i] / 128.0;
        const y = (v * height) / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }
      ctx.stroke();

      // Symmetric Frequency Bars
      const numBars = Math.min(24, freqBufferLength);
      const barWidth = width / numBars - 2;

      for (let i = 0; i < numBars; i++) {
        const barHeight = Math.max(3, (freqDataArray[i] / 255) * height * 0.85);
        const xPos = i * (barWidth + 2);
        const yPos = (height - barHeight) / 2;

        const gradient = ctx.createLinearGradient(0, yPos, 0, yPos + barHeight);
        gradient.addColorStop(0, `hsla(${colorConfig.baseHue + 20}, 95%, 65%, 0.9)`);
        gradient.addColorStop(1, `hsla(${colorConfig.baseHue}, 85%, 50%, 0.4)`);

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.roundRect(xPos, yPos, barWidth, barHeight, barWidth / 2);
        ctx.fill();
      }
    };

    draw();

    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      if (source) {
        try { source.disconnect(); } catch (e) {}
      }
      if (analyzer) {
        try { analyzer.disconnect(); } catch (e) {}
      }
      if (audioContext && audioContext.state !== 'closed') {
        try { audioContext.close(); } catch (e) {}
      }
    };
  }, [isActive, stream, onAmplitudeChange, accentColor]);

  return (
    <canvas
      ref={canvasRef}
      width={200}
      height={64}
      className="rounded-xl opacity-90 transition-all filter drop-shadow-md"
    />
  );
};

export default AudioVisualizer;
