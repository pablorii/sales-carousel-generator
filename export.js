// ── Social export: slides → 1080×1350 images → PDF (LinkedIn) or ZIP (Instagram)
//
// Slides are drawn on a <canvas> so the export looks the same on every
// browser, and the PDF and ZIP files are written by hand: no libraries.

const EXPORT_W = 1080;
const EXPORT_H = 1350;   // 4:5, carousels and posts
const STORY_H  = 1920;   // 9:16, stories
const FONT_STACK = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const ACCENT = '#a89af7';

// ── Slide layouts: the agent picks one per slide; old slides get one here ──
const LAYOUTS = ['portada', 'foto', 'producto', 'dato', 'cita', 'texto'];
function slideLayout(slide, index, total) {
  if (LAYOUTS.includes(slide.layout)) return slide.layout;
  const plain = String(slide.headline || '').replace(/<[^>]+>/g, '');
  const list = Array.isArray(slide.bullets) && slide.bullets.length;
  if (/^[+\d][\d.,%€ ]*\S*/.test(plain) && plain.length < 36 && !list) return 'dato';
  if (slide.foto && list) return 'producto';
  if (slide.foto) return 'portada';
  return 'texto';
}

// ── Brand palette: each company's slides use its own colours and lettering ──
const DEFAULT_BRAND = { colores: ['#2d1654', '#0e2e20', '#a89af7'], letra: 'moderna' };
const BRAND_FONTS = {
  clasica:   '"Playfair Display", Georgia, "Times New Roman", serif',
  moderna:   FONT_STACK,
  artesanal: '"Fraunces", Georgia, serif',
};

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbHex(rgb) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function mixHex(a, b, t) {
  const x = hexRgb(a), y = hexRgb(b);
  return rgbHex(x.map((v, i) => v + (y[i] - v) * t));
}
function luminance(hex) {
  const [r, g, b] = hexRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
// Dark or white text, whichever reads better on the colour.
function inkOn(bg) {
  return contrast(bg, '#ffffff') >= contrast(bg, '#1b1712') ? '#ffffff' : '#1b1712';
}
function rgba(hex, alpha) {
  return `rgba(${hexRgb(hex).join(',')},${alpha})`;
}
// Pushes a colour towards white or black until it reads on the background.
function readableOn(color, bg, min = 3) {
  const target = luminance(bg) > 0.4 ? '#000000' : '#ffffff';
  let c = color;
  for (let t = 0.15; contrast(c, bg) < min && t <= 1; t += 0.15) c = mixHex(color, target, t);
  return c;
}

/**
 * Colours and fonts for one company's slides. ficha.marca = { colores[], letra }.
 * Returns { font, themes: { hook: {bg1, bg2, ink, muted, acc, btn, btnInk}, ... } }.
 */
function brandPalette(ficha) {
  const marca = (ficha && ficha.marca) || {};
  const cols = Array.isArray(marca.colores) && marca.colores.length ? marca.colores : DEFAULT_BRAND.colores;
  const p = cols[0];
  const sec = cols[1] || mixHex(p, '#000000', 0.45);
  const acc = cols[2] || mixHex(p, '#ffffff', 0.55);
  const dark = (c, t) => mixHex(c, '#000000', t);
  const bgs = {
    hook:     [p, dark(p, 0.25)],
    problem:  [dark(p, 0.6), dark(p, 0.75)],
    solution: [sec, dark(sec, 0.25)],
    feature:  [dark(sec, 0.45), dark(sec, 0.62)],
    proof:    [dark(mixHex(p, sec, 0.5), 0.4), dark(mixHex(p, sec, 0.5), 0.58)],
    cta:      [p, mixHex(p, acc, 0.3)],
    default:  [p, dark(p, 0.25)],
  };
  const themes = {};
  for (const [name, [bg1, bg2]] of Object.entries(bgs)) {
    const mid = mixHex(bg1, bg2, 0.5);
    const ink = inkOn(mid);
    const accent = readableOn(acc, mid, 3);
    const btn = contrast(acc, mid) >= 1.6 ? acc : ink;
    themes[name] = {
      bg1, bg2, ink, accent,
      muted: rgba(ink, 0.74),
      faint: rgba(ink, 0.45),
      btn,
      btnInk: inkOn(btn),
    };
  }
  // Over a photo: white text on a shade of the brand's darkest colour.
  const shade = luminance(p) < luminance(sec) ? dark(p, 0.35) : dark(sec, 0.35);
  const photoAcc = readableOn(acc, shade, 3);
  themes.photo = {
    bg1: shade, bg2: shade, ink: '#ffffff', accent: photoAcc,
    muted: 'rgba(255,255,255,0.86)', faint: 'rgba(255,255,255,0.7)',
    btn: photoAcc, btnInk: inkOn(photoAcc), shade,
  };
  return { font: BRAND_FONTS[marca.letra] || BRAND_FONTS.moderna, themes, name: (ficha && ficha.nombre) || '', logo: brandLogoUrl(ficha) };
}

// The company's icon, from its official website, through Google's favicon service.
function brandLogoUrl(ficha) {
  try {
    const host = new URL(ficha && ficha.web).hostname;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
  } catch { return null; }
}

// Loads a slide photo for the canvas. Sites that don't allow it (no CORS)
// resolve to null and the slide is exported with the brand colours instead.
function loadPhoto(url) {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    setTimeout(() => resolve(null), 8000);
    img.src = url;
  });
}

