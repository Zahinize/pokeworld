import { OceanBackdrop } from '../components/common';
import { Wordmark } from '../components/Wordmark';

/** Boot screen: the wordmark over one labelled progress bar — the label sits inside the bar (USER RULING 2026-12-11: no
 *  "Sea Reef" subtitle, no caption under the bar; it reads "Fetching Pokédex…"). */
export function LoadingScreen({ progress, label }: { progress: number; label: string }) {
  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner center" style={{ maxWidth: 420 }}>
          <Wordmark />
          <div className="progress labeled" style={{ margin: '28px auto 0', maxWidth: 320 }} role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${Math.round(progress * 100)}%` }} />
            <span>{label}</span>
          </div>
        </div>
      </div>
    </>
  );
}
