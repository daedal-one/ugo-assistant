import { session } from '../../core/session';
import { useStore } from '../../core/store';
import { Icon } from '../Icons';

/** Mute is the same setting as «Legga le risposte ad alta voce». */
export function Volume() {
  const readAloud = useStore(s => s.readAloud), volume = useStore(s => s.volume), percent = Math.round(volume * 100);
  return (
    <div className="volume" role="group" aria-label="Voce">
      <button type="button" className="mute" aria-label="Silenzia la voce" aria-pressed={!readAloud} title={readAloud ? 'Silenzia la voce' : 'Riattiva la voce'}
        onClick={() => session.readAloud(!readAloud)}>
        <Icon name={readAloud && volume > 0 ? 'i-volume' : 'i-volume-off'} />
      </button>
      <input type="range" aria-label="Volume" aria-valuetext={`${percent}%`} min={0} max={100} step={5} value={percent}
        onChange={e => session.volume(Number(e.target.value) / 100)} />
    </div>
  );
}