// Loads the logo for the canvas; resolves to null if it can't be drawn.
function loadLogo(url) {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img.naturalWidth > 16 ? img : null);
    img.onerror = () => resolve(null);
    setTimeout(() => resolve(null), 4000);
    img.src = url;
  });
}

// Inline CSS variables for one slide in the on-screen preview.
function slideStyleVars(pal, theme, photo) {
  const t = photo ? pal.themes.photo : (pal.themes[theme] || pal.themes.default);
  const bg = photo ? `--photo:url('${photo.replace(/'/g, '%27')}');--shade:${t.shade};` : '';
  return `${bg}--bg1:${t.bg1};--bg2:${t.bg2};--ink:${t.ink};--muted:${t.muted};--faint:${t.faint};--acc:${t.accent};--btn:${t.btn};--btn-ink:${t.btnInk};--hfont:${pal.font.replace(/"/g, "'")}`;
}

// ── Text helpers ──────────────────────────────────────────────────────────
function decodeEntities(str) {
  const el = document.createElement('textarea');
  el.innerHTML = str;
  return el.value;
}

// "Presentamos <em>VineReach</em>" → [{text:'Presentamos', em:false}, {text:'VineReach', em:true}]
function richWords(html) {
  const words = [];
  const parts = String(html || '').replace(/<br\s*\/?>/gi, ' ').split(/(<\/?em>)/i);
  let em = false;
  for (const part of parts) {
    if (/^<em>$/i.test(part))   { em = true;  continue; }
    if (/^<\/em>$/i.test(part)) { em = false; continue; }
    const text = decodeEntities(part.replace(/<[^>]+>/g, ''));
    // A word right after </em> with no space ("ella</em>.") is glued to it.
    const glueFirst = words.length && /^\S/.test(text);
    text.split(/\s+/).filter(Boolean).forEach((w, i) => words.push({ text: w, em, glue: glueFirst && i === 0 }));
  }
  return words;
}

function wrapWords(ctx, words, maxWidth) {
  const lines = [];
  let line = [];
  let width = 0;
  const space = ctx.measureText(' ').width;
  for (const w of words) {
    const ww = ctx.measureText(w.text).width;
    const gap = w.glue ? 0 : space;
    if (line.length && !w.glue && width + space + ww > maxWidth) {
      lines.push(line);
      line = [];
      width = 0;
    }
    width += (line.length ? gap : 0) + ww;
    line.push(w);
  }
  if (line.length) lines.push(line);
  return lines;
}

function drawRichLine(ctx, line, x, y, color, accent = ACCENT) {
  const space = ctx.measureText(' ').width;
  line.forEach((w, i) => {
    if (i && w.glue) x -= space;
    ctx.fillStyle = w.em ? accent : color;
    ctx.fillText(w.text, x, y);
    x += ctx.measureText(w.text).width + space;
  });
}

