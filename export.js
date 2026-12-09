// ── Social export: slides → 1080×1350 images → PDF (LinkedIn) or ZIP (Instagram)
//
// Slides are drawn on a <canvas> so the export looks the same on every
// browser, and the PDF and ZIP files are written by hand: no libraries.

const EXPORT_W = 1080;
const EXPORT_H = 1350;   // 4:5, carousels and posts
const STORY_H  = 1920;   // 9:16, stories
const FONT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const ACCENT = '#a89af7';

const THEME_GRADIENTS = {
  hook:     ['#1a0a2e', '#2d1654'],
  problem:  ['#1a0e0a', '#2e1710'],
  solution: ['#0a1a14', '#0e2e20'],
  feature:  ['#0d0d2a', '#141440'],
  proof:    ['#0a1520', '#102030'],
  cta:      ['#1a0830', '#3a0f6e'],
  default:  ['#141420', '#1c1c30'],
};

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
    text.split(/\s+/).filter(Boolean).forEach(w => words.push({ text: w, em }));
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
    if (line.length && width + space + ww > maxWidth) {
      lines.push(line);
      line = [];
      width = 0;
    }
    width += (line.length ? space : 0) + ww;
    line.push(w);
  }
  if (line.length) lines.push(line);
  return lines;
}

function drawRichLine(ctx, line, x, y, color) {
  const space = ctx.measureText(' ').width;
  for (const w of line) {
    ctx.fillStyle = w.em ? ACCENT : color;
    ctx.fillText(w.text, x, y);
    x += ctx.measureText(w.text).width + space;
  }
}

// ── Slide → canvas ────────────────────────────────────────────────────────
function renderSlideCanvas(slide, index, total, brand, formato) {
  const EXPORT_H = formato === 'story' ? STORY_H : 1350;
  const canvas = document.createElement('canvas');
  canvas.width  = EXPORT_W;
  canvas.height = EXPORT_H;
  const ctx = canvas.getContext('2d');
  const padX = 110;
  const maxW = EXPORT_W - padX * 2;

  // Background
  const [c1, c2] = THEME_GRADIENTS[slide.theme] || THEME_GRADIENTS.default;
  const grad = ctx.createLinearGradient(0, 0, EXPORT_W, EXPORT_H);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);

  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.beginPath();
  ctx.arc(EXPORT_W - 60, 60, 380, 0, Math.PI * 2);
  ctx.fill();

  ctx.textBaseline = 'top';

  // Headline: shrink until it fits in 6 lines
  let hSize = 86;
  let hLines;
  const hWords = richWords(slide.headline);
  do {
    ctx.font = `800 ${hSize}px ${FONT_STACK}`;
    hLines = wrapWords(ctx, hWords, maxW);
    hSize -= 4;
  } while (hLines.length > 6 && hSize > 56);
  hSize += 4;
  const hLineH = Math.round(hSize * 1.18);

  // Body or bullets
  const bSize  = 40;
  const bLineH = Math.round(bSize * 1.5);
  ctx.font = `400 ${bSize}px ${FONT_STACK}`;
  let bodyLines = [];
  let bulletBlocks = [];
  if (Array.isArray(slide.bullets) && slide.bullets.length) {
    bulletBlocks = slide.bullets.map(b => wrapWords(ctx, richWords(b), maxW - 56));
  } else if (slide.body) {
    bodyLines = wrapWords(ctx, richWords(slide.body), maxW);
  }

  const tagH    = slide.tag ? 70 : 0;
  const headH   = hLines.length * hLineH;
  const bodyH   = bodyLines.length * bLineH
                + bulletBlocks.reduce((sum, b) => sum + b.length * bLineH + 24, 0);
  const ctaH    = (slide.cta ? 150 : 0) + (slide.sticker ? 230 : 0);
  const gap     = bodyH ? 44 : 0;
  let y = Math.max(140, (EXPORT_H - (tagH + headH + gap + bodyH + ctaH)) / 2 - 30);

  if (slide.tag) {
    ctx.font = `700 28px ${FONT_STACK}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '5px';
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText(decodeEntities(slide.tag).toUpperCase(), padX, y);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    y += tagH;
  }

  ctx.font = `800 ${hSize}px ${FONT_STACK}`;
  for (const line of hLines) {
    drawRichLine(ctx, line, padX, y, '#ffffff');
    y += hLineH;
  }
  y += gap;

  ctx.font = `400 ${bSize}px ${FONT_STACK}`;
  for (const line of bodyLines) {
    drawRichLine(ctx, line, padX, y, 'rgba(255,255,255,0.75)');
    y += bLineH;
  }
  for (const block of bulletBlocks) {
    ctx.fillStyle = ACCENT;
    ctx.font = `400 28px ${FONT_STACK}`;
    ctx.fillText('✦', padX, y + 8);
    ctx.font = `400 ${bSize}px ${FONT_STACK}`;
    for (const line of block) {
      drawRichLine(ctx, line, padX + 56, y, 'rgba(255,255,255,0.82)');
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
    const btn = ctx.createLinearGradient(padX, y, padX + w, y + h);
    btn.addColorStop(0, '#7c6af7');
    btn.addColorStop(1, ACCENT);
    ctx.fillStyle = btn;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(padX, y, w, h, h / 2) : ctx.rect(padX, y, w, h);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, padX + 55, y + h / 2 + 2);
    ctx.textBaseline = 'top';
  }

  // Footer: brand on the left, counter and swipe hint on the right
  ctx.font = `700 30px ${FONT_STACK}`;
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText(brand || '', padX, EXPORT_H - 110);
  const counter = total > 1 ? `${index + 1} / ${total}${index < total - 1 && formato !== 'story' ? '   →' : ''}` : '';
  ctx.font = `600 30px ${FONT_STACK}`;
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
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

async function renderAllSlides(slides, brand, formato) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  return slides.map((s, i) => renderSlideCanvas(s, i, slides.length, brand, formato));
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
async function exportPiecePDF(piece, brand) {
  const canvases = await renderAllSlides(piece.slides, brand, piece.formato);
  const jpegs = await Promise.all(canvases.map(c => canvasToBytes(c, 'image/jpeg', 0.92)));
  return buildPDF(jpegs, EXPORT_W, canvases[0].height);
}

// One image → a PNG; several → a ZIP of PNGs.
async function exportPieceImages(piece, brand) {
  const canvases = await renderAllSlides(piece.slides, brand, piece.formato);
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
