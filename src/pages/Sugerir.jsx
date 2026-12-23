import { useState } from 'react';
import { Link } from 'react-router-dom';
import { pageSeo } from '@/lib/pageSeo';
import { useSEO } from '@/hooks/useSEO';
import { sendSuggestion } from '@/api/suggestions';

const CONTACT_EMAIL = 'contact@amusicadasegunda.com';
const FIELD = 'mt-2 w-full rounded-2xl border border-white/20 bg-white/5 px-4 py-3 text-base text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-[#FDE047]';

/** Page « Sugira uma notícia » : un texte et un lien facultatif, sans nom ni e-mail. */
export default function Sugerir() {
  useSEO(pageSeo('/sugerir'));
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [status, setStatus] = useState('idle'); // idle | sending | sent | error

  const submit = async (event) => {
    event.preventDefault();
    if (status === 'sending') return;
    setStatus('sending');
    try {
      await sendSuggestion({ message, link });
      setMessage('');
      setLink('');
      setStatus('sent');
    } catch {
      setStatus('error');
    }
  };
  const mailto = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Sugestão de notícia')}&body=${encodeURIComponent([message, link].filter(Boolean).join('\n\n'))}`;

  return (
    <div data-hide-install-banner className="mx-auto w-full max-w-xl px-5 py-8 text-white">
      <h1 className="text-3xl font-black tracking-tight">Sugira uma notícia</h1>
      <p className="mt-3 text-base leading-7 text-white/75">
        Viu uma notícia que merece virar música? Conte aqui. Toda segunda sai uma nova.
      </p>

      {status === 'sent' ? (
        <div role="status" className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-5">
          <p className="text-lg font-bold">Recebido, obrigado!</p>
          <p className="mt-1 text-sm text-white/70">Se a notícia virar música, você ouve numa segunda-feira.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={() => setStatus('idle')} className="min-h-[48px] rounded-full border border-white/20 px-5 text-sm font-bold">Sugerir outra</button>
            <Link to="/" className="inline-flex min-h-[48px] items-center rounded-full bg-[#FDE047] px-5 text-sm font-black text-black">Ouvir a música da semana</Link>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-5">
          <label className="block text-sm font-bold">
            Qual é a notícia?
            <textarea required minLength={5} maxLength={500} rows={4} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder="Ex.: o trem parou de novo na hora do rush" className={FIELD} />
          </label>
          <label className="block text-sm font-bold">
            Link da matéria <span className="font-normal text-white/60">(opcional)</span>
            <input type="url" inputMode="url" maxLength={500} pattern="https?://.+" value={link} onChange={(e) => setLink(e.target.value)}
              placeholder="https://" className={FIELD} />
          </label>
          {status === 'error' ? (
            <p role="alert" className="text-sm text-white/85">
              O envio não funcionou. <a href={mailto} className="font-bold text-[#FDE047] underline">Mande por e-mail</a>, o texto já vai junto.
            </p>
          ) : null}
          <button type="submit" disabled={status === 'sending'} className="min-h-[52px] w-full rounded-full bg-[#FDE047] px-6 text-base font-black text-black disabled:opacity-60">
            {status === 'sending' ? 'Enviando…' : 'Enviar sugestão'}
          </button>
          <p className="text-xs leading-5 text-white/60">Não pedimos nome nem e-mail. Não escreva dados pessoais.</p>
        </form>
      )}
    </div>
  );
}
