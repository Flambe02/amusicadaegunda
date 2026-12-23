/**
 * Titres et descriptions des pages (balise <title>, meta description, og:, JSON-LD).
 *
 * UNE seule règle pour le HTML statique (scripts/generate-stubs.cjs, qui importe ce
 * module) et pour les pages React (useSongSEO, Categoria) : les deux couches écrivent
 * exactement le même texte. Module sans dépendance, lisible par Node comme par Vite.
 *
 * Limites : titre ≤ 60 caractères, description ≤ 160. Le contrôle du build
 * (scripts/check-seo-text.cjs) avertit de tout dépassement.
 */
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 160;
export const SITE_NAME = 'A Música da Segunda';
const SITE_SUFFIX = ` | ${SITE_NAME}`;

/** Thème d'une catégorie, tel qu'il se lit après « paródia sobre ». Sans entrée : pas de thème. */
export const SEO_THEMES = {
  politica: 'política',
  economia: 'economia',
  esporte: 'esporte',
  cultura: 'cultura',
  midia: 'mídia',
  policia: 'casos de polícia',
  seguranca: 'segurança pública',
  internacional: 'notícias do mundo',
  cidades: 'o caos urbano',
  gastronomia: 'comida',
  tecnologia: 'tecnologia',
  saude: 'saúde',
};

const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim();

const PARODY_SUFFIX = /\s+em paródia musical$/i;
// Mots qui ne peuvent pas finir une phrase : ce qui reste d'une coupe automatique.
const DANGLING_WORD = /[\s,;:—–-]+(?:a|o|as|os|um|uma|e|ou|de|do|da|dos|das|em|no|na|nos|nas|com|por|para|que|como|onde|cada|sobre|desde|mas)$/i;

/**
 * Sous-titre d'une chanson, tel qu'affiché. Beaucoup ont été générés en coupant la
 * description puis en collant « em paródia musical » : « … desde o em paródia musical ».
 * Ceux-là perdent le suffixe et les mots orphelins, et finissent par « … » s'ils sont
 * coupés. Les sous-titres rédigés (« O escândalo VR em paródia ») ne changent pas.
 * @param {{ subtitle?: string|null, description?: string|null }} song
 */
export function displaySubtitle(song) {
  const subtitle = clean(song?.subtitle);
  if (!PARODY_SUFFIX.test(subtitle)) return subtitle;
  const core = subtitle.replace(PARODY_SUFFIX, '');
  const description = clean(song?.description);
  const fromDescription = description.startsWith(core);
  if (!fromDescription && core.length < 62) return subtitle;

  let text = core;
  while (DANGLING_WORD.test(text)) text = text.replace(DANGLING_WORD, '');
  const complete = fromDescription && /^(?:[.!?…]|$)/.test(description.slice(core.length));
  return complete ? text : `${text}…`;
}

/** Leçon du Modo Aprender (/apprendre/<slug>/) : même texte dans la page statique et React. */
export function lessonSeoTitle(title) {
  return `Aprender português com “${clean(title)}”`;
}
export function lessonSeoDescription(title) {
  return `Aula de português brasileiro com a paródia “${clean(title)}”: letra traduzida para o francês, vocabulário, gramática e karaokê.`;
}

/** Coupe entre deux mots — dernier recours pour un titre de chanson hors norme. */
function cutAtWord(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:—–-]+$/, '');
}

/** Ajoute « | A Música da Segunda » seulement si le tout tient dans la limite. */
export function withSiteName(title) {
  return title.length + SITE_SUFFIX.length <= TITLE_MAX ? title + SITE_SUFFIX : title;
}

/**
 * Titre d'une page chanson : « <Título> — paródia sobre <tema> », puis des formes de
 * plus en plus courtes tant que ça dépasse 60 caractères.
 * @param {{ title?: string, category?: string|null, karaoke?: boolean }} song
 */
export function songSeoTitle(song) {
  const name = clean(song?.title);
  if (!name) return SITE_NAME;
  const theme = SEO_THEMES[song?.category];
  const forms = [
    // Chanson avec karaokê : ce qu'on tape sur Google (« karaokê … », « letra … »).
    // Le thème reste dans la description et la page.
    ...(song?.karaoke ? [`${name} (paródia) — letra e karaokê`, `${name} — letra e karaokê`] : []),
    theme ? `${name} — paródia sobre ${theme}` : null,
    `${name} — paródia musical`,
    `${name} — paródia`,
    `${clean(name.replace(/\s*\([^)]*\)/g, ''))} — paródia`,
  ].filter(Boolean);
  const base = forms.find((form) => form.length <= TITLE_MAX) || `${cutAtWord(name, TITLE_MAX - 10)} — paródia`;
  return withSiteName(base);
}

