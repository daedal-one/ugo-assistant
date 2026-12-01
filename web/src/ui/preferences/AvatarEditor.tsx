import { useEffect, useState } from 'react';
import { read, why, type Voice, type VoiceModel } from '../../core/api';
import { assetUrl, HOOKS, uploadAsset, type AvatarState } from '../../core/avatars';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import type { AvatarDraft } from './useAvatarDraft';
import { VoiceModels } from './VoiceModels';
import { VoicePicker } from './VoicePicker';

const IMAGE = 'image/png,image/jpeg,image/webp';
const AUDIO = 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/x-m4a';
const percent = (n: number) => `${Math.round(n * 100)}%`;
function Range({ label, value, min = 0, max = 1, step = .01, format = percent, change }: { label: string; value: number; min?: number; max?: number; step?: number; format?: (v: number) => string; change: (v: number) => void }) {
  return <label className="slider"><span className="slider-head">{label}<output>{format(value)}</output></span><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => change(Number(e.target.value))} /></label>;
}
function AssetInput({ label, asset, image = false, change, pending, report }: { label: string; asset?: string; image?: boolean; change: (asset: string | undefined) => void; pending: (busy: boolean) => void; report: (message: string) => void }) {
  return <div className="asset-field"><label className="field">{label}<input type="file" accept={image ? IMAGE : AUDIO} onChange={async e => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    pending(true); report('Carico il file…');
    try { change(await uploadAsset(file)); report('File pronto. Salvi per applicarlo.'); }
    catch (error) { report(why(error)); }
    finally { pending(false); }
  }} /></label>{asset && <div className="asset-current"><span>{asset.length > 30 ? 'File personalizzato' : asset}</span><button type="button" className="text-btn" onClick={() => change(undefined)}>Rimuovi<span className="sr-only"> {label}</span></button></div>}</div>;
}
export const TABS = [['personaggio', 'Personaggio'], ['aspetto', 'Aspetto'], ['voce', 'Voce'], ['suoni', 'Suoni']] as const;
export type Tab = typeof TABS[number][0];

