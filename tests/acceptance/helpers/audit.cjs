// Shared screen audit for acceptance tests: accent hues besides gray (<= 4) and WCAG AA text contrast.
// Moved out of flow.spec.cjs so ai.spec.cjs can audit the AI screens the same way.
async function auditScreen(page) {
  return page.evaluate(() => {
    const parse = (c) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const over = (top, bot) => ({
      r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1,
    });
    const lum = (c) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const hue = (c) => {
      const r = c.r / 255; const g = c.g / 255; const b = c.b / 255;
      const max = Math.max(r, g, b); const min = Math.min(r, g, b); const d = max - min;
      if (d === 0) return 0;
      let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
      return h < 0 ? h + 360 : h;
    };
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('.sr-only, [hidden], details:not([open]) > :not(summary)');
    };
    const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
    const bgOf = (el) => {
      const stack = [];
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        const c = parse(getComputedStyle(n).backgroundColor);
        if (c && c.a > 0) stack.push(c);
        if (c && c.a === 1) break;
      }
      let bg = { ...bodyBg };
      for (const c of stack.reverse()) bg = over(c, bg);
      return bg;
    };
    const accents = [];
    const addColor = (c, where) => {
      if (!c || c.a < 0.04) return;
      const chroma = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
      if (chroma < 28) return; // gray steps
      accents.push({ h: hue(c), where });
    };
    const fails = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);
      const isSvg = el instanceof SVGElement;
      if (isSvg) {
        if (cs.fill !== 'none') addColor(parse(cs.fill), el.className.baseVal);
        if (cs.stroke !== 'none' && el.tagName !== 'text') addColor(parse(cs.stroke), el.className.baseVal);
      } else {
        addColor(parse(cs.backgroundColor), el.className);
        for (const s of ['Top', 'Right', 'Bottom', 'Left']) {
          if (parseFloat(cs[`border${s}Width`]) > 0) addColor(parse(cs[`border${s}Color`]), el.className);
        }
      }
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!hasText) continue;
      addColor(parse(isSvg ? cs.fill : cs.color), el.className?.baseVal ?? el.className);
      if (el.closest('button:disabled')) continue; // WCAG exempts disabled controls
      if (parseFloat(cs.opacity) < 1 || el.closest('[style*="opacity"]')) continue; // mid-animation
      const fg = parse(isSvg ? cs.fill : cs.color);
      const bg = bgOf(isSvg ? el.ownerSVGElement : el);
      const r = ratio(over(fg, bg), bg);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      if (r < need) fails.push(`${(el.className?.baseVal ?? el.className) || el.tagName} "${el.textContent.trim().slice(0, 30)}" ${r.toFixed(2)} < ${need}`);
    }
    // cluster hues within 20°
    const clusters = [];
    for (const a of accents) {
      const c = clusters.find((k) => Math.min(Math.abs(k.h - a.h), 360 - Math.abs(k.h - a.h)) <= 20);
      if (c) c.where.add(String(a.where).split(' ')[0]); else clusters.push({ h: a.h, where: new Set([String(a.where).split(' ')[0]]) });
    }
    return { hues: clusters.map((c) => `${Math.round(c.h)}°: ${[...c.where].slice(0, 4).join(',')}`), fails };
  });
}

module.exports = { auditScreen };
