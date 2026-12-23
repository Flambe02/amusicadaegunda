import { useState } from 'react';
import { Share2 } from 'lucide-react';
import { shareScore } from '@/lib/scoreShare';
import { trackEvent } from '@/lib/analytics';

const LABELS = { idle: 'Compartilhar nota', loading: 'Preparando…', downloaded: 'Imagem salva', error: 'Tentar de novo' };

/** « Compartilhar nota » : image au format Story + message avec le lien de la chanson. */
export default function ShareScoreButton({ result, className, iconSize = 20 }) {
  const [status, setStatus] = useState('idle');
  const onClick = async () => {
    if (status === 'loading') return;
    setStatus('loading');
    try {
      const outcome = await shareScore(result);
      trackEvent('karaoke_share_score', { outcome });
      setStatus(outcome === 'downloaded' ? 'downloaded' : 'idle');
    } catch {
      setStatus('error');
    }
  };
  return (
    <button type="button" className={className} onClick={onClick} aria-live="polite">
      <Share2 size={iconSize} aria-hidden="true" /> {LABELS[status]}
    </button>
  );
}