// ── Slide → canvas ────────────────────────────────────────────────────────
function renderSlideCanvas(slide, index, total, brand, formato, pal = brandPalette(null), logo = null, photo = null) {
  const T = photo ? pal.themes.photo : (pal.themes[slide.theme] || pal.themes.default);
  const HFONT = pal.font;
  const EXPORT_H = formato === 'story' ? STORY_H : 1350;
  const canvas = document.createElement('canvas');
  canvas.width  = EXPORT_W;
  canvas.height = EXPORT_H;
  const ctx = canvas.getContext('2d');
  const padX = 110;
  const maxW = EXPORT_W - padX * 2;

  const layout = slideLayout(slide, index, total);
  const split = layout === 'producto' && photo;     // photo on top, panel below
  const panelTop = split ? Math.round(EXPORT_H * 0.56) : 0;

  // Background
  const grad = ctx.createLinearGradient(0, 0, EXPORT_W, EXPORT_H);
  grad.addColorStop(0, T.bg1);
  grad.addColorStop(1, T.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);

  if (photo) {
    const H = split ? panelTop : canvas.height;
    const scale = Math.max(EXPORT_W / photo.naturalWidth, H / photo.naturalHeight);
    const w = photo.naturalWidth * scale, h = photo.naturalHeight * scale;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, EXPORT_W, H); ctx.clip();
    ctx.drawImage(photo, (EXPORT_W - w) / 2, (H - h) / 2, w, h);
    ctx.restore();
    if (split) {
      ctx.fillStyle = T.shade;
      ctx.fillRect(0, panelTop, EXPORT_W, EXPORT_H - panelTop);
    } else {
      // Shade only the lower part, so the photo stays clean on top.
      const shade = ctx.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0, rgba(T.shade, 0.15));
      shade.addColorStop(0.4, rgba(T.shade, 0.15));
      shade.addColorStop(0.75, rgba(T.shade, 0.75));
      shade.addColorStop(1, rgba(T.shade, 0.95));
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, EXPORT_W, H);
    }
  }

  ctx.textBaseline = 'top';

  if (layout === 'cita') {
    ctx.font = `800 260px ${HFONT}`;
    ctx.fillStyle = T.accent;
    ctx.fillText('“', padX - 10, 120);
  }

  // Headline: shrink until it fits in 6 lines
  let hSize = layout === 'dato' ? 150 : layout === 'foto' ? 64 : 86;
  let hLines;
  const hWords = richWords(slide.headline);
  do {
    ctx.font = `800 ${hSize}px ${HFONT}`;
    hLines = wrapWords(ctx, hWords, maxW);
    hSize -= 4;
  } while (hLines.length > (layout === 'dato' ? 3 : 6) && hSize > 56);
  hSize += 4;
  const hLineH = Math.round(hSize * 1.18);

  // Body or bullets
  const bSize  = 40;
  const bLineH = Math.round(bSize * 1.5);
  ctx.font = `400 ${bSize}px ${FONT_STACK}`;
  let bodyLines = [];
  let bulletBlocks = [];
  if (layout === 'foto') {
    // A photo slide carries only its line of text.
  } else if (Array.isArray(slide.bullets) && slide.bullets.length) {
    bulletBlocks = slide.bullets.map(b => wrapWords(ctx, richWords(b), maxW - 56));
  } else if (slide.body) {
    bodyLines = wrapWords(ctx, richWords(slide.body), maxW);
  }

  const showTag = slide.tag && ['texto', 'dato', 'producto'].includes(layout);
  const tagH    = showTag ? 70 : 0;
  const headH   = hLines.length * hLineH;
  const bodyH   = bodyLines.length * bLineH
                + bulletBlocks.reduce((sum, b) => sum + b.length * bLineH + 24, 0);
  const ctaH    = (slide.cta ? 150 : 0) + (slide.sticker ? 230 : 0);
  const gap     = bodyH ? 44 : 0;
  const contentH = tagH + headH + gap + bodyH + ctaH;
  // With a photo the text sits low, so the picture shows above it.
  let y;
  if (split) y = panelTop + 70;
  else if (photo || layout === 'portada' || layout === 'foto') y = Math.max(140, EXPORT_H - 200 - contentH);
  else y = Math.max(layout === 'cita' ? 400 : 140, (EXPORT_H - contentH) / 2 - 30);

  if (showTag) {
    ctx.font = `600 32px ${FONT_STACK}`;
    ctx.fillStyle = T.accent;
    ctx.fillText(decodeEntities(slide.tag), padX, y);
    y += tagH;
  }

  ctx.font = `800 ${hSize}px ${HFONT}`;
  for (const line of hLines) {
    drawRichLine(ctx, line, padX, y, layout === 'dato' ? T.accent : T.ink, T.accent);
    y += hLineH;
  }
  y += gap;

  ctx.font = `400 ${bSize}px ${FONT_STACK}`;
  for (const line of bodyLines) {
    drawRichLine(ctx, line, padX, y, T.muted, T.accent);
    y += bLineH;
  }
  for (const block of bulletBlocks) {
    ctx.fillStyle = T.accent;
    ctx.font = `400 28px ${FONT_STACK}`;
    ctx.fillText('✦', padX, y + 8);
    ctx.font = `400 ${bSize}px ${FONT_STACK}`;
    for (const line of block) {
      drawRichLine(ctx, line, padX + 56, y, T.muted, T.accent);
      y += bLineH;
    }
    y += 24;
  }

  if (slide.sticker) {
    y += 60;
    ctx.font = `600 36px ${FONT_STACK}`;
    const sLines = wrapWords(ctx, richWords(slide.sticker), maxW - 80);
    const boxH = sLines.length * 50 + 60;
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(padX, y, maxW, boxH, 28) : ctx.rect(padX, y, maxW, boxH);
    ctx.fill();
    let sy = y + 30;
    for (const line of sLines) { drawRichLine(ctx, line, padX + 40, sy, '#1a1a23'); sy += 50; }
    y += boxH;
  }

  if (slide.cta) {
    y += 50;
    ctx.font = `700 40px ${FONT_STACK}`;
    const label = decodeEntities(slide.cta.replace(/<[^>]+>/g, ''));
    const w = ctx.measureText(label).width + 110;
    const h = 96;
    ctx.fillStyle = T.btn;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(padX, y, w, h, h / 2) : ctx.rect(padX, y, w, h);
    ctx.fill();
    ctx.fillStyle = T.btnInk;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, padX + 55, y + h / 2 + 2);
    ctx.textBaseline = 'top';
  }

  // Footer: brand on the left, counter and swipe hint on the right
  ctx.font = `700 30px ${FONT_STACK}`;
  ctx.font = `700 32px ${HFONT}`;
  ctx.fillStyle = T.faint;
  let brandX = padX;
  if (logo) {
    try { ctx.drawImage(logo, padX, EXPORT_H - 118, 48, 48); brandX += 64; } catch {}
  }
  ctx.fillText(brand || '', brandX, EXPORT_H - 110);
  const counter = total > 1 ? `${index + 1} / ${total}${index < total - 1 && formato !== 'story' ? '   →' : ''}` : '';
  ctx.font = `600 30px ${FONT_STACK}`;
  ctx.fillStyle = T.faint;
  ctx.textAlign = 'right';
  ctx.fillText(counter, EXPORT_W - padX, EXPORT_H - 110);
  ctx.textAlign = 'left';

  return canvas;
}

