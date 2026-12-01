import type { Model } from './api';

const ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
export const effortLevels = (model?: Model) => [...new Set(model?.supportedReasoningEfforts.map(e => e.reasoningEffort) ?? [])]
  .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
export const lowestEffort = (model?: Model) => effortLevels(model)[0] ?? '';
export const effortName = (effort: string) => ({ none: 'Immediato', minimal: 'Essenziale', low: 'Rapido', medium: 'Bilanciato', high: 'Approfondito', xhigh: 'Molto approfondito', max: 'Massimo', ultra: 'Ultra' })[effort] ?? effort;