/**
 * Catégories retirées : leur page renvoie vers celle qui a reçu leurs chansons
 * (HTML statique : redirection noindex + canonical ; React : <Navigate>).
 */
export const CATEGORY_REDIRECTS = { energia: 'cidades' };

/** Titre d'une page de catégorie. */
export function categorySeoTitle(slug, label) {
  const theme = SEO_THEMES[slug];
  return withSiteName(theme ? `Paródias sobre ${theme}` : `${clean(label)} — paródias musicais`);
}

/** Description d'une page de catégorie. */
export const CATEGORY_DESCRIPTIONS = {
  internacional: 'Paródias sobre geopolítica, diplomacia e eventos fora do Brasil.',
  midia: 'Sátiras sobre jornalismo, redes sociais e comunicação.',
  cidades: 'Paródias sobre chuva, apagão, trem parado e o caos do dia a dia nas grandes cidades.',
  esporte: 'Paródias do universo do esporte brasileiro e internacional.',
  cultura: 'Sátiras sobre carnaval, entretenimento e vida cultural brasileira.',
  outros: 'Músicas sobre temas variados do cotidiano.',
  saude: 'Paródias sobre saúde pública, medicina e bem-estar.',
  policia: 'Sátiras sobre segurança pública e casos policiais.',
  politica: 'Músicas sobre política brasileira, eleições e mandatos.',
  seguranca: 'Paródias sobre violência urbana e segurança pública.',
  tecnologia: 'Sátiras sobre startups, inteligência artificial e inovação.',
  gastronomia: 'Músicas sobre gastronomia, culinária e cultura alimentar.',
  economia: 'Paródias sobre economia, inflação, preços, mercado e finanças do Brasil.',
};

/** Archive d'une année (/arquivo/:year). */
export function archiveSeoTitle(year) {
  return `Paródias de ${year} — ${SITE_NAME}`;
}
export function archiveSeoDescription(year, count) {
  return `Arquivo completo: ${count} paródias musicais publicadas por ${SITE_NAME} em ${year}, sobre política, economia, cultura e muito mais.`;
}

/** Phrases d'un texte. Une abréviation ou un nombre (« Jr. foi », « 75,94% ») ne coupe pas. */
export function splitSentences(text) {
  return clean(text)
    .replace(/([.!?]["”»)]?)\s+(?=["“«(]?[A-ZÀ-Ý0-9])/g, '$1\u0000') // pas de (?<=…) : iOS < 16.4 ne démarre plus
    .split('\u0000')
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** Une phrase entière, terminée proprement, sans points de suspension (ils se liraient comme une coupure). */
const isWholeSentence = (sentence) => /[.!?]["”»)]?$/.test(sentence) && !/\.\.\.|…/.test(sentence);

/**
 * Description d'une page chanson : la phrase de `context_short` si elle est remplie,
 * sinon les premières phrases ENTIÈRES de la description, puis « Letra, contexto e
 * karaokê. ». Jamais de phrase coupée : si la première ne tient pas, la première
 * phrase plus courte du texte qui nomme la chanson (elle se comprend seule) ; sinon
 * une description plus courte.
 * @param {{ title?: string, description?: string|null, context_short?: string|null, karaoke?: boolean }} song
 */
export function songSeoDescription(song) {
  const tail = song?.karaoke ? 'Letra, contexto e karaokê.' : 'Letra e contexto.';
  const budget = DESCRIPTION_MAX - tail.length - 1;
  const fits = (text) => text.length <= budget;

  const short = clean(song?.context_short);
  if (short && fits(short)) return `${/[.!?]["”»)]?$/.test(short) ? short : `${short}.`} ${tail}`;

  const name = clean(song?.title);
  const sentences = splitSentences(String(song?.description || '').replace(/\*+/g, ''));
  let lead = '';
  for (const sentence of sentences) {
    const next = lead ? `${lead} ${sentence}` : sentence;
    if (!isWholeSentence(sentence) || !fits(next)) break;
    lead = next;
  }
  if (!lead && name) lead = sentences.find((sentence) => isWholeSentence(sentence) && fits(sentence) && sentence.includes(name)) || '';
  if (!lead) {
    lead = name ? `“${name}”, paródia musical de ${SITE_NAME}.` : `Paródia musical de ${SITE_NAME}.`;
  }
  return `${lead} ${tail}`;
}
