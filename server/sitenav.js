// Bu fonksiyonlar açılan sitenin içinde çalışır (Runtime.evaluate ile gönderilir).
// Yön tuşlarını, kumanda için tasarlanmamış sitelerde odak gezintisine çevirir.

function nav(dir) {
  const W = innerWidth, H = innerHeight;
  const all = [];
  (function walk(root) {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) walk(el.shadowRoot);
      if (el.matches('a[href],button,input:not([type=hidden]),select,textarea,video,[role=button],[role=link],[role=menuitem],[role=tab],[tabindex]:not([tabindex="-1"])')) all.push(el);
    }
  })(document);

  // Ekranı kaplayan video oynuyorsa tuşu oynatıcıya bırak (sarma, ses vb.)
  for (const v of all) {
    if (v.tagName !== 'VIDEO' || v.paused) continue;
    const r = v.getBoundingClientRect();
    if (r.width * r.height > W * H * 0.7 && (document.fullscreenElement || r.height >= H * 0.95)) return 'key';
  }

  let cur = document.activeElement;
  while (cur?.shadowRoot?.activeElement) cur = cur.shadowRoot.activeElement;
  const usable = (el) => {
    if (el.tagName === 'VIDEO' || el.disabled) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return null;
    if (r.bottom < -H || r.top > 2 * H || r.right < -W || r.left > 2 * W) return null;
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? r : null;
  };

  let from = cur && cur !== document.body ? cur.getBoundingClientRect() : null;
  if (from && (from.bottom < 0 || from.top > H || !from.width)) from = null;
  const horiz = dir === 'left' || dir === 'right';
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  let best = null, bestScore = Infinity;
  for (const el of all) {
    if (el === cur || el.contains(cur) && el !== cur) continue;
    const r = usable(el);
    if (!r) continue;
    let score;
    if (!from) {
      if (r.top < 0 || r.left < 0 || r.top > H || r.left > W) continue;
      score = r.top * 2 + r.left;
    } else {
      const dx = (r.left + r.right - from.left - from.right) / 2;
      const dy = (r.top + r.bottom - from.top - from.bottom) / 2;
      const main = (horiz ? dx : dy) * sign;
      if (main <= 4) continue;
      const gap = horiz
        ? Math.max(0, r.top - from.bottom, from.top - r.bottom)
        : Math.max(0, r.left - from.right, from.left - r.right);
      score = main + gap * 4 + Math.abs(horiz ? dy : dx) * 0.3;
    }
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (!best) {
    scrollBy({ top: horiz ? 0 : sign * H * 0.5, left: horiz ? sign * W * 0.5 : 0, behavior: 'smooth' });
    return 'scroll';
  }
  window.__knpClear?.();
  const old = [best.style.outline, best.style.outlineOffset];
  best.style.setProperty('outline', '4px solid #fff', 'important');
  best.style.setProperty('outline-offset', '3px', 'important');
  window.__knpClear = () => { best.style.outline = old[0]; best.style.outlineOffset = old[1]; };
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  best.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  return 'ok';
}

function activate() {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  if (!el || el === document.body || el.matches('a[href],button,input,select,textarea,video')) return 'key';
  el.click();
  return 'ok';
}

export const navScript = (dir) => `(${nav})(${JSON.stringify(dir)})`;
export const activateScript = `(${activate})()`;
