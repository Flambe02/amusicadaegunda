require('dotenv').config();
const fs = require('fs-extra');
const path = require('path');
const { songSameAs, ENTITY_ID } = require('./seo-entity.cjs');
const sobreContent = require('./sobre.content.json');
const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const {
  baseHtml,
  orgJsonLd,
  websiteJsonLd,
  playlistJsonLd,
  musicRecordingJsonLd,
  breadcrumbsJsonLd,
  extractYouTubeId,
  buildYouTubeUrls
} = require('./seo-templates.cjs');

const cfg = require('./seo.config.json');
const seoPages = require('./seo.pages.json');
const guiaExamples = require('./guia.examples.json');
const whatsappChannel = cfg.brand.links.whatsappChannel || '';
const songsPath = path.resolve('content', 'songs.json');
const songs = fs.existsSync(songsPath) ? JSON.parse(fs.readFileSync(songsPath, 'utf8')) : [];

// Modo Aprender (bêta) — fiches des deux chansons pilotes, pour le stub /apprendre.
// Ce script CJS ne peut pas `require()` src/lib/learnContent.js (module ESM) : le
// codebase gère déjà ce cas ailleurs (seo-templates.cjs réimplémente en CJS les
// mêmes fonctions que src/lib/utils.js) — même principe ici, réimplémentation locale
// minimale plutôt que de convertir la chaîne ESM du runtime.
const LEARN_FICHES = [
  require(path.resolve('src/content/learn/camarada-quer-cpf.json')),
  require(path.resolve('src/content/learn/eu-sou-um-ovo.json')),
];
// ⚠️ Doit rester synchronisé avec BUTTONDOWN_USERNAME dans src/lib/buttondown.js —
// même valeur, même garde-fou (voir ce fichier pour le détail du raisonnement).
const BUTTONDOWN_USERNAME = 'amusicadasegunda';
const BUTTONDOWN_CONFIGURED = BUTTONDOWN_USERNAME !== 'REMPLACER_PAR_IDENTIFIANT_BUTTONDOWN';

// Derive launch year dynamically from earliest datePublished
const launchYear = songs.reduce((min, s) => {
  if (!s.datePublished) return min;
  const y = new Date(s.datePublished + 'T12:00:00Z').getFullYear();
  return y < min ? y : min;
}, new Date().getFullYear());

const OUT = path.resolve('dist');
const IMAGE = cfg.brand.logo || '/images/og-default.jpg';
const siteUrl = cfg.siteUrl;

// ✅ SEO: Image sociale dédiée 1200x630 (vs logo transparent inadapté pour OG/Twitter).
// Utilisée comme og:image par défaut pour toutes les pages sans miniature propre.
const OG_IMAGE = '/images/og-caipivara-1200x630.jpg';
const OG_IMAGE_W = 1200;
const OG_IMAGE_H = 630;

// ✅ Source unique des libellés/descriptions de catégories (inclut "economia").
// Hoistée au niveau module pour être disponible dès la boucle des chansons.
const CATEGORY_LABELS = {
  internacional: 'Internacional',
  midia: 'Mídia',
  energia: 'Energia', // retirée : sa page redirige vers « cidades » dès qu'elle est vide
  cidades: 'Cidades',
  esporte: 'Esporte',
  cultura: 'Cultura',
  outros: 'Outros',
  saude: 'Saúde',
  policia: 'Polícia',
  politica: 'Política',
  seguranca: 'Segurança',
  tecnologia: 'Tecnologia',
  gastronomia: 'Gastronomia',
  economia: 'Economia',
};

// Format a YYYY-MM-DD date in Brazilian Portuguese ("3 de julho de 2025")
function formatDatePtBR(dateStr) {
  if (!dateStr) return null;
  const months = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const d = new Date(dateStr + 'T12:00:00Z');
  return `${d.getUTCDate()} de ${months[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
}

// ✅ SEO: stub de redirection (meta-refresh + canonical + JS) — GitHub Pages ne
// supporte pas les 301 server-side, c'est le mécanisme retenu pour les redirections.
function redirectStubHtml(targetUrl, label) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=${targetUrl}">
  <link rel="canonical" href="${targetUrl}">
  <meta name="robots" content="noindex, follow">
  <title>Redirection - A Música da Segunda</title>
  <script>
    window.location.replace('${targetUrl}');
  </script>
</head>
<body>
  <p>Redirection en cours vers <a href="${targetUrl}">${label}</a>...</p>
</body>
</html>`;
}

// ✅ SEO: anciennes URLs / slugs malformés repérés dans Google Search Console.
// Chaque entrée génère un stub de redirection vers la bonne URL (évite les 404).
const LEGACY_REDIRECTS = [
  // Slug malformé (tiret final) — la bonne page est ta-na-hora-do-acordo-chegar
  { from: 'musica/ta-na-hora-do-acordo-chegar-', to: '/musica/ta-na-hora-do-acordo-chegar/' },
  // Pages retirées de l'app (même destination que src/pages/index.jsx)
  { from: 'calendar', to: '/musica/' },
  { from: 'adventcalendar', to: '/musica/' },
];

// 🔧 Extraire les scripts React depuis dist/index.html
function extractScriptsFromIndex() {
  const indexPath = path.resolve('dist', 'index.html');
  if (!fs.existsSync(indexPath)) {
    console.warn('⚠️ dist/index.html non trouvé, stubs sans scripts React');
    return { js: '', css: '' };
  }
  
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  
  // Extraire le script JS principal
  const jsMatch = indexHtml.match(/<script type="module" crossorigin src="([^"]+)"><\/script>/);
  const jsScript = jsMatch ? `<script type="module" crossorigin src="${jsMatch[1]}"></script>` : '';
  
  // Extraire le CSS principal
  const cssMatch = indexHtml.match(/<link rel="stylesheet" crossorigin href="([^"]+)">/);
  const cssLink = cssMatch ? `<link rel="stylesheet" crossorigin href="${cssMatch[1]}">` : '';
  
  // Page périmée après une mise en ligne : avant le CSS et le JS, pour voir leur échec.
  const recovery = indexHtml.match(/<script id="amds-stale-recovery">[\s\S]*?<\/script>/)?.[0] || '';
  if (!recovery) console.warn('⚠️ amds-stale-recovery absent de dist/index.html');

  // Tablette en portrait : la version mobile, agrandie (src/lib/tabletViewport.js).
  const viewport = indexHtml.match(/<script id="amds-viewport">[\s\S]*?<\/script>/)?.[0] || '';
  if (!viewport) console.warn('⚠️ amds-viewport absent de dist/index.html');

  // Extraire pwa-install.js
  const pwaScript = '<script src="/pwa-install.js"></script>';
  
  return { 
    js: jsScript,
    css: `${viewport}\n${recovery}\n${cssLink}`,
    pwa: pwaScript
  };
}