function canvasToBytes(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return reject(new Error('No se pudo crear la imagen.'));
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, type, quality);
  });
}

async function renderAllSlides(slides, ficha, formato) {
  const pal = brandPalette(ficha);
  if (document.fonts) {
    try { await Promise.all([document.fonts.load(`800 80px ${pal.font}`), document.fonts.load(`700 32px ${pal.font}`)]); } catch {}
    await document.fonts.ready;
  }
  const logo = await loadLogo(pal.logo);
  const photos = await Promise.all(slides.map(s => loadPhoto(s.foto)));
  return slides.map((s, i) => renderSlideCanvas(s, i, slides.length, ficha && ficha.nombre, formato, pal, logo, photos[i]));
}

// ── PDF writer (one JPEG per page) ────────────────────────────────────────
function buildPDF(jpegs, width, height) {
  const enc = new TextEncoder();
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (data) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const obj = (id, ...parts) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    parts.forEach(push);
    push('\nendobj\n');
  };

  // Page size in points; the image fills it, so only the 4:5 ratio matters.
  const pw = width / 2;
  const ph = height / 2;
  const n = jpegs.length;
  const pageId = i => 3 + i * 3;

  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${jpegs.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`);

  jpegs.forEach((jpeg, i) => {
    const p = pageId(i);
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] ` +
           `/Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`);
    obj(p + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    obj(p + 2,
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB ` +
      `/BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg,
      '\nendstream');
  });

  const xrefAt = length;
  const size = 3 + n * 3;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let id = 1; id < size; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  return new Blob(chunks, { type: 'application/pdf' });
}

