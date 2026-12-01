// A brief onset pauses playback; 160 ms of confirmed speech cancels the turn.
export const vadOptions = {
  positiveSpeechThreshold: .6,
  negativeSpeechThreshold: .35,
  redemptionMs: 550,
  preSpeechPadMs: 240,
  minSpeechMs: 160,
  submitUserSpeechOnPause: false,
};