(async () => {
  // La règle des titres et descriptions, partagée avec les pages React (module ESM).
  const { displaySubtitle, songSeoTitle, songSeoDescription, categorySeoTitle, archiveSeoTitle, archiveSeoDescription, lessonSeoTitle, lessonSeoDescription, CATEGORY_DESCRIPTIONS, CATEGORY_REDIRECTS } = await import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'src', 'lib', 'seoText.js')).href);
  const { newsSource } = await import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'src', 'lib', 'newsSource.js')).href);
  // Sous-titres coupés automatiquement : le même nettoyage que dans l'app.
  for (const s of songs) {
    s.subtitle = displaySubtitle(s) || null;
    s.name = String(s.name || '').replace(/\s+/g, ' ').trim();
  }
  await fs.ensureDir(OUT);
  
  const scripts = extractScriptsFromIndex();

  const org = orgJsonLd({
    name: cfg.brand.name,
    url: siteUrl,
    logo: `${siteUrl}${IMAGE}`,
    sameAs: cfg.brand.sameAs || []
  });
  const website = websiteJsonLd({ url: siteUrl, search: cfg.search });

  // ✅ STUB pour /musica (Playlist principale)
  const playlistDir = path.join(OUT, 'musica');
  const playlistFile = path.join(playlistDir, 'index.html');
  await fs.ensureDir(playlistDir);
  
  const playlistUrl = `${siteUrl}/musica/`;
  const playlistTitle = seoPages['/musica'].title;
  const playlistDesc = seoPages['/musica'].description;
  
  // ✅ SEO: Contenu statique visible pour les crawlers sans JavaScript
  const songListHtml = songs.map(s =>
    `    <li style="margin-bottom: 0.5rem;"><a href="${siteUrl}/musica/${s.slug}/" style="color: #2563eb; text-decoration: none;">${s.name}</a>${s.byArtist?.name ? ` — ${s.byArtist.name}` : ''}</li>`
  ).join('\n');

  const playlistBody = `
<div style="max-width: 1200px; margin: 0 auto; padding: 1rem 1rem 2rem;">
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.5rem; color: #111;">Todas as Músicas</h1>
  <p style="font-size: 1.125rem; color: #666; margin-bottom: 1.5rem;">${playlistDesc}</p>
  <nav aria-label="Lista de músicas">
    <ol style="list-style: decimal; padding-left: 1.5rem;">
${songListHtml}
    </ol>
  </nav>
  <p style="margin-top: 1.5rem;"><a href="${siteUrl}/" style="color: #2563eb;">← Voltar ao início</a></p>
</div>`;

  const playlistHtml = baseHtml({
    lang: cfg.defaultLocale,
    title: playlistTitle,
    desc: playlistDesc,
    url: playlistUrl,
    robots: 'index, follow, max-video-preview:0',
    image: `${siteUrl}${OG_IMAGE}`,
    imageWidth: OG_IMAGE_W,
    imageHeight: OG_IMAGE_H,
    body: playlistBody,
    jsonld: [
      org,
      website,
      playlistJsonLd({
        name: 'A Música da Segunda - Todas as Músicas',
        url: playlistUrl,
        tracks: songs.map(s => ({
          name: s.name,
          url: `${siteUrl}/musica/${s.slug}/`,
          byArtist: s.byArtist?.name || s.byArtist || 'A Música da Segunda'
        }))
      })
    ],
    scripts
  });
  
  const playlistVersionComment = `<!-- build:${new Date().toISOString()} -->\n`;
  await fs.writeFile(playlistFile, playlistVersionComment + playlistHtml, { encoding: 'utf8' });
  console.log(`✅ Stub /musica créé avec MusicPlaylist JSON-LD (${songs.length} tracks)`);

  // ✅ SEO: Stubs statiques pour pages éditoriales (crawlers sans JS)
  const staticPages = [
    {
      path: '/sobre',
      title: 'Sobre o Projeto — A Música da Segunda | Paródia e Sátira Musical das Notícias do Brasil',
      description: 'A Música da Segunda é um projeto de sátira musical semanal. Toda segunda-feira, um acontecimento do noticiário brasileiro vira paródia musical com letra, vídeo e contexto editorial.'
    },
    {
      path: '/guia',
      title: 'Paródia Musical no Brasil: Tradição, Humor e Sátira | A Música da Segunda',
      description: 'Guia completo sobre a história da paródia musical no Brasil — do carnaval ao YouTube. Como o formato funciona, por que fascina brasileiros há décadas e onde encontrar as melhores paródias musicais brasileiras.'
    },
    {
      path: '/blog',
      title: 'Blog - A Música da Segunda',
      description: 'Artigos e notícias sobre música, cultura e atualidades.'
    },
    {
      path: '/roda',
      title: 'A Roda de Segunda - Descubra uma Música',
      description: 'Gire a roda e descubra uma música aleatória do projeto.'
    },
    {
      path: '/sugerir',
      title: '',
      description: ''
    },
    {
      path: '/karaoke',
      title: 'Karaokê — Cante as Paródias com Letra Sincronizada | A Música da Segunda',
      description: 'Modo karaokê oficial de A Música da Segunda: cante as paródias musicais da semana com letra sincronizada na tela. No celular, no computador ou na TV.'
    },
    {
      path: '/privacy',
      title: 'Política de Privacidade — A Música da Segunda',
      description: 'Política de privacidade do A Música da Segunda: quais dados são coletados, como são protegidos e como solicitar a exclusão. Conformidade LGPD.'
    },
    {
      // ✅ SEO: /search est une route SPA (recherche désactivée). Stub 200 + noindex
      // pour supprimer le 404 GSC sans casser la fonctionnalité côté React.
      path: '/search',
      title: 'Buscar Músicas — A Música da Segunda',
      description: 'Busque entre todas as paródias musicais de A Música da Segunda.'
    },
    {
      path: '/tv',
      title: 'A Música da Segunda na sua TV — Karaokê para Google TV e Android TV',
      description: 'Baixe o app A Música da Segunda para Google TV / Android TV e cante karaokê na tela grande: letras sincronizadas, Modo Dueto e Modo Festa. Em breve também na Samsung TV.'
    },
    {
      // ✅ SEO: /festa n'a de sens que via un código/QR partagé en direto pela TV
      // (Modo Festa) — stub 200 + noindex, sinon un scan fresh sur GitHub Pages
      // tomberia no fallback 404.html (redirect para "/", perdendo o ?c=CODE).
      path: '/festa',
      title: 'Festa — A Música da Segunda',
      description: 'Entre na festa, escolha músicas para a fila do karaokê e aplauda ao vivo.'
    },
    {
      // ✅ SEO: /catalogo est l'onglet Catálogo de la nav mobile. La page indexée
      // reste /musica (le desktop y est redirigé) : stub 200 + noindex, hors sitemap,
      // pour qu'un rechargement ou un lien direct ne tombe pas dans 404.html (qui
      // renvoie vers "/"). Addendum catálogo §G.2.
      path: '/catalogo',
      title: 'Catálogo — A Música da Segunda',
      description: 'Todas as paródias de A Música da Segunda: toque na Caipivara e ela escolhe uma música pra você.'
    },
    {
      path: '/apprendre',
      title: 'Modo Aprender — Aprenda português brasileiro com paródias | A Música da Segunda',
      description: 'Beta: aprenda expressões reais do português brasileiro a partir das paródias de A Música da Segunda. Tradução linha a linha, karaokê e caderno de vocabulário.'
    }
  ];

  // Page Sobre : le texte et la FAQ validés (scripts/sobre.content.json), les mêmes que
  // dans la page affichée (src/pages/Sobre.jsx). Lisibles sans JavaScript.
  const sobreHtml = (text) => escapeHtml(String(text).replace('{count}', String(songs.length)));
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": sobreContent.faq.map((item) => ({
      "@type": "Question",
      "name": item.question,
      "acceptedAnswer": { "@type": "Answer", "text": item.answer }
    }))
  };

  const sobreBody = `
<div style="max-width: 800px; margin: 0 auto; padding: 1.5rem 1rem 3rem; font-family: Georgia, serif; line-height: 1.8; color: #222;">
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.25rem; color: #111;">A Música da Segunda</h1>
  <p style="font-size: 1.05rem; color: #666; font-style: italic; margin-bottom: 2rem;">${sobreHtml(sobreContent.tagline)}</p>

${sobreContent.intro.map((paragraph) => `  <p style="margin-bottom: 1.25rem;">${sobreHtml(paragraph)}</p>`).join('\n')}

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111;">${sobreHtml(sobreContent.howItWorksTitle)}</h2>
  <p style="margin-bottom: 1.25rem;">${sobreHtml(sobreContent.howItWorks)}</p>

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111;">${sobreHtml(sobreContent.whereToListenTitle)}</h2>
  <p style="margin-bottom: 1.25rem;">${sobreHtml(sobreContent.whereToListen)}</p>
${whatsappChannel ? `  <p style="margin-bottom: 1.25rem;"><a href="${whatsappChannel}" rel="noopener" style="color: #2563eb; text-decoration: underline;">Seguir no WhatsApp</a></p>
` : ''}
  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111;">Perguntas frequentes</h2>
${sobreContent.faq.map((item) => `
  <div style="margin-bottom: 1.5rem;">
    <h3 style="font-size: 1.1rem; font-weight: bold; color: #111; margin-bottom: 0.5rem;">${sobreHtml(item.question)}</h3>
    <p style="margin: 0;">${sobreHtml(item.answer)}</p>
  </div>`).join('\n')}

${sobreContent.aiMessage ? `
  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111;">${sobreHtml(sobreContent.aiMessageTitle)}</h2>
  <p style="margin-bottom: 1.25rem;">${sobreHtml(sobreContent.aiMessage)}</p>` : ''}

  <p style="margin-top: 2rem; display: flex; gap: 1.5rem; flex-wrap: wrap;">
    <a href="${siteUrl}/musica/" style="color: #2563eb; text-decoration: underline; font-family: sans-serif;">← Ver todas as músicas</a>
    <a href="${siteUrl}/guia/" style="color: #2563eb; text-decoration: underline; font-family: sans-serif;">Guia: paródia musical no Brasil →</a>
  </p>
</div>`;

  // ✅ AEO #11: Pillar page — "Paródia Musical no Brasil" — crawlable guide for AI citation
  const guiaBody = `
<div style="max-width: 800px; margin: 0 auto; padding: 1.5rem 1rem 3rem; font-family: Georgia, serif; line-height: 1.8; color: #222;">
  <p style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.2em; color: #888; margin-bottom: 0.5rem; font-family: sans-serif;">Guia</p>
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.5rem; color: #111; font-family: sans-serif;">O que é paródia musical? Exemplos e história no Brasil</h1>
  <p style="font-size: 0.85rem; color: #888; margin-bottom: 2rem; font-family: sans-serif;">Por A Música da Segunda</p>

  <p style="margin-bottom: 1.25rem;"><strong>Paródia musical</strong> é a arte de adaptar uma melodia conhecida com uma nova letra — geralmente satírica, cômica ou crítica de um tema atual. No Brasil, essa tradição é profunda e está entrelaçada com a história política e cultural do país. Das marchinhas de carnaval do século XX ao YouTube Shorts de hoje, a paródia musical nunca deixou de ser um dos formatos mais eficazes de comentário sobre a realidade brasileira.</p>
  <p style="margin-bottom: 1.25rem;">Na A Música da Segunda, a paródia está na letra e no humor: as melodias são originais, criadas com ferramentas de inteligência artificial.</p>

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111; font-family: sans-serif;">O que é paródia musical?</h2>
  <p style="margin-bottom: 1.25rem;">A paródia musical reutiliza a melodia de uma música existente e compõe uma letra nova com propósito diferente do original. A eficácia do formato vem da familiaridade: o ouvinte já conhece a melodia, o que cria uma ponte imediata entre a mensagem nova e o prazer sonoro. A nova letra se ancora no ritmo e na expectativa gerada pelo original.</p>
  <p style="margin-bottom: 1.25rem;">Diferente da paródia literária ou visual, a paródia musical tem uma vantagem extra: a melodia original já carrega uma carga emocional. Quando uma música muito tocada no rádio vira paródia de um escândalo político, o contraste entre a emoção da melodia e o conteúdo da letra nova é parte do efeito cômico.</p>

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111; font-family: sans-serif;">Uma tradição com décadas de história</h2>
  <p style="margin-bottom: 1.25rem;">A paródia musical no Brasil tem raízes no carnaval. As <strong>marchinhas carnavalescas</strong> do século XX eram, com frequência, comentários satíricos sobre a sociedade e a política da época. O carnaval sempre foi um espaço de inversão social e humor — e a paródia musical era um dos seus instrumentos mais eficazes.</p>
  <p style="margin-bottom: 1.25rem;">Nas décadas de 1930 e 1940, o <strong>samba de breque</strong> incorporou o humor de forma ainda mais explícita. Artistas como Moreira da Silva criavam composições que intercalavam trechos cantados com pausas dramáticas — os "breques" — onde o intérprete fazia comentários cômicos sobre a situação descrita na música. Era crítica social com leveza e ritmo.</p>
  <p style="margin-bottom: 1.25rem;">O <strong>rádio brasileiro</strong> dos anos 1950 e 1960 também desenvolveu uma longa tradição de programas de humor que usavam a paródia musical como recurso. Melodias conhecidas ganhavam letras novas para comentar notícias do dia, personagens públicos ou situações cotidianas — uma fórmula que sobreviveria por décadas.</p>

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111; font-family: sans-serif;">Do palco para a televisão</h2>
  <p style="margin-bottom: 1.25rem;">Com a chegada da televisão, a paródia musical encontrou uma plataforma ainda mais ampla. Programas de humor dos anos 1970 e 1980 incorporaram o formato com frequência, especialmente para comentar eventos políticos. A combinação de melodia reconhecível e letra nova sobre um tema polêmico mostrou-se uma das formas mais memoráveis de sátira televisiva.</p>
  <p style="margin-bottom: 1.25rem;">O período da ditadura militar (1964–1985) foi um momento em que o humor funcionou como mecanismo de crítica indireta. Artistas da MPB encontravam formas de comentar a realidade usando metáfora, ironia e a ludicidade da sátira — uma maneira de dizer o que não se podia dizer diretamente.</p>
  <p style="margin-bottom: 1.25rem;">A partir dos anos 1990, com a redemocratização, a paródia política ganhou mais liberdade. Programas de humor na televisão aberta passaram a fazer uso do formato de forma aberta, comentando semanalmente as notícias com músicas adaptadas e personagens satíricos.</p>

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111; font-family: sans-serif;">A era do YouTube e das redes sociais</h2>
  <p style="margin-bottom: 1.25rem;">A chegada do YouTube ao Brasil, em meados dos anos 2000, democratizou completamente a produção e distribuição de paródias musicais. Pela primeira vez, qualquer criador poderia gravar uma paródia em casa, publicar para milhões de pessoas e receber feedback imediato. O formato explodiu em visualizações, especialmente quando conectado a temas do momento.</p>
  <p style="margin-bottom: 1.25rem;">Desde então, a paródia musical tornou-se um dos gêneros mais presentes no YouTube brasileiro. Eventos esportivos, escândalos políticos e fenômenos culturais virais geram centenas de paródias em questão de dias. A velocidade de produção e distribuição transformou completamente o formato.</p>
  <p style="margin-bottom: 1.25rem;">A partir de 2020, com a ascensão do TikTok e do YouTube Shorts, as paródias musicais ganharam novo impulso. O formato curto (15 a 60 segundos) favorece a adaptação de refrões conhecidos para comentar notícias em tempo real. Uma paródia bem-feita pode alcançar centenas de milhares de visualizações em menos de 48 horas.</p>

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111; font-family: sans-serif;">Por que a paródia musical funciona tão bem?</h2>
  <p style="margin-bottom: 1rem;">A eficácia do formato tem bases cognitivas e culturais bem estabelecidas:</p>
  <ul style="padding-left: 1.5rem; margin-bottom: 1.25rem; list-style: disc;">
    <li style="margin-bottom: 0.75rem;"><strong>Familiaridade da melodia:</strong> quando o ouvinte reconhece a melodia, o esforço de processamento cai. A nova letra se instala com mais facilidade — e permanece na memória junto com o original.</li>
    <li style="margin-bottom: 0.75rem;"><strong>Ancoragem cultural:</strong> no Brasil, música e identidade cultural são inseparáveis. A paródia de uma canção conhecida ativa associações profundas, criando um contexto emocional imediato para a mensagem.</li>
    <li style="margin-bottom: 0.75rem;"><strong>Humor como crítica:</strong> o riso cria distância. Transformar um escândalo político em paródia musical permite processar e criticar um evento sem o peso discursivo do texto argumentativo puro.</li>
    <li style="margin-bottom: 0.75rem;"><strong>Viralidade natural:</strong> o formato musical é compartilhável por natureza. Uma paródia com melodia reconhecível e letra precisa sobre o momento tem alta probabilidade de se propagar rapidamente.</li>
  </ul>

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111; font-family: sans-serif;">${guiaExamples.title}</h2>
  <p style="margin-bottom: 1.25rem;">${guiaExamples.intro}</p>
  <ul style="margin: 0 0 1.25rem 1.5rem;">
${guiaExamples.items.map((item) => `    <li style="margin-bottom: 0.5rem;"><a href="${siteUrl}/musica/${item.slug}/" style="color: #2563eb; text-decoration: underline;">${item.title}</a>: ${item.text}</li>`).join('\n')}
  </ul>

  <h2 style="font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111; font-family: sans-serif;">A Música da Segunda: sátira musical semanal</h2>
  <p style="margin-bottom: 1.25rem;"><a href="${siteUrl}/" style="color: #2563eb; text-decoration: none;"><strong>A Música da Segunda</strong></a> é um projeto brasileiro de paródia musical semanal, criado por Florent Lambert em dezembro de 2024. Toda segunda-feira, um acontecimento real do noticiário brasileiro — político, econômico, cultural ou internacional — vira o tema de uma nova paródia musical publicada com letra completa, vídeo e contexto editorial. Cada música é uma criação original, com letra e melodia próprias, produzida com ferramentas de inteligência artificial no estilo de gêneros populares brasileiros.</p>
  <p style="margin-bottom: 1.25rem;">O projeto já publicou mais de ${songs.length} paródias sobre política brasileira, eleições, crises energéticas, escândalos corporativos, futebol, carnaval e geopolítica internacional. A ideia é simples: toda segunda-feira, o Brasil acorda com uma nova música sobre o que aconteceu na semana anterior.</p>

  <p style="margin-bottom: 0.75rem; font-weight: bold; font-family: sans-serif;">Explorar por tema:</p>
  <p style="margin-bottom: 1.5rem; line-height: 2;">
    <a href="${siteUrl}/categoria/politica/" style="color: #2563eb; text-decoration: none; background: #f0f4ff; padding: 0.2rem 0.7rem; border-radius: 999px; font-family: sans-serif; font-size: 0.9rem; margin-right: 0.25rem;">Política</a>
    <a href="${siteUrl}/categoria/internacional/" style="color: #2563eb; text-decoration: none; background: #f0f4ff; padding: 0.2rem 0.7rem; border-radius: 999px; font-family: sans-serif; font-size: 0.9rem; margin-right: 0.25rem;">Internacional</a>
    <a href="${siteUrl}/categoria/economia/" style="color: #2563eb; text-decoration: none; background: #f0f4ff; padding: 0.2rem 0.7rem; border-radius: 999px; font-family: sans-serif; font-size: 0.9rem; margin-right: 0.25rem;">Economia</a>
    <a href="${siteUrl}/categoria/cultura/" style="color: #2563eb; text-decoration: none; background: #f0f4ff; padding: 0.2rem 0.7rem; border-radius: 999px; font-family: sans-serif; font-size: 0.9rem; margin-right: 0.25rem;">Cultura</a>
    <a href="${siteUrl}/categoria/esporte/" style="color: #2563eb; text-decoration: none; background: #f0f4ff; padding: 0.2rem 0.7rem; border-radius: 999px; font-family: sans-serif; font-size: 0.9rem; margin-right: 0.25rem;">Esporte</a>
    <a href="${siteUrl}/categoria/midia/" style="color: #2563eb; text-decoration: none; background: #f0f4ff; padding: 0.2rem 0.7rem; border-radius: 999px; font-family: sans-serif; font-size: 0.9rem; margin-right: 0.25rem;">Mídia</a>
    <a href="${siteUrl}/categoria/cidades/" style="color: #2563eb; text-decoration: none; background: #f0f4ff; padding: 0.2rem 0.7rem; border-radius: 999px; font-family: sans-serif; font-size: 0.9rem; margin-right: 0.25rem;">Cidades</a>
  </p>

  <p><a href="${siteUrl}/musica/" style="color: #2563eb; text-decoration: underline; font-family: sans-serif; font-weight: bold;">Ver todas as paródias →</a></p>
</div>`;

  // ✅ Modo Aprender (bêta) — §6.5/§7 : contenu lisible sans JS, formulaire Buttondown
  // FONCTIONNEL même sans JS (c'est un <form method="post"> natif — voir buttondown.js
  // pour pourquoi ça ne peut pas être un fetch/AJAX cross-origin de toute façon).
  const apprenderSongsHtml = LEARN_FICHES.map((fiche) => {
    const pills = (fiche.expressions || [])
      .map((e) => `<span style="display:inline-block; background:#f0f4ff; color:#2563eb; padding:0.15rem 0.6rem; border-radius:999px; font-size:0.8rem; margin:0.2rem 0.3rem 0 0;">${e.term}</span>`)
      .join('');
    return `
    <li style="list-style:none; margin-bottom:0.75rem;">
      <a href="${siteUrl}/apprendre/${fiche.slug}/" style="display:block; border:1px solid #e5e5e5; border-radius:1rem; padding:1.1rem 1.3rem; text-decoration:none; color:#111;">
        <strong>${fiche.title}</strong>
        <div style="margin-top:0.4rem;">${pills}</div>
      </a>
    </li>`;
  }).join('\n');

  const apprenderFormHtml = BUTTONDOWN_CONFIGURED ? `
    <form action="https://buttondown.com/api/emails/embed-subscribe/${BUTTONDOWN_USERNAME}" method="post" target="popupwindow" onsubmit="window.open('https://buttondown.com/${BUTTONDOWN_USERNAME}', 'popupwindow')" style="display:flex; gap:0.6rem; flex-wrap:wrap;">
      <label for="apprender-email-stub" style="position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0,0,0,0);">Endereço de email</label>
      <input id="apprender-email-stub" type="email" name="email" required placeholder="seu@email.com" style="flex:1; min-width:14rem; padding:0.7rem 1rem; border-radius:999px; border:1px solid #ccc;" />
      <input type="hidden" name="embed" value="1" />
      <button type="submit" style="background:#111; color:#FDE047; font-weight:bold; padding:0.7rem 1.4rem; border-radius:999px; border:none; cursor:pointer;">Quero entrar na beta</button>
    </form>` : `<p style="color:#888;">Inscrição em breve — a captura de email está a ser configurada.</p>`;

  const apprenderBody = `
<div style="max-width: 760px; margin: 0 auto; padding: 1.5rem 1rem 3rem; color: #222;">
  <p style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.2em; color: #d97706; margin-bottom: 0.5rem; font-family: sans-serif; font-weight: bold;">Beta</p>
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.75rem; color: #111; font-family: sans-serif;">Aprenda português brasileiro cantando</h1>
  <p style="font-size: 1.05rem; line-height: 1.7; color: #444; margin-bottom: 2rem; font-family: sans-serif;">Duas paródias de A Música da Segunda viram aulas de português real — o que se diz na rua, não no livro. Tradução linha a linha, karaokê com legendas em francês e um caderno para guardar o vocabulário.</p>

  <h2 style="font-size: 1rem; text-transform: uppercase; letter-spacing: 0.15em; color: #888; margin-bottom: 1rem; font-family: sans-serif;">As duas músicas da beta</h2>
  <ul style="padding:0; margin: 0 0 2rem;">
    ${apprenderSongsHtml}
  </ul>

  <div style="border:1px solid #e5e5e5; border-radius:1rem; padding:1.5rem;">
    <h2 style="font-size: 1.1rem; font-weight: bold; color:#111; margin-bottom:0.3rem; font-family: sans-serif;">Entra na beta</h2>
    <p style="color:#666; margin-bottom:1rem; font-family: sans-serif; font-size:0.92rem;">Avisamos por email quando novas músicas entrarem no Modo Aprender.</p>
    ${apprenderFormHtml}
  </div>
</div>`;

  // /karaoke : comment ça marche et la liste des músicas à chanter (karaoke publié).
  const karaokeSongs = songs.filter((s) => s.karaoke);
  const h2 = 'font-size: 1.4rem; font-weight: bold; margin: 2rem 0 0.75rem; color: #111;';
  const karaokeBody = `
<div style="max-width: 800px; margin: 0 auto; padding: 1.5rem 1rem 3rem; font-family: sans-serif; line-height: 1.7; color: #222;">
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.5rem; color: #111;">Karaokê das paródias, com letra sincronizada</h1>
  <p style="font-size: 1.05rem; color: #555;">${escapeHtml(seoPages['/karaoke'].description)}</p>
  <h2 style="${h2}">Como cantar</h2>
  <ol style="list-style: decimal; padding-left: 1.5rem;">
    <li>Escolha uma música da lista.</li>
    <li>Toque no microfone: o vídeo começa e a letra acompanha a voz.</li>
    <li>Se precisar, ajuste a velocidade, o volume e o tempo da letra.</li>
  </ol>
  <p>É grátis, sem cadastro, e funciona sem microfone.</p>
  <h2 style="${h2}">Karaokê na TV e com amigos</h2>
  <p>No computador e na <a href="${siteUrl}/tv/" style="color: #2563eb;">TV</a>, dá para cantar sozinho, em dueto ou em duelo. No Modo Festa, cada pessoa entra pelo celular e coloca músicas na fila.</p>${karaokeSongs.length ? `
  <h2 style="${h2}">Músicas para cantar</h2>
  <ul style="list-style: disc; padding-left: 1.5rem;">
