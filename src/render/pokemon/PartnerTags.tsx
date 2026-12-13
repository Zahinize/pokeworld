/**
 * Small floating trainer tag (framed avatar + username) beneath each active companion, so your team
 * stands out from the wild reef at a glance. Two Html elements max — negligible cost.
 * The face and frame are the trainer card's (USER FEEDBACK 2026-12-13); a guest shows their trainer's first name.
 */
import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { session } from '@/engine/GameSession';
import { useStore } from '@/state/store';
import { useAuth } from '@/state/auth';
import { getTrainer } from '@/data/trainers';
import { ownAvatar } from '@/net/sync';
import { Avatar } from '@/ui/components/common';

function Tag({ slot }: { slot: 0 | 1 }) {
  const group = useRef<THREE.Group>(null);
  const save = useStore((s) => s.save);
  const username = useAuth((s) => s.user?.username ?? null);
  const trainer = getTrainer(save.trainer?.id);
  const visible = useRef(false);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const eco = session.eco;
    const e = eco?.byId.get(session.activePartners[slot]);
    const show = !!e && e.state !== 'ko' && e.state !== 'removed' && e.state !== 'caught';
    if (show !== visible.current) { visible.current = show; g.visible = show; }
    if (e && show) g.position.set(e.x, e.y - e.species.size * 0.5 - 0.4, e.z);
  });
  const name = username ?? trainer?.name.split(' ')[0] ?? null;
  if (!name) return null;
  return (
    <group ref={group} visible={false}>
      <Html center distanceFactor={6.5} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div className="partner-tag">
          <Avatar avatar={ownAvatar(save)} frame={save.profile.frame} size={32} className="pt-avatar" />
          <span className="pt-name">{name}</span>
        </div>
      </Html>
    </group>
  );
}

export function PartnerTags() {
  const enabled = useStore((s) => s.mission !== null);
  if (!enabled || !session.companionsEnabled) return null;
  return (<><Tag slot={0} /><Tag slot={1} /></>);
}
