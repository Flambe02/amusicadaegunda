import { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { dismissPushInvite, enablePush, getPushInviteKey } from '@/lib/push';

const DELAY_MS = 3000;

/**
 * « Avisar toda segunda » : app installée sur téléphone seulement, et seulement quand
 * l'envoi est en place en ligne (getPushInviteKey interroge la fonction `push`).
 */
export default function PushCTA() {
  const [key, setKey] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | loading | done | denied | error

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      getPushInviteKey().then((value) => { if (alive) setKey(value); }).catch(() => {});
    }, DELAY_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (status !== 'done') return undefined;
    const timer = setTimeout(() => setKey(null), DELAY_MS);
    return () => clearTimeout(timer);
  }, [status]);

  if (!key) return null;

  const activate = async () => {
    setStatus('loading');
    try {
      await enablePush(key);
      setStatus('done');
    } catch (error) {
      setStatus(error?.message === 'denied' ? 'denied' : 'error');
    }
  };
  const close = () => { dismissPushInvite(); setKey(null); };

  const text = {
    done: 'Pronto! Você recebe um aviso quando sair a próxima música.',
    denied: 'Avisos bloqueados. Para ativar, abra os ajustes do celular.',
    error: 'Não deu certo agora. Tente de novo.',
  }[status] || 'Quer um aviso quando sair a música da semana?';

  return (
    <div
      role="region"
      aria-label="Aviso da segunda"
      className="fixed inset-x-4 z-50 mx-auto max-w-sm rounded-2xl border border-white/10 bg-[#111217] p-4 text-white shadow-app-float"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)' }}
    >
      <div className="flex items-start gap-3">
        <Bell className="mt-0.5 h-5 w-5 flex-shrink-0 text-[#FDE047]" aria-hidden="true" />
        <p role="status" className="min-w-0 flex-1 text-sm font-medium leading-snug">{text}</p>
        <button type="button" onClick={close} aria-label="Fechar" className="-m-2 flex h-11 w-11 items-center justify-center text-white/70">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      {status === 'done' || status === 'denied' ? null : (
        <button
          type="button"
          onClick={activate}
          disabled={status === 'loading'}
          className="mt-3 min-h-[48px] w-full rounded-full bg-[#FDE047] px-5 text-sm font-black text-black disabled:opacity-60"
        >
          {status === 'loading' ? 'Ativando…' : 'Avisar toda segunda'}
        </button>
      )}
    </div>
  );
}