// ── ZIP writer (stored, no compression: PNGs are already compressed) ──────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;

  for (const { name, data } of files) {
    const nameBytes = enc.encode(name);
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, 0, true);              // stored
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);

    offset += 30 + nameBytes.length + data.length;
  }

  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

// ── Public helpers used by script.js ──────────────────────────────────────
async function exportPiecePDF(piece, ficha) {
  const canvases = await renderAllSlides(piece.slides, ficha, piece.formato);
  const jpegs = await Promise.all(canvases.map(c => canvasToBytes(c, 'image/jpeg', 0.92)));
  return buildPDF(jpegs, EXPORT_W, canvases[0].height);
}

// One image → a PNG; several → a ZIP of PNGs.
async function exportPieceImages(piece, ficha) {
  const canvases = await renderAllSlides(piece.slides, ficha, piece.formato);
  const pngs = await Promise.all(canvases.map(c => canvasToBytes(c, 'image/png')));
  if (pngs.length === 1) return { blob: new Blob([pngs[0]], { type: 'image/png' }), ext: 'png' };
  const prefix = piece.formato === 'story' ? 'story' : 'slide';
  return {
    blob: buildZip(pngs.map((data, i) => ({ name: `${prefix}-${String(i + 1).padStart(2, '0')}.png`, data }))),
    ext: 'zip',
  };
}

function slugify(text) {
  return String(text || 'carrusel')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 40) || 'carrusel';
}

function saveBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ── Company guide (A4 PDF): profile, calendar and every piece ─────────────
// Pages are drawn on canvas and written with buildPDF, like the carousels.
const GUIDE_W = 1240;   // A4 at 150 dpi
const GUIDE_H = 1754;
const GUIDE_M = 110;    // margin

function stripHtml(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ''));
}

