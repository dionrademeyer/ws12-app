// What the service worker keeps, worked out from the build output. Only files the build itself
// produced, plus the files in public/, are ever listed: never an API, auth or storage address.

export interface BuiltFile {
  fileName: string
  kind: 'chunk' | 'asset'
  isEntry?: boolean
  imports?: readonly string[]
  importedCss?: readonly string[]
}

export interface PrecacheLists {
  // Needed to open the app: always kept, and installing fails if one cannot be fetched.
  shell: string[]
  // Screens that load on demand: kept when the device is not saving data.
  lazy: string[]
}

export const shellPage = '/index.html'
export const offlinePage = '/offline.html'

const neverListed = new Set(['sw.js'])

function asPath(fileName: string): string {
  return `/${fileName.replace(/^\/+/, '')}`
}

function isListable(fileName: string): boolean {
  return !neverListed.has(fileName) && !fileName.endsWith('.map')
}

export function precacheLists(
  files: readonly BuiltFile[],
  publicFiles: readonly string[],
): PrecacheLists {
  const byName = new Map(files.map((file) => [file.fileName, file]))
  const shell = new Set<string>()

  const visit = (fileName: string) => {
    if (shell.has(fileName) || !isListable(fileName)) return
    shell.add(fileName)
    const file = byName.get(fileName)
    file?.imports?.forEach(visit)
    file?.importedCss?.forEach(visit)
  }
  files
    .filter((file) => file.kind === 'chunk' && file.isEntry)
    .forEach((file) => visit(file.fileName))

  const shellPaths = new Set([shellPage, offlinePage, ...[...shell].map(asPath)])
  publicFiles.filter(isListable).forEach((fileName) => shellPaths.add(asPath(fileName)))

  const lazy = files
    .map((file) => file.fileName)
    .filter((fileName) => isListable(fileName) && /\.(js|css)$/.test(fileName))
    .map(asPath)
    .filter((path) => !shellPaths.has(path))

  return { shell: [...shellPaths].sort(), lazy: [...new Set(lazy)].sort() }
}

export interface OfflineCopy {
  title: string
  body: string
  retry: string
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// A single static page shown when the app cannot be opened at all. It picks the language the
// learner chose in the app (same storage key as the i18n layer), else the device language.
export function renderOfflinePage(
  copy: { en: OfflineCopy; af: OfflineCopy },
  languageStorageKey: string,
): string {
  const strings = JSON.stringify(copy).replace(/</g, '\\u003c')
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#10163F" />
    <title>WS12</title>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <style>
      body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
        background: #10163F; color: #fff; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
      main { max-width: 22rem; padding: 2rem 1.5rem; text-align: center; }
      img { width: 4rem; height: 4rem; }
      h1 { font-size: 1.5rem; margin: 1.25rem 0 0.75rem; }
      p { font-size: 1rem; line-height: 1.5; margin: 0 0 1.5rem; color: #E6E8F5; }
      button { min-height: 3rem; min-width: 11rem; padding: 0 1.5rem; border: 0; border-radius: 999px;
        background: #F9C22E; color: #10163F; font: inherit; font-weight: 700; cursor: pointer; }
      button:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
    </style>
  </head>
  <body>
    <main>
      <img src="/favicon.svg" alt="" />
      <h1 id="title">${escapeHtml(copy.en.title)}</h1>
      <p id="body">${escapeHtml(copy.en.body)}</p>
      <button id="retry" type="button">${escapeHtml(copy.en.retry)}</button>
    </main>
    <script>
      (function () {
        var copy = ${strings};
        var language = 'en';
        try {
          var stored = localStorage.getItem(${JSON.stringify(languageStorageKey)});
          if (stored === 'af' || stored === 'en') language = stored;
          else if ((navigator.language || '').toLowerCase().indexOf('af') === 0) language = 'af';
        } catch (error) {}
        var text = copy[language];
        document.documentElement.lang = language;
        document.getElementById('title').textContent = text.title;
        document.getElementById('body').textContent = text.body;
        document.getElementById('retry').textContent = text.retry;
        document.getElementById('retry').addEventListener('click', function () {
          location.reload();
        });
        addEventListener('online', function () {
          location.reload();
        });
      })();
    </script>
  </body>
</html>
`
}
