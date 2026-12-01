import { MicVAD } from '@ricky0123/vad-web';
import { vadOptions } from './vad-options';

type Callbacks = {
  tentative: () => void;
  misfire: () => void;
  speech: () => void;
  end: (audio: Float32Array) => void;
  level: (value: number) => void;
  disconnected: () => void;
};

/** Owns microphone permission, VAD and capture lifetime. Never sends a Codex request. */
export class Microphone {
  private vad: MicVAD | null = null;
  private stream: MediaStream | null = null;
  active = false;
  echoCancellation = false;

  constructor(private callbacks: Callbacks) {}

  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: {
        echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1,
      } });
      for (const track of this.stream.getAudioTracks()) {
        this.echoCancellation = track.getSettings().echoCancellation === true;
        track.addEventListener('ended', this.callbacks.disconnected);
      }
      this.vad ??= await MicVAD.new({
        model: 'v5', baseAssetPath: '/vad/', onnxWASMBasePath: '/vad/', startOnLoad: false,
        ...vadOptions,
        getStream: async () => this.stream!,
        resumeStream: async () => this.stream!,
        onSpeechStart: () => { if (this.active) this.callbacks.tentative(); },
        onVADMisfire: () => { if (this.active) this.callbacks.misfire(); },
        onSpeechRealStart: () => { if (this.active) this.callbacks.speech(); },
        onSpeechEnd: audio => { if (this.active) this.callbacks.end(audio); },
        onFrameProcessed: ({ isSpeech }) => { if (this.active) this.callbacks.level(isSpeech); },
      });
      await this.vad.start();
      this.active = true;
    } catch (error) {
      this.stream?.getTracks().forEach(track => track.stop());
      if (this.vad?.listening) await this.vad.destroy();
      this.vad = null; this.stream = null; this.active = false;
      throw error;
    }
  }

  async stop() {
    this.active = false;
    if (this.vad) await this.vad.pause();
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
  }
}

export function pcmBase64(segments: Float32Array[]) {
  const length = segments.reduce((sum, part) => sum + part.length, 0);
  if (length > 16000 * 60) throw new Error('Il messaggio supera un minuto. Lo divida in due parti.');
  const combined = new Float32Array(length);
  let offset = 0;
  for (const part of segments) { combined.set(part, offset); offset += part.length; }
  const bytes = new Uint8Array(combined.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