${karaokeSongs.map((s) => `    <li><a href="${siteUrl}/musica/${s.slug}/" style="color: #2563eb;">${escapeHtml(s.name)}</a></li>`).join('\n')}
  </ul>` : ''}
</div>`;

  const guiaArticleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": seoPages['/guia'].title,
    "description": seoPages['/guia'].description,
    "url": `${siteUrl}/guia/`,
    // Pas de datePublished ni de dateModified : la vraie date de publication n'est pas
    // connue, et la date du build n'est pas une date de mise à jour.
    "inLanguage": "pt-BR",
    // La même entité que sur les autres pages (seo-entity.cjs).
    "author": { "@id": ENTITY_ID },
    "publisher": { "@id": ENTITY_ID },
    "about": {
      "@type": "Thing",
      "name": "Paródia musical brasileira",
      "description": "Tradição de sátira musical no Brasil, do carnaval às redes sociais"
    },
    "keywords": ["paródia musical", "paródia musical brasil", "sátira musical", "música da segunda", "história paródia musical"]
  };

  // Titre et description : la même source que les pages React (seo.pages.json).
  for (const page of staticPages) Object.assign(page, seoPages[page.path] || {});

  for (const page of staticPages) {
    const slug = page.path.replace(/^\//, '');
    const pageDir = path.join(OUT, slug);
    const pageFile = path.join(pageDir, 'index.html');
    await fs.ensureDir(pageDir);

    const pageUrl = `${siteUrl}${page.path}/`;
    // ✅ SEO: /sobre, /guia and /apprendre get rich bodies; other pages get minimal body
    const pageBody = page.path === '/sobre' ? sobreBody
      : page.path === '/guia' ? guiaBody
      : page.path === '/apprendre' ? apprenderBody
      : page.path === '/karaoke' ? karaokeBody
      : `
<div style="max-width: 1200px; margin: 0 auto; padding: 1rem 1rem 2rem;">
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.5rem; color: #111;">${page.title}</h1>
  <p style="font-size: 1.125rem; color: #666; margin-bottom: 1.5rem;">${page.description}</p>
  <p><a href="${siteUrl}/" style="color: #2563eb;">← Voltar ao início</a></p>
</div>`;

    // ✅ SEO: /blog ré-affiche les mêmes descriptions que /musica/[slug] (contenu
    // dupliqué) ; /search est une route utilitaire (recherche désactivée) ; /festa
    // n'a de sens que via un code de session partagé en direct ; /catalogo est un
    // onglet mobile dont la page indexée est /musica. Toutes en noindex,follow :
    // page navigable mais pas indexée.
    const NOINDEX_PAGES = ['/blog', '/search', '/festa', '/catalogo', '/sugerir'];
    const pageRobots = NOINDEX_PAGES.includes(page.path)
      ? 'noindex, follow'
      : 'index, follow, max-video-preview:0';

    const pageHtml = baseHtml({
      lang: cfg.defaultLocale,
      title: page.title,
      desc: page.description,
      url: pageUrl,
      robots: pageRobots,
      image: `${siteUrl}${OG_IMAGE}`,
      imageWidth: OG_IMAGE_W,
      imageHeight: OG_IMAGE_H,
      body: pageBody,
      jsonld: page.path === '/sobre' ? [org, website, faqJsonLd]
        : page.path === '/guia' ? [org, website, guiaArticleJsonLd]
        : [org, website],
      scripts
    });

    const pageVersionComment = `<!-- build:${new Date().toISOString()} -->\n`;
    await fs.writeFile(pageFile, pageVersionComment + pageHtml, { encoding: 'utf8' });
  }
  console.log(`✅ Stubs statiques créés pour pages éditoriales (${staticPages.length})`);

  // Leçons /apprendre/<slug>/ : sans page statique, GitHub Pages répondait 404.
  const lessonFiches = LEARN_FICHES.filter((fiche) => songs.some((s) => s.slug === fiche.slug));
  for (const fiche of lessonFiches) {
    const song = songs.find((s) => s.slug === fiche.slug);
    const grammar = fiche.study_sheet?.grammar_note;
    const lessonBody = `
<div style="max-width: 760px; margin: 0 auto; padding: 1.5rem 1rem 3rem; font-family: sans-serif; line-height: 1.7; color: #222;">
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.5rem; color: #111;">${escapeHtml(lessonSeoTitle(song.name))}</h1>
  <p style="font-size: 1.05rem; color: #555;">${escapeHtml(lessonSeoDescription(song.name))}</p>
  <div lang="fr">
    <h2 style="${h2}">Le contexte</h2>
    <p>${escapeHtml(fiche.cultural_context_fr || '')}</p>
    <h2 style="${h2}">Vocabulaire</h2>
    <dl>
${(fiche.expressions || []).map((e) => `      <dt lang="pt-BR" style="font-weight: bold;">${escapeHtml(e.term)}</dt><dd style="margin: 0 0 0.75rem;">${escapeHtml(e.meaning_fr)}</dd>`).join('\n')}
    </dl>${grammar ? `
    <h2 style="${h2}">Grammaire : <span lang="pt-BR">${escapeHtml(grammar.title_pt)}</span></h2>
    <p>${escapeHtml(grammar.explanation_fr)}</p>
    <ul style="list-style: disc; padding-left: 1.5rem;">${(grammar.examples || []).map((x) => `<li lang="pt-BR">${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
  </div>
  <p style="margin-top: 2rem;"><a href="${siteUrl}/musica/${fiche.slug}/" style="color: #2563eb;">Letra completa de ${escapeHtml(song.name)}</a> · <a href="${siteUrl}/apprendre/" style="color: #2563eb;">Todas as aulas</a></p>
</div>`;
    const lessonHtml = baseHtml({
      lang: cfg.defaultLocale,
      title: lessonSeoTitle(song.name),
      desc: lessonSeoDescription(song.name),
      url: `${siteUrl}/apprendre/${fiche.slug}/`,
      robots: 'index, follow, max-video-preview:0',
      image: `${siteUrl}${OG_IMAGE}`,
      imageWidth: OG_IMAGE_W,
      imageHeight: OG_IMAGE_H,
      body: lessonBody,
      jsonld: [org, website],
      scripts
    });
    await fs.outputFile(path.join(OUT, 'apprendre', fiche.slug, 'index.html'), lessonHtml, 'utf8');
  }
  console.log(`✅ Stubs /apprendre/[slug] créés (${lessonFiches.length})`);

  // ✅ Admin: Stub minimal pour /admin (noindex, juste charger la SPA)
  const adminDir = path.join(OUT, 'admin');
  const adminFile = path.join(adminDir, 'index.html');
  await fs.ensureDir(adminDir);
  const adminHtml = `<!-- build:${new Date().toISOString()} -->
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Admin - A Música da Segunda</title>
<meta name="robots" content="noindex, nofollow"/>
${scripts.css}
${scripts.js}
</head>
<body>
<div id="root"></div>
<noscript>Este site requer JavaScript para interação total.</noscript>
<script src="/pwa-install.js"></script>
</body>
</html>`;
  await fs.writeFile(adminFile, adminHtml, { encoding: 'utf8' });
  console.log('✅ Stub /admin créé');

  // ✅ SEO: Stub pour /home avec redirection 301 vers /
  const homeDir = path.join(OUT, 'home');
  const homeFile = path.join(homeDir, 'index.html');
  await fs.ensureDir(homeDir);
  const homeRedirectHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=${siteUrl}/">
  <link rel="canonical" href="${siteUrl}/">
  <meta name="robots" content="noindex, follow">
  <title>Redirection - A Música da Segunda</title>
  <script>
    // Redirection JavaScript pour GitHub Pages (fallback)
    window.location.replace('${siteUrl}/');
  </script>
</head>
<body>
  <p>Redirection en cours vers <a href="${siteUrl}/">la page d'accueil</a>...</p>
</body>
</html>`;
  await fs.writeFile(homeFile, homeRedirectHtml, { encoding: 'utf8' });
  console.log(`✅ Stub /home créé avec redirection 301 vers /`);

  // ✅ SEO: Stub pour /playlist avec redirection 301 vers /musica (single source of truth)
  const playlistRedirectDir = path.join(OUT, 'playlist');
  const playlistRedirectFile = path.join(playlistRedirectDir, 'index.html');
  await fs.ensureDir(playlistRedirectDir);
  const playlistRedirectHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=${siteUrl}/musica/">
  <link rel="canonical" href="${siteUrl}/musica/">
  <meta name="robots" content="noindex, follow">
  <title>Redirection - A Música da Segunda</title>
  <script>
    // Redirection JavaScript pour GitHub Pages (fallback)
    window.location.replace('${siteUrl}/musica/');
  </script>
</head>
<body>
  <p>Redirection en cours vers <a href="${siteUrl}/musica/">la playlist</a>...</p>
</body>
</html>`;
  await fs.writeFile(playlistRedirectFile, playlistRedirectHtml, { encoding: 'utf8' });
  console.log(`✅ Stub /playlist créé avec redirection 301 vers /musica/`);

  // ✅ SEO: Stubs pour les anciennes URLs /chansons/ avec redirection 301 vers /musica/
  const chansonsDir = path.join(OUT, 'chansons');
  await fs.ensureDir(chansonsDir);
  
  // Stub pour /chansons (liste)
  const chansonsListFile = path.join(chansonsDir, 'index.html');
  const chansonsListRedirectHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=${siteUrl}/musica/">
  <link rel="canonical" href="${siteUrl}/musica/">
  <meta name="robots" content="noindex, follow">
  <title>Redirection - A Música da Segunda</title>
  <script>
    // Redirection JavaScript pour GitHub Pages (fallback)
    window.location.replace('${siteUrl}/musica/');
  </script>
</head>
<body>
  <p>Redirection en cours vers <a href="${siteUrl}/musica/">la playlist</a>...</p>
</body>
</html>`;
  await fs.writeFile(chansonsListFile, chansonsListRedirectHtml, { encoding: 'utf8' });
  console.log(`✅ Stub /chansons créé avec redirection 301 vers /musica/`);

  // Stubs pour chaque chanson /chansons/[slug] avec redirection vers /musica/[slug]
  for (const s of songs) {
    const legacyRoute = `/chansons/${s.slug}`;
    const legacyDir = path.join(OUT, 'chansons', s.slug);
    const legacyFile = path.join(legacyDir, 'index.html');
    await fs.ensureDir(legacyDir);
    const targetUrl = `${siteUrl}/musica/${s.slug}/`;
    const legacyRedirectHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=${targetUrl}">
  <link rel="canonical" href="${targetUrl}">
  <meta name="robots" content="noindex, follow">
  <title>Redirection - ${s.name} | A Música da Segunda</title>
  <script>
    // Redirection JavaScript pour GitHub Pages (fallback)
    window.location.replace('${targetUrl}');
  </script>
</head>
<body>
  <p>Redirection en cours vers <a href="${targetUrl}">${s.name}</a>...</p>
</body>
</html>`;
    await fs.writeFile(legacyFile, legacyRedirectHtml, { encoding: 'utf8' });
  }
  console.log(`✅ Stubs /chansons/[slug] créés avec redirection 301 vers /musica/[slug] (${songs.length} chansons)`);

  // Song pages
  for (const s of songs) {
    const route = `/musica/${s.slug}`;
    const dir = path.join(OUT, 'musica', s.slug);
    const file = path.join(dir, 'index.html');
    await fs.ensureDir(dir);
    const url = `${siteUrl}${route}/`;

    // Canonical video for watch-page markup and embed
    const youtubeUrl = s.youtube_url || s.youtube_music_url;
    const videoId = youtubeUrl ? extractYouTubeId(youtubeUrl) : null;
    const youtubeUrls = videoId ? buildYouTubeUrls(videoId) : null;
    const embedSrc = youtubeUrls
      ? `${youtubeUrls.embedUrl}?rel=0&modestbranding=1&playsinline=1&controls=1`
      : null;

    // ✅ SEO: Two separate descriptions
    // metaDesc (≤155 chars) → <meta name="description"> and <title>
    // fullDesc (complete)   → JSON-LD description + static body
    const fullDesc = s.description || `Letra, áudio e história de "${s.name}" — paródia musical da segunda.`;
    // La même règle que la page React (src/lib/seoText.js) : jamais de phrase coupée.
    const metaDesc = songSeoDescription({ title: s.name, description: s.description, context_short: s.context_short, karaoke: Boolean(s.karaoke) });

    // ✅ SEO: titre court (≤ ~60 c.). Le sous-titre long reste dans le <h1>/contexte.
    const pageTitle = songSeoTitle({ title: s.name, category: s.category, karaoke: Boolean(s.karaoke) });

    // ✅ SEO: Subtitle block under H1
    const subtitleHtml = s.subtitle
      ? `\n  <p style="font-size: 1.1rem; color: #555; margin-top: 0.35rem; margin-bottom: 1.5rem; font-style: italic;">${s.subtitle}</p>`
      : '';

    // ✅ AEO: Visible publish date — AI engines prefer visibly dated content (freshness signal)
    const formattedDate = s.datePublished ? formatDatePtBR(s.datePublished) : null;
    const dateHtml = formattedDate
      ? `\n  <p style="font-size: 0.85rem; color: #888; margin-bottom: 1.5rem; font-family: sans-serif;"><time datetime="${s.datePublished}">Publicado em ${formattedDate}</time></p>`
      : '';

    // ✅ SEO: Context block — full description visible for crawlers (not truncated)
    const contextHtml = fullDesc ? `
  <div style="margin-bottom: 2rem; padding: 1.25rem 1.5rem; background: #f5f5f5; border-left: 4px solid #222; border-radius: 0.5rem;">
    <p style="font-size: 1rem; line-height: 1.8; color: #333; white-space: pre-wrap;">${fullDesc.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
  </div>` : '';

    const source = newsSource(s);
    const sourceHtml = source
      ? `\n  <p style="margin: 0 0 2rem;"><a href="${escapeHtml(source.url)}" rel="noopener noreferrer" style="color: #2563eb;">Leia a notícia: ${escapeHtml(source.label)}</a></p>`
      : '';
    // Le bouton « Cantar (Karaokê) » de la fiche, dit en texte pour les robots.
    const karaokeHtml = s.karaoke ? `
  <div style="margin: 2rem 0;">
    <h2 style="font-size: 1.5rem; font-weight: bold; margin-bottom: 1rem; color: #111;">Karaokê de ${escapeHtml(s.name)}</h2>
    <p style="font-size: 1rem; line-height: 1.8; color: #333;">Cante “${escapeHtml(s.name)}” aqui na página, de graça: a letra acompanha a voz, palavra por palavra. Funciona no celular, no computador e na TV. <a href="${siteUrl}/karaoke/" style="color: #2563eb;">Ver todos os karaokês</a></p>
  </div>` : '';

    // ✅ LCP FIX: loading="eager" et fetchpriority="high" car c'est l'élément LCP principal
    const videoEmbedHtml = embedSrc ? `
  <div style="margin: 2rem 0;">
    <h2 style="font-size: 1.5rem; font-weight: bold; margin-bottom: 1rem; color: #111;">Assista</h2>
    <div style="position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; max-width: 100%; border-radius: 0.5rem; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
      <iframe
        style="position: absolute; top: 0; left: 0; width: 100%; height: 100%;"
        src="${embedSrc}"
        title="${s.name} - A Música da Segunda"
        frameborder="0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowfullscreen
        loading="eager"
        fetchpriority="high"
      ></iframe>
    </div>
  </div>` : `
  <div style="text-align: center; padding: 2rem;">
    <p style="color: #888;">Carregando conteúdo...</p>
  </div>`;

    // ✅ Escape HTML special chars in lyrics to prevent XSS in static stub
    const escapedLyrics = s.lyrics
      ? s.lyrics.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      : null;
    const lyricsHtml = escapedLyrics ? `
  <div style="margin: 2rem 0;">
    <h2 style="font-size: 1.5rem; font-weight: bold; margin-bottom: 1rem; color: #111;">A Letra</h2>
    <div style="white-space: pre-wrap; font-family: Georgia, serif; line-height: 1.8; color: #333; background: #f9f9f9; padding: 1.5rem; border-radius: 0.5rem; border-left: 4px solid #e63946;">${escapedLyrics}</div>
  </div>` : '';

    // Related songs (same category, up to 4, excluding self)
    const relatedSongs = s.category
      ? songs.filter(r => r.category === s.category && r.slug !== s.slug).slice(0, 4)
      : [];
    const relatedHtml = relatedSongs.length > 0 ? `
  <div style="margin: 2.5rem 0; padding: 1.25rem 1.5rem; background: #f0f4ff; border-radius: 0.75rem;">
    <h2 style="font-size: 1.1rem; font-weight: bold; margin-bottom: 0.75rem; color: #111;">Outras músicas sobre o mesmo tema</h2>
    <ul style="list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.5rem;">
      ${relatedSongs.map(r => `<li><a href="${siteUrl}/musica/${r.slug}/" style="color: #2563eb; text-decoration: none; font-weight: 600;">${r.name}</a>${r.subtitle ? ` <span style="color:#666; font-style: italic;">— ${r.subtitle}</span>` : ''}</li>`).join('\n      ')}
    </ul>
    <p style="margin-top: 0.75rem;"><a href="${siteUrl}/categoria/${s.category}/" style="color: #2563eb; font-size: 0.9rem;">Ver todas as músicas desta categoria →</a></p>
  </div>` : '';

    const staticBody = `
<div class="container mx-auto px-4 py-8" style="max-width: 1200px;">
  <h1 style="font-size: 2.5rem; font-weight: bold; margin-bottom: 0.25rem; color: #111;">${s.name}</h1>${subtitleHtml}${dateHtml}
  ${contextHtml}${sourceHtml}
  ${videoEmbedHtml}
  ${karaokeHtml}
  ${lyricsHtml}
  ${relatedHtml}
</div>`;

    // Derive keywords from category, title, subtitle, and fixed terms
    const songKeywords = [
      s.name,
      s.subtitle ? s.subtitle.replace(/—.*$/, '').trim() : null,
      s.category || null,
      'paródia musical',
      'música da segunda',
      'brasil',
      'sátira musical',
    ].filter(Boolean);

    // ✅ SEO Fix 3 — Use YouTube thumbnail as OG/JSON-LD image when available
    // (fallback to brand logo if no videoId). Social shares previously showed
    // the generic brand image even though every song has a YouTube embed.
    let songImage, songImageW, songImageH;
    if (videoId) {
      // Miniature YouTube hqdefault = 480x360 (dimensions honnêtes, vs 1200x630 erroné avant)
      songImage = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
      songImageW = 480;
      songImageH = 360;
    } else if (s.image) {
      // Dimensions inconnues → on n'émet pas de og:image:width/height (évite une fausse valeur)
      songImage = `${siteUrl}${s.image.startsWith('/') ? s.image : '/' + s.image}`;
      songImageW = null;
      songImageH = null;
    } else {
      songImage = `${siteUrl}${OG_IMAGE}`;
      songImageW = OG_IMAGE_W;
      songImageH = OG_IMAGE_H;
    }

    // Structured data for song watch page
    const jsonldSchemas = [
      org,
      website,
      musicRecordingJsonLd({
        name: s.name,
        url,
        datePublished: s.datePublished,
        audioUrl: s.audioUrl,
        image: songImage,
        inLanguage: s.inLanguage,
        description: fullDesc,
        keywords: songKeywords,
        newsUrl: source?.url,
        sameAs: songSameAs(s),
      }),
      // breadcrumbsJsonLd here is the CJS version from seo-templates.cjs,
      // whose signature is { songName, songUrl } — different from the ESM
      // src/lib/seo-jsonld.js version ({ title, slug }) used by Song.jsx.
      breadcrumbsJsonLd({
        songName: s.name,
        songUrl: url,
      }),
    ];

    const html = baseHtml({
      lang: s.inLanguage || cfg.defaultLocale,
      title: pageTitle,
      desc: metaDesc,
      url,
      robots: 'index, follow, max-video-preview:0',
      ogType: 'music.song',
      image: songImage,
      imageWidth: songImageW,
      imageHeight: songImageH,
      body: staticBody,
      jsonld: jsonldSchemas,
      scripts,
      publishedTime: s.datePublished || null,
      articleSection: s.category || null,
    });
    const versionComment = `<!-- build:${new Date().toISOString()} -->\n`;
    const htmlWithVersion = versionComment + html;
    await fs.writeFile(file, htmlWithVersion, { encoding: 'utf8' });

    // ✅ SEO Fix 1 — /musica/[slug].html no-slash variant is now a 301
    // redirect to the canonical /musica/[slug]/ instead of a duplicate full
    // page. Same pattern as /chansons/[slug] above. Keeps any old bookmark
    // or external backlink working, avoids duplicate content.
    const fileNoSlash = path.join(OUT, 'musica', s.slug + '.html');
    const noSlashRedirectHtml = `<!DOCTYPE html>
<html lang="${s.inLanguage || cfg.defaultLocale}">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=${url}">
  <link rel="canonical" href="${url}">
  <meta name="robots" content="noindex, follow">
  <title>Redirection - ${s.name} | A Música da Segunda</title>
  <script>
    window.location.replace('${url}');
  </script>
</head>
<body>
  <p>Redirection en cours vers <a href="${url}">${s.name}</a>...</p>
</body>
</html>`;
    await fs.writeFile(fileNoSlash, noSlashRedirectHtml, { encoding: 'utf8' });
  }

  // ✅ SEO: Stubs for category pages /categoria/[slug]
  // (CATEGORY_LABELS / CATEGORY_DESCRIPTIONS sont définis au niveau module, inclut "economia")

  // Collect unique categories present in songs.json
  const categoriesInUse = [...new Set(songs.map(s => s.category).filter(Boolean))];

  for (const catSlug of categoriesInUse) {
    const catLabel = CATEGORY_LABELS[catSlug] || catSlug;
    const catDesc = CATEGORY_DESCRIPTIONS[catSlug] || `Paródias musicais da categoria ${catLabel} — A Música da Segunda.`;
    const catSongs = songs.filter(s => s.category === catSlug);
    const catUrl = `${siteUrl}/categoria/${catSlug}/`;
    const catTitle = categorySeoTitle(catSlug, catLabel);

    const catSongListHtml = catSongs.map((s, i) =>
      `    <li style="margin-bottom: 0.5rem;"><a href="${siteUrl}/musica/${s.slug}/" style="color: #2563eb; text-decoration: none;">${s.name}</a>${s.subtitle ? ` — <em style="color:#555;">${s.subtitle}</em>` : ''}</li>`
    ).join('\n');

    const catBody = `
<div style="max-width: 800px; margin: 0 auto; padding: 1.5rem 1rem 3rem; font-family: sans-serif; line-height: 1.7; color: #222;">
  <p style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.2em; color: #888; margin-bottom: 0.5rem;">Categoria</p>
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.5rem; color: #111;">${catLabel}</h1>
  <p style="font-size: 1.05rem; color: #555; margin-bottom: 2rem;">${catDesc}</p>
  <nav aria-label="Músicas da categoria ${catLabel}">
    <ol style="list-style: decimal; padding-left: 1.5rem;">
${catSongListHtml}
    </ol>
  </nav>
  <p style="margin-top: 2rem; display: flex; gap: 1.5rem; flex-wrap: wrap;">
    <a href="${siteUrl}/musica/" style="color: #2563eb;">← Todas as músicas</a>
    <a href="${siteUrl}/guia/" style="color: #2563eb;">Guia da paródia musical →</a>
  </p>
</div>`;

    const catHtml = baseHtml({
      lang: cfg.defaultLocale,
      title: catTitle,
      desc: catDesc,
      url: catUrl,
      robots: 'index, follow, max-video-preview:0',
      image: `${siteUrl}${OG_IMAGE}`,
      imageWidth: OG_IMAGE_W,
      imageHeight: OG_IMAGE_H,
      body: catBody,
      jsonld: [org, website],
      scripts
    });

    const catDir = path.join(OUT, 'categoria', catSlug);
    await fs.ensureDir(catDir);
    const catFile = path.join(catDir, 'index.html');
    await fs.writeFile(catFile, `<!-- build:${new Date().toISOString()} -->\n` + catHtml, { encoding: 'utf8' });
  }
  console.log(`✅ Stubs /categoria/[slug] créés (${categoriesInUse.length} catégories)`);

  // ✅ SEO: Catégories connues mais sans chanson (ex. /categoria/saude) → stub de
  // redirection 301 vers /musica/ pour supprimer les 404 GSC. Couvre aussi toute
  // catégorie qui se viderait à l'avenir.
  const emptyCategories = Object.keys(CATEGORY_LABELS).filter(c => !categoriesInUse.includes(c));
  for (const catSlug of emptyCategories) {
    const catDir = path.join(OUT, 'categoria', catSlug);
    await fs.ensureDir(catDir);
    const catFile = path.join(catDir, 'index.html');
    // Catégorie retirée : vers celle qui a reçu ses chansons (si elle a bien une page).
    const successor = CATEGORY_REDIRECTS[catSlug];
    const toCategory = successor && categoriesInUse.includes(successor);
    const target = toCategory ? `${siteUrl}/categoria/${successor}/` : `${siteUrl}/musica/`;
    const html = redirectStubHtml(target, toCategory ? CATEGORY_LABELS[successor] : 'todas as músicas');
    await fs.writeFile(catFile, `<!-- build:${new Date().toISOString()} -->\n` + html, { encoding: 'utf8' });
  }
  console.log(`✅ Stubs /categoria/[slug] vides → redirection /musica/ (${emptyCategories.length} : ${emptyCategories.join(', ') || 'aucune'})`);

  // ✅ AEO #13: /arquivo/[year]/ archive pages — year-indexed listing for AI citation
  const songsByYear = {};
  songs.filter(s => s.datePublished).forEach(s => {
    const year = s.datePublished.slice(0, 4);
    if (!songsByYear[year]) songsByYear[year] = [];
    songsByYear[year].push(s);
  });

  for (const [year, yearSongs] of Object.entries(songsByYear).sort()) {
    const yearSorted = [...yearSongs].sort((a, b) => new Date(b.datePublished) - new Date(a.datePublished));
    const yearUrl = `${siteUrl}/arquivo/${year}/`;
    const yearTitle = archiveSeoTitle(year);
    const yearDesc = archiveSeoDescription(year, yearSongs.length);

    const yearSongListHtml = yearSorted.map(s => {
      const formDate = s.datePublished ? formatDatePtBR(s.datePublished) : '';
      return `    <li style="margin-bottom: 0.75rem;"><a href="${siteUrl}/musica/${s.slug}/" style="color: #2563eb; text-decoration: none; font-weight: 600;">${s.name}</a>${s.subtitle ? ` <em style="color:#555;">— ${s.subtitle}</em>` : ''} <span style="color:#888; font-size:0.85rem; font-family:sans-serif;">(${formDate})</span></li>`;
    }).join('\n');

    const yearBody = `
<div style="max-width: 800px; margin: 0 auto; padding: 1.5rem 1rem 3rem; font-family: sans-serif; line-height: 1.7; color: #222;">
  <p style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.2em; color: #888; margin-bottom: 0.5rem;">Arquivo</p>
  <h1 style="font-size: 2rem; font-weight: bold; margin-bottom: 0.5rem; color: #111;">Paródias de ${year}</h1>
  <p style="font-size: 1.05rem; color: #555; margin-bottom: 2rem;">${yearSongs.length} paródias musicais publicadas por A Música da Segunda em ${year}.</p>
  <nav aria-label="Paródias de ${year}">
    <ol style="list-style: decimal; padding-left: 1.5rem;">
${yearSongListHtml}
    </ol>
  </nav>
  <p style="margin-top: 2rem; display: flex; gap: 1.5rem;">
    <a href="${siteUrl}/musica/" style="color: #2563eb;">← Todas as músicas</a>
    <a href="${siteUrl}/guia/" style="color: #2563eb;">Guia de paródia musical →</a>
  </p>
</div>`;

    const yearHtml = baseHtml({
      lang: cfg.defaultLocale,
      title: yearTitle,
      desc: yearDesc,
      url: yearUrl,
      robots: 'index, follow, max-video-preview:0',
      image: `${siteUrl}${OG_IMAGE}`,
      imageWidth: OG_IMAGE_W,
      imageHeight: OG_IMAGE_H,
      body: yearBody,
      jsonld: [org, website],
      scripts
    });

    const yearDir = path.join(OUT, 'arquivo', year);
    await fs.ensureDir(yearDir);
    const yearFile = path.join(yearDir, 'index.html');
    await fs.writeFile(yearFile, `<!-- build:${new Date().toISOString()} -->\n` + yearHtml, { encoding: 'utf8' });
  }
  const archiveYears = Object.keys(songsByYear).sort();
  console.log(`✅ Stubs /arquivo/[year]/ créés (${archiveYears.length} années : ${archiveYears.join(', ')})`);

  // ✅ SEO: Redirections d'anciennes URLs / slugs malformés (liste GSC) → bonne page.
  for (const r of LEGACY_REDIRECTS) {
    const dir = path.join(OUT, r.from);
    await fs.ensureDir(dir);
    const file = path.join(dir, 'index.html');
    const html = redirectStubHtml(`${siteUrl}${r.to}`, 'a página correta');
    await fs.writeFile(file, `<!-- build:${new Date().toISOString()} -->\n` + html, { encoding: 'utf8' });
  }
  console.log(`✅ Stubs de redirection legacy/malformés créés (${LEGACY_REDIRECTS.length})`);

  // ✅ LCP FIX: Injecter le preload de la miniature courante dans dist/index.html.
  // On privilégie une copie same-origin générée au build pour éviter une dépendance
  // réseau immédiate vers img.youtube.com sur mobile.
  const indexHtmlPath = path.resolve('dist', 'index.html');
  if (songs.length > 0 && fs.existsSync(indexHtmlPath)) {
    // Trouver la chanson la plus récente (triée par datePublished desc)
    const sortedSongs = [...songs].sort((a, b) =>
      new Date(b.datePublished) - new Date(a.datePublished)
    );
    const currentSong = sortedSongs[0];
    const youtubeUrl = currentSong.youtube_url || currentSong.youtube_music_url;
    const videoId = youtubeUrl ? extractYouTubeId(youtubeUrl) : null;

    if (videoId) {
      const localThumbnailPath = '/images/current-song-thumb.webp';
      const localThumbnailFile = path.resolve('public', localThumbnailPath.replace(/^\//, ''));
      const thumbnailUrl = fs.existsSync(localThumbnailFile)
        ? localThumbnailPath
        : `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
      let indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');

      const preloadTag = fs.existsSync(localThumbnailFile)
        ? `\n    <!-- Miniature courante : tablette seulement. Le téléphone et l'ordinateur affichent l'affiche du Short. -->` +
          `\n    <link rel="preload" href="${thumbnailUrl}" as="image" fetchpriority="high" media="(min-width: 768px) and (pointer: coarse)">`
        : `\n    <!-- ✅ LCP FIX: Preload de secours de la thumbnail YouTube courante -->` +
          `\n    <link rel="preconnect" href="https://img.youtube.com" crossorigin>` +
          `\n    <link rel="preload" href="${thumbnailUrl}" as="image" fetchpriority="high" crossorigin>`;

      indexHtml = indexHtml.replace(
        /<\/head>/,
        `${preloadTag}\n  </head>`
      );

      fs.writeFileSync(indexHtmlPath, indexHtml, 'utf8');
      console.log(`✅ Preload miniature courante injecté dans index.html (${currentSong.name}, source: ${thumbnailUrl})`);
    }
  }

  // ✅ SEO BRAND: Enrichir le contenu statique de la homepage pour le brand SERP
  // Injecter chansons récentes + catégories dans div#root pour les crawlers sans JS
  if (songs.length > 0 && fs.existsSync(indexHtmlPath)) {
    // CATEGORY_LABELS défini au niveau module (inclut "economia")
    const recentSongs = [...songs]
      .sort((a, b) => new Date(b.datePublished || 0) - new Date(a.datePublished || 0))
      .slice(0, 8);
    const categoriesInHomepage = [...new Set(songs.map(s => s.category).filter(c => c && CATEGORY_LABELS[c]))];

    const recentSongsHtml = recentSongs.map(s =>
      `<li><a href="${siteUrl}/musica/${s.slug}/">${s.name}${s.subtitle ? ` — ${s.subtitle}` : ''}</a></li>`
    ).join('\n        ');

    const categoriesHtml = categoriesInHomepage.map(cat =>
      `<a href="${siteUrl}/categoria/${cat}/">${CATEGORY_LABELS[cat]}</a>`
    ).join(' · ');

    const richStaticBody = `<main id="main" class="app-shell-fallback">
        <h1>A Música da Segunda</h1>
        <p>Nova música toda segunda-feira. A notícia da semana no Brasil em música, em tom de paródia, com letra, contexto e karaokê. ${songs.length} músicas disponíveis.</p>
        <nav aria-label="Navegar por tema">
          <p style="font-size:0.9em;font-weight:bold;margin-bottom:0.25rem">Explorar por tema:</p>
          <p>${categoriesHtml}</p>
        </nav>
        <section aria-label="Músicas recentes">
          <p style="font-size:0.9em;font-weight:bold;margin:1rem 0 0.25rem">Músicas recentes:</p>
          <ul style="list-style:disc;padding-left:1.2rem">
        ${recentSongsHtml}
          </ul>
        </section>
        <nav aria-label="Navegação principal" style="margin-top:1rem">
          <a href="${siteUrl}/musica/">Ver todas as músicas</a> ·
          <a href="${siteUrl}/karaoke/">Karaokê</a> ·
          <a href="${siteUrl}/tv/">Karaokê na TV</a> ·
          <a href="${siteUrl}/roda/">Roda</a> ·
          <a href="${siteUrl}/apprendre/">Aprender português</a> ·
          <a href="${siteUrl}/sobre/">Sobre o projeto</a>
          · <a href="${siteUrl}/guia/">Guia da paródia musical no Brasil</a>${archiveYears.map((year) => `
          · <a href="${siteUrl}/arquivo/${year}/">Arquivo ${year}</a>`).join('')}
        </nav>
      </main>`;

    let indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
    indexHtml = indexHtml.replace(
      /<main id="main" class="app-shell-fallback">[\s\S]*?<\/main>/,
      richStaticBody
    );
    fs.writeFileSync(indexHtmlPath, indexHtml, 'utf8');
    console.log(`✅ Contenu statique homepage enrichi (${recentSongs.length} chansons récentes, ${categoriesInHomepage.length} catégories)`);
  }

  // ✅ AEO: RSS feed — accelerates discovery by Google and Perplexity (favors fresh content)
  const rssItems = [...songs]
    .filter(s => s.datePublished)
    .sort((a, b) => new Date(b.datePublished) - new Date(a.datePublished))
    .slice(0, 50)
    .map(s => {
      const songUrl = `${siteUrl}/musica/${s.slug}/`;
      const pubDate = new Date(s.datePublished + 'T12:00:00Z').toUTCString();
      const desc = (s.description || `Paródia musical sobre "${s.name}" — A Música da Segunda.`)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const title = s.name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const category = s.category ? `\n    <category>${s.category}</category>` : '';
      return `  <item>
    <title>${title}</title>
    <link>${songUrl}</link>
    <guid isPermaLink="true">${songUrl}</guid>
    <pubDate>${pubDate}</pubDate>
    <description>${desc}</description>${category}
    <author>contato@amusicadasegunda.com (A Música da Segunda)</author>
  </item>`;
    }).join('\n');

  const rssFeed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>A Música da Segunda — Paródias Musicais</title>
    <link>${siteUrl}/</link>
    <description>Paródias musicais inteligentes sobre as notícias do Brasil. Nova música toda segunda-feira.</description>
    <language>pt-BR</language>
    <atom:link href="${siteUrl}/feed.xml" rel="self" type="application/rss+xml"/>
    <copyright>© ${new Date().getFullYear()} A Música da Segunda</copyright>
    <ttl>10080</ttl>
${rssItems}
  </channel>
</rss>`;

  const rssPath = path.join(OUT, 'feed.xml');
  await fs.writeFile(rssPath, rssFeed, { encoding: 'utf8' });
  // Also write to public/ so it persists across vite rebuilds
  await fs.writeFile(path.resolve('public', 'feed.xml'), rssFeed, { encoding: 'utf8' });
  console.log(`✅ RSS feed généré (${rssItems.split('<item>').length - 1} chansons) → ${rssPath}`);

  console.log(`✅ Stubs enriquecidos em ${OUT} (static + songs JSON-LD).`);
})();

