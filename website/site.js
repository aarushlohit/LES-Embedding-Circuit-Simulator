// Copy buttons, theme button, chalk drawing on scroll and the current-section marker. No tracking, no network requests. Created by AarushLohit.
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers and plain http */ }
  const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]'); if (!b) return; b.dataset.label ??= b.textContent; const ok = await copy(document.getElementById(b.dataset.copy).textContent);
  b.textContent = ok ? 'Copied' : 'Could not copy'; b.setAttribute('aria-live', 'polite'); clearTimeout(b.timer); b.timer = setTimeout(() => { b.textContent = b.dataset.label; }, 1800);
});
// Chalkboard is the default; Paper is remembered on this device. The page head applies it before the first paint.
{ const b = document.getElementById('theme'); const d = document.documentElement; const paint = () => { const paper = d.dataset.theme === 'paper'; b.querySelector('.v').textContent = paper ? 'Paper' : 'Chalkboard'; b.setAttribute('aria-label', `Theme: ${paper ? 'Paper' : 'Chalkboard'}. Switch to ${paper ? 'Chalkboard' : 'Paper'}`); document.querySelector('meta[name=theme-color]').content = paper ? '#f5f5f5' : '#212121'; };
  b.addEventListener('click', () => { if (d.dataset.theme === 'paper') delete d.dataset.theme; else d.dataset.theme = 'paper'; try { localStorage.setItem('les-site-theme', d.dataset.theme ?? 'chalkboard'); } catch { /* not remembered */ } paint(); }); paint(); }
// Signals on the front page are written in as they scroll into view.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) { const seen = new IntersectionObserver((es) => { for (const x of es) if (x.isIntersecting) { x.target.classList.add('write'); seen.unobserve(x.target); } }, { rootMargin: '0px 0px -8% 0px' }); document.querySelectorAll('.group .signal-trace, .author-name + .pen-stroke').forEach((s) => seen.observe(s)); }
const links = new Map([...document.querySelectorAll('.toc a')].map((a) => [a.hash.slice(1), a]));
if (links.size) { const io = new IntersectionObserver((es) => { for (const x of es) if (x.isIntersecting) { links.forEach((a) => a.removeAttribute('aria-current')); links.get(x.target.id)?.setAttribute('aria-current', 'true'); } }, { rootMargin: '-15% 0px -75% 0px' }); document.querySelectorAll('article > section').forEach((s) => io.observe(s)); }
