import { useEffect } from 'react';
import { WHATS_NEW } from '@/data/whatsNew';
import { Ic, X } from './icons';

const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** The release notes sheet behind the wordmark's Beta tag. Click outside or press Escape to close. */
export function WhatsNew({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay whatsnew" onClick={onClose} role="dialog" aria-modal aria-label="What's new">
      <div className="panel glass strong" onClick={(e) => e.stopPropagation()}>
        <div className="row between" style={{ marginBottom: 14 }}>
          <div>
            <div className="eyebrow">What's new</div>
            <h2 className="title" style={{ fontSize: 26 }}>Beta {__APP_VERSION__}</h2>
          </div>
          <button className="btn ghost" style={{ minHeight: 38, padding: '0 12px' }} onClick={onClose} aria-label="Close"><Ic icon={X} /></button>
        </div>
        <ul className="news-list">
          {WHATS_NEW.map((e) => (
            <li key={e.title}><time dateTime={e.date}>{fmt(e.date)}</time><b>{e.title}</b><p>{e.body}</p></li>
          ))}
        </ul>
      </div>
    </div>
  );
}
