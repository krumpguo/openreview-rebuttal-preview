// MathJax settings adapted from OpenReview, © 2019–2026 OpenReview (AGPL-3.0-or-later).
type MathJaxRuntime = {
  typesetClear(elements: Element[]): void
  typesetPromise(elements: Element[]): Promise<void>
  startup: {
    promise: Promise<unknown>
    defaultReady(): void
    document: {
      safe: {
        filterAttributes: Map<string, string>
        filterMethods: { filterFamily: (_safe: unknown, family: string) => string }
      }
    }
  }
}

const getRuntime = () => (window as Window & { MathJax?: Partial<MathJaxRuntime> }).MathJax
let loadedRuntime: MathJaxRuntime | undefined
let loadPromise: Promise<MathJaxRuntime> | undefined

export function loadMathJax() {
  if (loadPromise) return loadPromise

  Object.assign(window, {
    MathJax: {
      loader: { load: ['ui/safe'] },
      options: { ignoreHtmlClass: 'disable-tex-rendering' },
      tex: { inlineMath: [['$', '$'], ['\\(', '\\)']] },
      chtml: {
        scale: 1, minScale: 0.5, matchFontHeight: true, mtextInheritFont: false,
        merrorInheritFont: true, mathmlSpacing: false, skipAttributes: {},
        exFactor: 0.5, displayAlign: 'left', displayIndent: '0',
      },
      startup: {
        typeset: false,
        ready() {
          const startup = getRuntime()?.startup
          if (!startup) throw new Error('Missing MathJax startup')
          startup.defaultReady()
          const { safe } = startup.document
          safe.filterAttributes.set('fontfamily', 'filterFamily')
          safe.filterMethods.filterFamily = (_safe, family) => family.split(';')[0]
        },
      },
    },
  })

  loadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = `${import.meta.env.BASE_URL}mathjax/tex-chtml-full.js`
    script.onload = () => {
      const runtime = getRuntime()
      if (!runtime?.startup?.promise) {
        reject(new Error('Could not initialize MathJax'))
        return
      }
      runtime.startup.promise.then(() => {
        if (typeof runtime.typesetClear !== 'function' || typeof runtime.typesetPromise !== 'function') {
          reject(new Error('Could not initialize MathJax typesetting'))
          return
        }
        loadedRuntime = runtime as MathJaxRuntime
        resolve(loadedRuntime)
      }, reject)
    }
    script.onerror = () => reject(new Error('Could not load MathJax'))
    document.head.append(script)
  })
  return loadPromise
}

let pending = Promise.resolve()

export function enqueueTypeset(
  element: HTMLElement,
  html: string,
  isCurrent: () => boolean,
  onError: () => void,
  onTypeset: () => void,
) {
  pending = pending.then(async () => {
    if (!isCurrent()) return
    try {
      loadedRuntime?.typesetClear([element])
      element.innerHTML = html
      const mathJax = loadedRuntime ?? await loadMathJax()
      if (!isCurrent()) return
      await mathJax.typesetPromise([element])
      onTypeset()
    } catch {
      if (!isCurrent()) return
      element.innerHTML = html
      onError()
    }
  })
}