// Lays text out over as many pages as it needs.
class GuideWriter {
  constructor(pal, name) {
    this.pal = pal;
    this.name = name;
    this.pages = [];
    this.newPage();
  }
  newPage() {
    const c = document.createElement('canvas');
    c.width = GUIDE_W;
    c.height = GUIDE_H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, GUIDE_W, GUIDE_H);
    ctx.fillStyle = this.pal.themes.hook.bg1;
    ctx.fillRect(0, 0, GUIDE_W, 14);
    ctx.font = `500 20px ${FONT_STACK}`;
    ctx.fillStyle = '#8a8a8a';
    ctx.textBaseline = 'alphabetic';
    if (this.pages.length) ctx.fillText(`${this.name} · Guía de contenido`, GUIDE_M, GUIDE_H - 60);
    ctx.textAlign = 'right';
    ctx.fillText(String(this.pages.length + 1), GUIDE_W - GUIDE_M, GUIDE_H - 60);
    ctx.textAlign = 'left';
    this.pages.push(c);
    this.ctx = ctx;
    this.y = GUIDE_M;
  }
  room(h) {
    if (this.y + h > GUIDE_H - 120) this.newPage();
  }
  lines(text, font, maxW) {
    this.ctx.font = font;
    const out = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const test = line ? `${line} ${word}` : word;
        if (this.ctx.measureText(test).width > maxW && line) { out.push(line); line = word; }
        else line = test;
      }
      out.push(line);
    }
    return out;
  }
  text(text, { size = 24, weight = 400, color = '#222222', font = FONT_STACK, gap = 14, indent = 0, lineH = 1.45 } = {}) {
    if (!text) return;
    const f = `${weight} ${size}px ${font}`;
    const lh = Math.round(size * lineH);
    for (const line of this.lines(text, f, GUIDE_W - 2 * GUIDE_M - indent)) {
      this.room(lh);
      this.ctx.font = f;
      this.ctx.fillStyle = color;
      this.ctx.fillText(line, GUIDE_M + indent, this.y + size);
      this.y += lh;
    }
    this.y += gap;
  }
  heading(text, size = 46) {
    this.room(size * 3);
    this.y += 16;
    this.text(text, { size, weight: 800, color: this.pal.themes.hook.bg1 === '#ffffff' ? '#222' : readableOn(this.pal.themes.hook.bg1, '#ffffff', 3), font: this.pal.font, gap: 10, lineH: 1.2 });
    this.ctx.fillStyle = this.pal.themes.cta.btn;
    this.ctx.fillRect(GUIDE_M, this.y, 90, 6);
    this.y += 34;
  }
  label(text) {
    this.room(80);
    this.text(text.toUpperCase(), { size: 19, weight: 700, color: '#8a8a8a', gap: 4 });
  }
  list(items) {
    for (const item of items) {
      this.room(36);
      this.ctx.fillStyle = this.pal.themes.cta.btn;
      this.ctx.beginPath();
      this.ctx.arc(GUIDE_M + 8, this.y + 16, 5, 0, Math.PI * 2);
      this.ctx.fill();
      this.text(item, { size: 24, indent: 30, gap: 6 });
    }
    this.y += 10;
  }
  image(canvas, x, y, w) {
    const h = Math.round(canvas.height * (w / canvas.width));
    this.ctx.drawImage(canvas, x, y, w, h);
    this.ctx.strokeStyle = '#e4e4e4';
    this.ctx.lineWidth = 2;
    this.ctx.strokeRect(x, y, w, h);
    return h;
  }
}

