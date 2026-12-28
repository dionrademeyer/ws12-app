import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { precacheLists, renderOfflinePage, type BuiltFile } from '../src/pwa/precache'

interface OutputItem {
  type: 'chunk' | 'asset'
  fileName: string
  isEntry?: boolean
  imports?: string[]
  viteMetadata?: { importedCss?: Set<string> }
}

function listFiles(directory: string): string[] {
  let entries: string[]
  try {
    entries = readdirSync(directory)
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const path = join(directory, entry)
    return statSync(path).isDirectory() ? listFiles(path) : [path]
  })
}

function offlineCopy(root: string, language: 'en' | 'af') {
  const messages = JSON.parse(readFileSync(resolve(root, `src/i18n/${language}.json`), 'utf8'))
  const copy = {
    title: messages['offline.title'],
    body: messages['offline.body'],
    retry: messages['offline.retry'],
  }
  if (Object.values(copy).some((text) => typeof text !== 'string')) {
    throw new Error(`The offline page strings are missing from src/i18n/${language}.json`)
  }
  return copy
}

// Writes offline.html and sw.js into the production build. The dev server never gets a
// service worker, so development always runs against fresh files.
export function pwa(): Plugin {
  let root = process.cwd()
  let publicDir = resolve(root, 'public')

  return {
    name: 'ws12-pwa',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      root = config.root
      publicDir = config.publicDir
    },
    generateBundle(_options, bundle) {
      const offlineHtml = renderOfflinePage(
        { en: offlineCopy(root, 'en'), af: offlineCopy(root, 'af') },
        'ws12.language',
      )
      this.emitFile({ type: 'asset', fileName: 'offline.html', source: offlineHtml })

      const files: BuiltFile[] = Object.values(bundle as Record<string, OutputItem>).map(
        (item) => ({
          fileName: item.fileName,
          kind: item.type,
          isEntry: item.isEntry ?? false,
          imports: item.imports ?? [],
          importedCss: [...(item.viteMetadata?.importedCss ?? [])],
        }),
      )
      const publicFiles = listFiles(publicDir).map((path) =>
        relative(publicDir, path).split('\\').join('/'),
      )
      const lists = precacheLists(files, publicFiles)
      const source = readFileSync(resolve(root, 'src/pwa/service-worker.js'), 'utf8')
      const version = createHash('sha256')
        .update(JSON.stringify(lists))
        .update(offlineHtml)
        .update(source)
        .digest('hex')
        .slice(0, 12)

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `self.__WS12_BUILD__ = ${JSON.stringify({ version, ...lists })}\n${source}`,
      })
    },
  }
}
