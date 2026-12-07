/** Sign up / log in / play as guest, reached from the menus (the landing page carries the same card). */
import { OceanBackdrop } from '../components/common';
import { Wordmark } from '../components/Wordmark';
import { AuthCard } from '../components/AuthCard';

export function AuthScreen({ onDone }: { onDone: () => void }) {
  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner center" style={{ maxWidth: 460 }}>
          <Wordmark style={{ marginBottom: 10 }} />
          <AuthCard mode="auth" onDone={onDone} />
        </div>
      </div>
    </>
  );
}
