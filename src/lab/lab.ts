/** Dev-only viewer. lab.html?m=<file in src/lab/> loads src/lab/<file>.ts and calls its default export. */
const q = new URLSearchParams(location.search);
const mods = import.meta.glob('./*.ts') as Record<string, () => Promise<{ default?: (q: URLSearchParams) => unknown }>>;
const f = mods[`./${q.get('m') ?? 'sample'}.ts`];
if (!f) document.body.textContent = 'no such lab: ' + Object.keys(mods).join(' ');
else Promise.resolve(f()).then(m => m.default?.(q)).catch(e => { console.error(e?.stack ?? e); (window as any).__error = String(e?.stack ?? e); });
