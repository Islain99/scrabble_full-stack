// Balises SEO de la page d'accueil de l'appli (index.html).
//
// Les liens absolus (canonique, image de partage, données structurées) ont
// besoin de l'adresse publique de l'appli, connue seulement au build :
//   1. VITE_APP_URL si elle est définie (ex. https://jouer.verbatile.ca) ;
//   2. sinon, sur Vercel, l'adresse de production du projet.
// Sans adresse (build local, app Android), ces balises sont simplement omises.
//
// VITE_SHOWCASE_URL (facultative) : adresse du site vitrine, citée dans les
// données structurées et dans le texte affiché sans JavaScript.
import { loadEnv } from 'vite'
import process from 'node:process'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const trim = (url) => (url || '').replace(/\/+$/, '')

export default function seoHead() {
  let appUrl = ''
  let showcaseUrl = ''
  return {
    name: 'verbatile:seo-head',
    configResolved(config) {
      const env = loadEnv(config.mode, process.cwd(), '')
      const vercel = env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : ''
      appUrl = trim(env.VITE_APP_URL || vercel)
      showcaseUrl = trim(env.VITE_SHOWCASE_URL)
    },
    transformIndexHtml(html) {
      const tags = []
      const meta = (attrs) => tags.push({ tag: 'meta', attrs, injectTo: 'head' })
      if (appUrl) {
        const home = `${appUrl}/`
        const image = `${appUrl}/og/og-app.jpg`
        tags.push({ tag: 'link', attrs: { rel: 'canonical', href: home }, injectTo: 'head' })
        meta({ property: 'og:url', content: home })
        meta({ property: 'og:image', content: image })
        meta({ property: 'og:image:type', content: 'image/jpeg' })
        meta({ property: 'og:image:width', content: '1200' })
        meta({ property: 'og:image:height', content: '630' })
        meta({ name: 'twitter:image', content: image })
        const ld = {
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: 'Verbatile',
          url: home,
          description: 'Jeu de lettres bilingue en ligne : en français ou en anglais, contre l\'IA ou en multijoueur en temps réel.',
          applicationCategory: 'GameApplication',
          operatingSystem: 'Web, Android, iOS, Windows',
          inLanguage: ['fr', 'en'],
          isAccessibleForFree: true,
          image,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'CAD' },
          ...(showcaseUrl && { sameAs: [`${showcaseUrl}/`] }),
        }
        tags.push({ tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(ld), injectTo: 'head' })
      }
      const site = showcaseUrl ? `${showcaseUrl}/` : ''
      return {
        html: html.replace(/__SHOWCASE_LINK__/g, site
          ? `<a href="${esc(site)}">Découvrir Verbatile</a> · <a href="${esc(site)}docs/regles/">Règles du jeu</a>`
          : ''),
        tags,
      }
    },
  }
}
