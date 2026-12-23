// « Sugira uma notícia » — suggestions du public, lecture et suppression.
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { deleteSuggestion, listSuggestions } from '@/api/suggestions';
import { newsSource } from '@/lib/newsSource';
import { logger } from '@/lib/logger';

export default function SugestoesPage() {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error

  const load = useCallback(() => {
    setStatus('loading');
    listSuggestions()
      .then((data) => { setRows(data); setStatus('ready'); })
      .catch((error) => { logger.warn('Sugestões (admin) indisponíveis:', error); setStatus('error'); });
  }, []);
  useEffect(() => { load(); }, [load]);

  const remove = async (id) => {
    if (!window.confirm('Apagar esta sugestão?')) return;
    try {
      await deleteSuggestion(id);
      setRows((prev) => prev.filter((row) => row.id !== id));
    } catch (error) {
      logger.warn('Sugestão não apagada:', error);
      setStatus('error');
    }
  };

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Sugestões de notícia</h1>
          <p className="text-sm text-gray-500">Enviadas pelo público em /sugerir, da mais recente à mais antiga.</p>
        </div>
        <Button onClick={load} variant="outline" size="sm" className="gap-1.5" disabled={status === 'loading'}>
          <RefreshCw size={14} /> Atualizar
        </Button>
      </div>
      <div className="rounded-xl border border-white/10 bg-gray-900 p-5">
        {status === 'loading' ? <p className="text-sm text-gray-500">Carregando…</p>
          : status === 'error' ? (
            <p className="text-sm text-gray-500">
              Sugestões indisponíveis. A migração <code className="text-gray-300">20261223120000_push_news_suggestions.sql</code> já foi aplicada no Supabase?
            </p>
          ) : rows.length === 0 ? <p className="text-sm text-gray-500">Nenhuma sugestão ainda.</p>
            : (
              <ul className="divide-y divide-white/5">
                {rows.map((row) => {
                  const source = newsSource({ news_url: row.link });
                  return (
                    <li key={row.id} className="flex items-start gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="whitespace-pre-line break-words text-sm text-gray-200">{row.message}</p>
                        <p className="mt-1 text-xs text-gray-500">
                          {new Date(row.created_at).toLocaleString('pt-BR')}
                          {source ? <> · <a href={source.url} target="_blank" rel="noopener noreferrer nofollow" className="text-purple-300 underline">{source.label}</a></> : null}
                        </p>
                      </div>
                      <Button onClick={() => remove(row.id)} variant="ghost" size="sm" aria-label="Apagar sugestão"><Trash2 size={14} /></Button>
                    </li>
                  );
                })}
              </ul>
            )}
      </div>
    </>
  );
}
