import { describe, expect, it } from 'vitest';
import { FrameProcessor, type FrameProcessorEvent } from '@ricky0123/vad-web/dist/frame-processor';
import { Message } from '@ricky0123/vad-web/dist/messages';
import { vadOptions } from './vad-options';

function detector() {
  let probability = 0;
  const events: FrameProcessorEvent[] = [];
  const processor = new FrameProcessor(async () => ({ isSpeech: probability, notSpeech: 1 - probability }), () => {}, vadOptions, 32);
  processor.resume();
  return { events, async frames(count: number, speech: number) {
    probability = speech;
    for (let i = 0; i < count; i++) await processor.process(new Float32Array(512), event => events.push(event));
  }};
}

describe('voice turn timing', () => {
  it('short noise causes tentative pause then misfire, never cancels Codex', async () => {
    const vad = detector(); await vad.frames(2, .9); await vad.frames(20, .05);
    expect(vad.events.some(e => e.msg === Message.SpeechStart)).toBe(true);
    expect(vad.events.some(e => e.msg === Message.VADMisfire)).toBe(true);
    expect(vad.events.some(e => e.msg === Message.SpeechRealStart)).toBe(false);
    expect(vad.events.some(e => e.msg === Message.SpeechEnd)).toBe(false);
  });
  it('confirms interruption after five speech frames without waiting for speech end', async () => {
    const vad = detector(); await vad.frames(5, .9);
    expect(vad.events.filter(e => e.msg === Message.SpeechRealStart)).toHaveLength(1);
    expect(vad.events.some(e => e.msg === Message.SpeechEnd)).toBe(false);
    await vad.frames(20, .05);
    expect(vad.events.filter(e => e.msg === Message.SpeechEnd)).toHaveLength(1);
  });
  it('keeps a short pause inside the same sentence', async () => {
    const vad = detector(); await vad.frames(8, .9); await vad.frames(12, .05);
    await vad.frames(8, .9); await vad.frames(20, .05);
    expect(vad.events.filter(e => e.msg === Message.SpeechEnd)).toHaveLength(1);
    expect(vad.events.filter(e => e.msg === Message.SpeechRealStart)).toHaveLength(1);
  });
});
