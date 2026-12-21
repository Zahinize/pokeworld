/**
 * Over a boat scene — the arrival, and the finale with its closing title card and fade (2026-12-22): cinema bars, the line being spoken with its speaker's name in their colour,
 * and a way out — the Skip button, or Esc / Enter / Space.
 */
import { useEffect } from 'react';
import { useStore } from '@/state/store';
import { session } from '@/engine/GameSession';
import { getTrainer } from '@/data/trainers';

export function ArrivalOverlay() {
  const arrival = useStore((s) => s.arrival);
  const isTouch = useStore((s) => s.isTouch);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); session.skipCine(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const who = arrival ? getTrainer(arrival.speaker) : undefined;
  return (
    <div className="arrival-overlay">
      <div className="arrival-bar top" />
      <div className="arrival-bar bottom" />
      {arrival && arrival.card && (
        <>
          <div className="arrival-fade" />
          <div className="arrival-card" key={arrival.text}><span className="eyebrow">Sea World complete</span><b>{arrival.text}</b></div>
        </>
      )}
      {arrival && !arrival.card && (
        <div className="arrival-caption" key={arrival.text}>
          <span className="who" style={{ color: who?.accent }}>{who?.name ?? arrival.speaker}</span>
          <span className="line">{arrival.text}</span>
        </div>
      )}
      <button className="arrival-skip interactive" onClick={() => session.skipCine()}>Skip {isTouch ? '›' : <span className="kbd">Esc</span>}</button>
    </div>
  );
}
