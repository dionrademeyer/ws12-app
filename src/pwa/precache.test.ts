import { describe, expect, it } from 'vitest'
import af from '../i18n/af.json'
import en from '../i18n/en.json'
import { precacheLists, renderOfflinePage, type BuiltFile } from './precache'

const bundle: BuiltFile[] = [
  { fileName: 'index.html', kind: 'asset' },
  {
    fileName: 'assets/index-abc.js',
    kind: 'chunk',
    isEntry: true,
    imports: ['assets/useI18n-1.js'],
    importedCss: ['assets/index-abc.css'],
  },
  { fileName: 'assets/useI18n-1.js', kind: 'chunk', imports: ['assets/index-abc.js'] },
  { fileName: 'assets/index-abc.css', kind: 'asset' },
  { fileName: 'assets/TutorScreen-2.js', kind: 'chunk', imports: ['assets/useI18n-1.js'] },
  { fileName: 'assets/TutorScreen-2.js.map', kind: 'asset' },
  { fileName: 'sw.js', kind: 'asset' },
]

describe('precacheLists', () => {
  const lists = precacheLists(bundle, ['favicon.svg', 'manifest.webmanifest', 'icons/icon-192.png'])

  it('keeps the entry, what it imports, its styles, the pages and the public files as the shell', () => {
    expect(lists.shell).toEqual([
      '/assets/index-abc.css',
      '/assets/index-abc.js',
      '/assets/useI18n-1.js',
      '/favicon.svg',
      '/icons/icon-192.png',
      '/index.html',
      '/manifest.webmanifest',
      '/offline.html',
    ])
  })

  it('lists screens that load on demand separately', () => {
    expect(lists.lazy).toEqual(['/assets/TutorScreen-2.js'])
  })

  it('never lists the service worker or source maps', () => {
    const all = [...lists.shell, ...lists.lazy]
    expect(all).not.toContain('/sw.js')
    expect(all.some((path) => path.endsWith('.map'))).toBe(false)
  })
})

describe('renderOfflinePage', () => {
  const copy = {
    en: { title: en['offline.title'], body: en['offline.body'], retry: en['offline.retry'] },
    af: { title: af['offline.title'], body: af['offline.body'], retry: af['offline.retry'] },
  }
  const page = renderOfflinePage(copy, 'ws12.language')

  it('carries the English and Afrikaans strings from the i18n files', () => {
    for (const text of [...Object.values(copy.en), ...Object.values(copy.af)]) {
      expect(page).toContain(JSON.stringify(text).slice(1, -1))
    }
    expect(page).toContain('"ws12.language"')
  })

  it('escapes the strings it writes into the page', () => {
    const risky = { title: '<b>x</b>', body: '"y"', retry: '</script>' }
    const html = renderOfflinePage({ en: risky, af: risky }, 'ws12.language')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).not.toContain('</script>"')
    expect(html.match(/<\/script>/g)).toHaveLength(1)
  })

  it('shows the English text before the script runs', () => {
    expect(page).toContain(`<h1 id="title">${en['offline.title']}</h1>`)
  })
})