async function buildGuidePDF(company, pieces, labels) {
  const f = company.ficha;
  const pal = brandPalette(f);
  if (document.fonts) {
    try { await Promise.all([document.fonts.load(`800 60px ${pal.font}`), document.fonts.load(`400 24px ${FONT_STACK}`)]); } catch {}
  }
  const logo = await loadLogo(pal.logo);
  const g = new GuideWriter(pal, f.nombre);
  const ctx = g.ctx;

  // Cover in the brand's colours.
  const cover = pal.themes.hook;
  const grad = ctx.createLinearGradient(0, 0, 0, GUIDE_H);
  grad.addColorStop(0, cover.bg1);
  grad.addColorStop(1, cover.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, GUIDE_W, GUIDE_H);
  if (logo) ctx.drawImage(logo, GUIDE_M, GUIDE_M + 40, 110, 110);
  g.y = 560;
  g.text('GUÍA DE CONTENIDO', { size: 26, weight: 700, color: cover.accent, gap: 20 });
  g.text(f.nombre, { size: 92, weight: 800, color: cover.ink, font: pal.font, lineH: 1.1, gap: 30 });
  g.text([f.denominacion && `D.O. ${f.denominacion}`, f.sector, f.ubicacion].filter(Boolean).join(' · '), { size: 32, color: cover.muted, gap: 50 });
  const counts = labels.count(pieces);
  g.text(counts, { size: 28, color: cover.ink, gap: 12 });
  g.text(`Preparada el ${new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })} con VineReach Studio`, { size: 22, color: cover.faint });

  // Who they are and how they speak.
  g.newPage();
  g.heading('Quién es y cómo habla');
  if (f.resumen) g.text(f.resumen, { size: 28, gap: 22 });
  if (f.historia) { g.label('Historia'); g.text(f.historia); }
  if (f.tono) { g.label('Tono'); g.text(f.tono); }
  if ((f.expresiones || []).length) { g.label('Expresiones suyas'); g.list(f.expresiones); }
  if ((f.evitar || []).length) { g.label('Qué evitar'); g.list(f.evitar); }
  if ((f.diferencias || []).length) { g.label('Qué la diferencia'); g.list(f.diferencias); }
  if ((f.publicos || []).length) { g.label('A quién habla'); g.list(f.publicos); }

  g.heading('Su marca');
  g.room(150);
  const cols = (f.marca && f.marca.colores) || DEFAULT_BRAND.colores;
  cols.forEach((c, i) => {
    g.ctx.fillStyle = c;
    g.ctx.fillRect(GUIDE_M + i * 220, g.y, 190, 100);
    g.ctx.strokeStyle = '#e4e4e4';
    g.ctx.strokeRect(GUIDE_M + i * 220, g.y, 190, 100);
    g.ctx.font = `500 20px ${FONT_STACK}`;
    g.ctx.fillStyle = '#555';
    g.ctx.fillText(c.toUpperCase(), GUIDE_M + i * 220, g.y + 130);
  });
  g.y += 170;
  g.text(`Letra: ${{ clasica: 'clásica, con serifa', moderna: 'moderna, sin serifa', artesanal: 'artesanal' }[(f.marca && f.marca.letra) || 'moderna']}.`);

  if ((f.productos || []).length || (f.ofertas || []).length) {
    g.heading('Qué vende');
    if ((f.productos || []).length) { g.label('Productos y servicios'); g.list(f.productos); }
    if ((f.ofertas || []).length) { g.label('Ofertas activas'); g.list(f.ofertas); }
  }

  // The calendar at a glance.
  g.newPage();
  g.heading('Calendario');
  if (!pieces.length) g.text('Aún no hay piezas. Pide un calendario en el Studio y vuelve a descargar la guía.');
  for (const p of pieces) {
    g.room(130);
    g.text(labels.when(p), { size: 21, weight: 700, color: '#555', gap: 0 });
    g.text(stripHtml(p.tema), { size: 25, weight: 600, gap: 0 });
    g.text(`${labels.format(p)} · ${labels.status(p)}`, { size: 20, color: '#8a8a8a', gap: 22 });
  }

  // Each piece with its slides, copy and hashtags.
  for (const [i, p] of pieces.entries()) {
    g.newPage();
    g.text(`PIEZA ${i + 1} DE ${pieces.length} · ${labels.when(p).toUpperCase()}`, { size: 20, weight: 700, color: '#8a8a8a', gap: 8 });
    g.heading(stripHtml(p.tema), 40);
    g.text(`${labels.format(p)} · ${labels.status(p)}`, { size: 22, color: '#555', gap: 14 });
    if (p.objetivo) { g.label('Objetivo'); g.text(p.objetivo); }
    if (p.angulo) { g.label('Enfoque'); g.text(p.angulo); }
    if (p.motivoHora) { g.label('Por qué a esa hora'); g.text(p.motivoHora); }

    if ((p.slides || []).length) {
      const canvases = await renderAllSlides(p.slides, f, p.formato);
      const perRow = p.formato === 'story' || p.formato === 'reel' ? 4 : Math.min(4, Math.max(2, canvases.length));
      const gap = 24;
      const w = Math.floor((GUIDE_W - 2 * GUIDE_M - gap * (perRow - 1)) / perRow);
      const h = Math.round(canvases[0].height * (w / canvases[0].width));
      g.y += 10;
      canvases.forEach((c, k) => {
        if (k % perRow === 0) { g.room(h + gap); if (k) g.y += h + gap; }
        g.image(c, GUIDE_M + (k % perRow) * (w + gap), g.y, w);
      });
      g.y += h + gap + 10;
      if (p.formato === 'reel') {
        g.label('Guion del reel');
        p.slides.forEach((s, k) => g.text(`${k + 1}. ${s.tag ? s.tag + ' · ' : ''}${stripHtml(s.headline)}${s.body ? ' — ' + stripHtml(s.body) : ''}`, { size: 22, gap: 6 }));
      }
    }
    if (p.caption) { g.label('Texto de la publicación'); g.text(stripHtml(p.caption)); }
    if ((p.hashtags || []).length) { g.label('Hashtags'); g.text(p.hashtags.join(' '), { color: '#555' }); }
  }

  const jpegs = await Promise.all(g.pages.map(c => canvasToBytes(c, 'image/jpeg', 0.9)));
  return buildPDF(jpegs, GUIDE_W, GUIDE_H);
}
