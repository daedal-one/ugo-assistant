export const NEW_THREAD = 'Nuova conversazione';   // the name Codex gives a newly opened thread

// An engine request, in the shape shared by Codex, Claude and Copilot.
export type AgentRequest = { id: number; kind: 'approval' | 'questions'; command?: string; cwd?: string; reason?: string; details?: string; questions?: { id: string; question: string; options?: { label: string }[] }[] };
// available only with a subscription; otherwise reason says why.
export type Engine = { id: string; title: string; available: boolean; reason: string | null; account: string | null };
export type SelectionMode = 'auto' | 'manual';
export type AutoSelection = { family: string; policyVersion: string; effort: string | null; tier: number; confidence: string; basis: string; continuity: boolean; usage: { state: 'unknown' | 'available' | 'exhausted'; remaining: number | null } };
export type EngineInfo = { engine: string; models: Model[]; model: string | null; effort: string | null; account: string | null; mode: SelectionMode; selection: AutoSelection | null; restoreManual?: boolean };
export type Context = { id: string | null; name: string; cwd: string; projectId: string | null };
export type Project = { id: string; name: string; roots: { path: string }[] };
export type Thread = Context & { id: string; updatedAt: number; status: { type: string } };
export type Selection = ({ threadId: string } | { projectId: string; cwd: string; groupId?: string }) & { engine?: string };
export type ProjectSource = Project & { key: string; engine: string; engineTitle: string; available: boolean };
export type CommonProject = Project & { grouped: boolean; members: ProjectSource[] };
export type CommonThread = Thread & { engine: string; engineTitle: string };
export type ProjectSuggestion = { name: string; members: string[]; reason: string };
export type ProjectCatalog = { data: CommonProject[]; sources: ProjectSource[]; suggestions: ProjectSuggestion[]; warnings: string[] };
export type FileRef = { path: string; name: string };   // a message attachment, listed in the <allegati> block
export type HistoryItem = { id: string; type: 'userMessage'; content: { type: string; text: string }[]; files: FileRef[] } | { id: string; type: 'agentMessage'; text: string };
export type History = { items: HistoryItem[]; nextCursor: string | null };
export type Model = { model: string; displayName: string; description?: string; isDefault: boolean; supportedReasoningEfforts: { reasoningEffort: string }[] };
export type VoiceSettings = { denoise: 'off' | 'light' | 'strong'; model: 'qwen-1.7b' | 'omnivoice'; profile: string; speed: number; pitch: number; vocal_tags: boolean };
export type VoiceModel = { id: VoiceSettings['model']; parameters: string; format: string; quantization: string; downloadedBytes: number | null };
export type Voice = { settings: VoiceSettings; profiles: { id: string; name: string; duration: number }[]; models?: VoiceModel[] };
export type ServerEvent =
  | { type: 'hello'; engines: Engine[]; engine: string; workspace: string }
  | ({ type: 'engine' } & EngineInfo)
  | ({ type: 'context' } & Context & History)
  | { type: 'thread'; id: string; cwd: string; projectId: string | null }
  | { type: 'user'; text: string; files: FileRef[] }
  | { type: 'delta'; itemId: string; text: string }
  | { type: 'audio'; audio: string; sampleRate: number; generation: number; text?: string; sentence?: number; sentenceEnd?: boolean; steps?: number }   // text: the sentence including its cues
  | { type: 'cues'; text: string; generation: number }                                       // a sentence made only of cues
  | { type: 'state'; state: 'transcribing' | 'thinking' }
  | { type: 'error' | 'selection_failed'; message: string }
  | { type: 'request'; request: AgentRequest }
  | { type: 'request_withdrawn'; id: number }
  | { type: 'configured'; model: string; effort: string | null; mode: SelectionMode }
  | { type: 'opened' | 'open_failed' | 'complete' | 'empty' | 'requests_cleared' | 'timing' | 'activity' };

// An error's message without the «Error:» prefix.
export const why = (error: unknown) => error instanceof Error ? error.message : String(error);

export async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error ?? (typeof error.detail === 'string' ? error.detail : null) ?? `Ugo non risponde (errore ${response.status}).`);
  }
  return response.json();
}

export async function saveVoice(settings: VoiceSettings) {
  const response = await fetch('/api/voice', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
  if (!response.ok) throw new Error(`Preferenze non salvate: ${await response.text()}`);
}
