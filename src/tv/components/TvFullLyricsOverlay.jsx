import { useEffect, useRef } from 'react';
import { SpatialNavigation } from '@noriginmedia/norigin-spatial-navigation';
import { X } from 'lucide-react';

const SCROLL_STEP = 200;

/**
 * Overlay « Letra e contexto » — la notícia (`context`, facultatif) à gauche et les
 * paroles complètes à droite, défilables ensemble : les deux au même endroit. Un seul élément
 * interactif (Fechar) → nav spatiale en PAUSE tant que l'overlay est monté
 * (même pattern que TvContextOverlay) : Haut/Bas défilent, OK/Espace ferme. Le
 * Retour est géré par le backInterceptor du parent (fiche).
 */
export default function TvFullLyricsOverlay({ title, lyrics, loading = false, context = '', contextFooter = null, onClose }) {
  const bodyRef = useRef(null);

  useEffect(() => {
    SpatialNavigation.pause();
    const onKey = (e) => {
      if (e.key === 'ArrowUp') { e.preventDefault(); bodyRef.current?.scrollBy({ top: -SCROLL_STEP, behavior: 'smooth' }); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); bodyRef.current?.scrollBy({ top: SCROLL_STEP, behavior: 'smooth' }); }
      else if (e.key === 'Enter' || e.key === ' ' || e.key === 'k') { e.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); SpatialNavigation.resume(); };
  }, [onClose]);

  const lines = (lyrics || '').replace(/\r/g, '').split('\n');
  const letra = (
    <>
      {loading && !lyrics ? <p className="tvd-lyrics-line" role="status">Carregando a letra…</p> : null}
      {lines.map((line, i) => (
        line.trim()
          ? <p key={i} className="tvd-lyrics-line">{line}</p>
          : <p key={i} className="tvd-lyrics-line tvd-lyrics-gap">&nbsp;</p>
      ))}
    </>
  );

  return (
    <div className="tvd-overlay tvd-lyrics-overlay">
      <div className={`tvd-lyrics-panel ${context ? 'has-context' : ''}`}>
        <h2 className="tvd-lyrics-title">{title}</h2>
        <div ref={bodyRef} className="tvd-lyrics-body">
          {context ? (
            <div className="tvd-lyrics-columns">
              <section aria-label="Contexto">
                <h3 className="tvd-lyrics-heading">Contexto</h3>
                <p className="tvd-lyrics-context">{context}</p>
                {contextFooter}
              </section>
              <section aria-label="Letra">
                <h3 className="tvd-lyrics-heading">Letra</h3>
                {letra}
              </section>
            </div>
          ) : letra}
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar letra" className="tvd-lyrics-close is-focused">
          <X size={18} /> Fechar
        </button>
      </div>
    </div>
  );
}