export function AvatarEditor({ draft, tab, setTab }: { draft: AvatarDraft; tab: Tab; setTab: (tab: Tab) => void }) {
  const trying = useStore(s => s.trying), connected = useStore(s => s.connected);
  const [voices, setVoices] = useState<Voice['profiles']>([]), [previewState, setPreviewState] = useState<AvatarState>('idle');
  const [models, setModels] = useState<VoiceModel[]>([]);
  useEffect(() => { read<Voice>('/api/voice').then(data => { setVoices(data.profiles); setModels(data.models ?? []); }, error => draft.report(why(error))); }, []);
  const { draft: library, avatar } = draft;
  if (!library || !avatar) return <p role="status" className="field-help">{draft.status}</p>;
  const shown = avatar.appearance.states[previewState] ?? avatar.appearance.portrait;
  const assets = { pending: draft.pending, report: draft.report };
  return <section className="avatar-settings" aria-label={`Avatar: ${avatar.name}`}>
    <div className="avatar-head">
      <div className="avatar-title">
        <h3>{avatar.name || 'Senza nome'}</h3>
        {library.selected === avatar.id ? <span className="in-use">In uso</span> : <button type="button" className="btn small" disabled={draft.busy} onClick={draft.use}>Usa questo avatar</button>}
      </div>
    </div>
    <div className="avatar-tabs" role="tablist" aria-label="Impostazioni dell’avatar" onKeyDown={e => {
      // Arrow keys move between tabs, as in any tab list.
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const [next] = TABS[(TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length];
      setTab(next);
      e.currentTarget.querySelector<HTMLElement>(`#avatar-tab-${next}`)?.focus();
    }}>
      {TABS.map(([id, name]) => <button key={id} type="button" role="tab" id={`avatar-tab-${id}`} aria-controls="avatar-panel" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{name}</button>)}
    </div>
    <fieldset className="avatar-fields prefs-pane" role="tabpanel" id="avatar-panel" aria-labelledby={`avatar-tab-${tab}`} disabled={draft.busy}>
      {tab === 'personaggio' && <>
        <label className="field">Nome<input value={avatar.name} maxLength={80} onChange={e => draft.edit({ name: e.target.value })} /></label>
        <div className="field" role="group" aria-labelledby="greeting-label"><span id="greeting-label">Saluto</span>
          <input aria-label="Prima riga del saluto" value={avatar.welcome[0]} maxLength={120} onChange={e => draft.edit({ welcome: [e.target.value, avatar.welcome[1]] })} />
          <input aria-label="Seconda riga del saluto" value={avatar.welcome[1]} maxLength={120} onChange={e => draft.edit({ welcome: [avatar.welcome[0], e.target.value] })} />
        </div>
        <label className="field">Invito a scrivere<input value={avatar.composer_placeholder} maxLength={160} onChange={e => draft.edit({ composer_placeholder: e.target.value })} /></label>
      </>}
      {tab === 'aspetto' && <>
        <div className="look">
          <div className="look-preview">
            <div className="avatar-portrait" data-motion={avatar.appearance.motion} data-state={previewState}><img src={assetUrl(shown)} alt={`Anteprima: ${avatar.name}`} style={{ objectPosition: `${avatar.appearance.position_x}% ${avatar.appearance.position_y}%`, transform: `scale(${avatar.appearance.scale})` }} /></div>
            <div className="avatar-states" role="group" aria-label="Anteprima degli stati">{([{ id: 'idle', label: 'A riposo' }, { id: 'listening', label: 'Ascolta' }, { id: 'thinking', label: 'Pensa' }, { id: 'speaking', label: 'Parla' }] as const).map(s => <button type="button" className="text-btn" key={s.id} aria-pressed={previewState === s.id} onClick={() => setPreviewState(s.id)}>{s.label}</button>)}</div>
          </div>
          <div className="look-controls">
            <AssetInput label="Ritratto" image asset={avatar.appearance.portrait === 'ugo.png' ? undefined : avatar.appearance.portrait} change={asset => draft.appearance({ portrait: asset ?? 'ugo.png' })} {...assets} />
            <label className="toggle">Anima il personaggio<input type="checkbox" role="switch" checked={avatar.appearance.motion} onChange={e => draft.appearance({ motion: e.target.checked })} /></label>
            <details className="avatar-details"><summary>Immagini per stato e inquadratura</summary><div className="avatar-detail-body">
              {([{ id: 'listening', label: 'In ascolto' }, { id: 'thinking', label: 'Durante l’attesa' }, { id: 'speaking', label: 'Mentre parla' }] as const).map(s => <AssetInput key={s.id} label={s.label} image asset={avatar.appearance.states[s.id]} change={asset => { const states = { ...avatar.appearance.states }; if (asset) states[s.id] = asset; else delete states[s.id]; draft.appearance({ states }); }} {...assets} />)}
              <Range label="Posizione orizzontale" value={avatar.appearance.position_x} max={100} step={1} format={n => `${n}%`} change={position_x => draft.appearance({ position_x })} />
              <Range label="Posizione verticale" value={avatar.appearance.position_y} max={100} step={1} format={n => `${n}%`} change={position_y => draft.appearance({ position_y })} />
            </div></details>
          </div>
        </div>
      </>}
      {tab === 'voce' && <>
        <VoiceModels models={models} value={avatar.voice.model} onChange={model => draft.voice({ model })} />
        <VoicePicker label="Chi parla" choices={voices} value={avatar.voice.profile} disabled={draft.busy} onChange={profile => draft.voice({ profile })} />
        <Range label="Velocità" value={avatar.voice.speed} min={.75} max={1.25} format={n => `${n.toFixed(2)}×`} change={speed => draft.voice({ speed })} />
        <Range label="Tono" value={avatar.voice.pitch} min={-3} max={3} format={n => `${n > 0 ? '+' : ''}${n.toFixed(2)}`} change={pitch => draft.voice({ pitch })} />
        <div className="toggle-block">
          <label className="toggle">Risate e sospiri nella voce<input type="checkbox" role="switch" aria-describedby="sounds-help" checked={avatar.voice.vocal_tags && avatar.voice.model === 'omnivoice'} disabled={avatar.voice.model !== 'omnivoice'} onChange={e => draft.voice({ vocal_tags: e.target.checked })} /></label>
          <p className="field-help" id="sounds-help">{avatar.voice.model === 'omnivoice' ? 'Acceso, Ugo sa che può ridere, sospirare o sbuffare dove serve; spento, non lo fa.' : 'Risate e sospiri sono disponibili con OmniVoice.'}</p>
        </div>
      </>}
      {tab === 'suoni' && <>
        <label className="toggle">Musica attiva<input type="checkbox" role="switch" checked={library.music_enabled} onChange={e => { const next = { ...library, music_enabled: e.target.checked }; draft.change(next); session.audioPreferences(next); }} /></label>
        <label className="toggle">Effetti attivi<input type="checkbox" role="switch" checked={library.effects_enabled} onChange={e => { const next = { ...library, effects_enabled: e.target.checked }; draft.change(next); session.audioPreferences(next); }} /></label>
        <div className="pane-group">
          <AssetInput label="Musica di sottofondo" asset={avatar.music?.asset} change={asset => draft.edit({ music: asset ? { volume: .22, speech_volume: .055, loop: true, fade_ms: 700, ...avatar.music, asset } : null })} {...assets} />
          <p className="field-help">Parte mentre preparo la risposta e continua più piano sotto la voce.</p>
          {avatar.music && <>
            <Range label="Volume durante l’attesa" value={avatar.music.volume} change={volume => draft.edit({ music: { ...avatar.music!, volume } })} />
            <Range label="Volume sotto la voce" value={avatar.music.speech_volume} change={speech_volume => draft.edit({ music: { ...avatar.music!, speech_volume } })} />
            <Range label="Dissolvenza" value={avatar.music.fade_ms} max={5000} step={100} format={n => `${(n / 1000).toFixed(1)} s`} change={fade_ms => draft.edit({ music: { ...avatar.music!, fade_ms } })} />
            <label className="toggle">Ripeti la musica<input type="checkbox" role="switch" checked={avatar.music.loop} onChange={e => draft.edit({ music: { ...avatar.music!, loop: e.target.checked } })} /></label>
          </>}
        </div>
        <details className="avatar-details"><summary>Effetti nei momenti della conversazione</summary><div className="avatar-detail-body">{HOOKS.map(hook => <div className="avatar-hook" key={hook.id}>
          <AssetInput label={hook.label} asset={avatar.effects[hook.id]?.asset} change={asset => { const effects = { ...avatar.effects }; if (asset) effects[hook.id] = { asset, volume: effects[hook.id]?.volume ?? .35 }; else delete effects[hook.id]; draft.edit({ effects }); }} {...assets} />
          {avatar.effects[hook.id] && <Range label={`Volume: ${hook.label.toLowerCase()}`} value={avatar.effects[hook.id]!.volume} change={volume => draft.edit({ effects: { ...avatar.effects, [hook.id]: { ...avatar.effects[hook.id]!, volume } } })} />}
        </div>)}<p className="field-help">Gli effetti di interruzione ed errore restano silenziosi con il microfono acceso.</p></div></details>
      </>}
    </fieldset>
    <div className="avatar-save"><p role="status">{draft.status}</p><div>{trying ? <button className="btn" onClick={() => session.stopVoice()}>Interrompi prova</button> : <button className="btn" title="Prova senza salvare. Una risposta in corso verrà interrotta." disabled={!connected || draft.busy} onClick={() => void draft.preview()}>Prova avatar</button>}<button className="btn dark" disabled={!draft.dirty || draft.busy || !avatar.name.trim() || !avatar.welcome.every(line => line.trim()) || !avatar.composer_placeholder.trim()} onClick={() => void draft.save()}>{draft.saving ? 'Salvo…' : 'Salva'}</button></div></div>
  </section>;
}
