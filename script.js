// ── VineReach Studio: UI ───────────────────────────────────────────────────
//
// Sidebar of companies, a workspace per company with its profile, two orders
// for the agent (a content plan or a single piece) and an approval queue.
// Data: store.js. Agent: ai.js. Image/PDF export: export.js.

const ENGINES = {
  gemini: {
    storage: 'scg_gemini_key',
    placeholder: 'Pega tu clave de Google AI Studio',
    noKey: 'Consigue tu clave gratis en <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com</a> (sin tarjeta).',
    withKey: 'Gratis, con límite diario.',
  },
  claude: {
    storage: 'scg_api_key',
    placeholder: 'sk-ant-…',
    noKey: 'Clave de <a href="https://console.anthropic.com" target="_blank" rel="noopener">console.anthropic.com</a>. Se paga por uso.',
    withKey: 'De pago por uso.',
  },
  openai: {
    storage: 'scg_openai_key',
    placeholder: 'Tu clave unificada (freellmapi-…)',
    noKey: 'Pega la clave unificada de FreeLLM (Keys). Él elige el modelo en cada caso.',
    withKey: 'FreeLLM elige el modelo en cada caso. Si no responde, pasa sola a Gemini u OVH.',
  },
};
const OTHER_BASE  = 'scg_openai_base';
const OTHER_MODEL = 'scg_openai_model';
const ENGINE_STORAGE = 'vr_engine';
const DEMO_NOTE = 'Modo demo: una empresa, con límite diario. Sin límite: pega tu clave gratis de <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a>.';
// Contactar (B2B prospecting) is hidden for now; its code stays in place.
const CONTACTAR_ON = false;
const FORMAT_LABEL    = { carousel: 'Carrusel', post: 'Publicación', story: 'Story', reel: 'Reel' };
const NET_LABEL       = { instagram: 'Instagram', linkedin: 'LinkedIn', tiktok: 'TikTok' };
const STATUS_GROUPS   = {
  calendar:  ['writing', 'draft', 'approved', 'published'],
  pending:   ['writing', 'draft'],
  approved:  ['approved', 'published'],
  discarded: ['discarded'],
};

// Each company runs its own agent task, so several can work at once; calls
// to rate-limited free models share one queue (callBackups in ai.js).
const running = new Map();   // company id, or 'research' → 'plan' | 'one' | 'pros' | 'research'
const companyLogs = new Map(); // company id → its own list of agent steps
let currentModule = 'atraer';
let currentTab = 'pending';
let currentPTab = 'pending';
let showNewCompany = false;

// ── DOM refs ───────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const errorMsg      = $('error-msg');
const apiKeyInput   = $('api-key');
const modeBadge     = $('mode-badge');
const modeNote      = $('mode-note');
const forgetKeyBtn  = $('forget-key-btn');
const companyList   = $('company-list');
const viewNew       = $('view-new');
const viewCompany   = $('view-company');
const fuenteInput   = $('fuente');
const researchBtn   = $('research-btn');
const researchLog   = $('research-log');
const researchSteps = $('research-steps');
const fichaCard     = $('ficha-card');
const agentSection  = $('agent-section');
const agentSteps    = $('agent-steps');
const pieceList     = $('piece-list');
const planBtn       = $('plan-btn');
const oneBtn        = $('one-btn');
const prosBtn       = $('pros-btn');
const prospectList  = $('prospect-list');

const PROSPECT_GROUPS = {
  pending:   ['writing', 'draft'],
  approved:  ['approved'],
  sent:      ['sent', 'replied'],
  discarded: ['discarded'],
};

// ── Init ───────────────────────────────────────────────────────────────────
(function init() {
  Store.recoverInterrupted();
  keyFromLink();
  if (!CONTACTAR_ON) document.querySelector('.module[data-module="contactar"]').remove();
  removeDemoCompanies();
  loadShowcaseOnce();

  const savedEngine = localStorage.getItem(ENGINE_STORAGE);
  if (ENGINES[savedEngine]) document.querySelector(`input[name="engine"][value="${savedEngine}"]`).checked = true;
  document.querySelectorAll('input[name="engine"]').forEach(r => r.addEventListener('change', () => {
    localStorage.setItem(ENGINE_STORAGE, currentProvider());
    apiKeyInput.value = localStorage.getItem(ENGINES[currentProvider()].storage) || '';
    updateMode();
  }));
  apiKeyInput.value = localStorage.getItem(ENGINES[currentProvider()].storage) || '';
  for (const [id, storage] of [['other-base', OTHER_BASE], ['other-model', OTHER_MODEL]]) {
    $(id).value = localStorage.getItem(storage) || '';
    $(id).addEventListener('input', () => {
      const v = $(id).value.trim();
      if (v) localStorage.setItem(storage, v); else localStorage.removeItem(storage);
      updateMode();
    });
  }
  $('other-base').addEventListener('change', refreshModelList);
  apiKeyInput.addEventListener('change', () => { if (currentProvider() === 'openai') refreshModelList(); });
  $('test-ai-btn').addEventListener('click', testConnection);
  apiKeyInput.addEventListener('input', () => {
    const key = apiKeyInput.value.trim();
    const storage = ENGINES[currentProvider()].storage;
    if (key) localStorage.setItem(storage, key);
    else     localStorage.removeItem(storage);
    updateMode();
  });
  $('key-link-btn').addEventListener('click', copyKeyLink);
  forgetKeyBtn.addEventListener('click', () => {
    apiKeyInput.value = '';
    localStorage.removeItem(ENGINES[currentProvider()].storage);
    updateMode();
  });

  $('new-company-btn').addEventListener('click', () => {
    if (demoMode() && demoCompanyUsed()) return showError(DEMO_ONE_COMPANY);
    showNewCompany = true; render(); fuenteInput.focus();
  });
  fuenteInput.addEventListener('input', updateButtons);
  fuenteInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !researchBtn.disabled) createCompany(); });
  researchBtn.addEventListener('click', createCompany);

  $('toggle-ficha-btn').addEventListener('click', () => {
    fichaCard.classList.toggle('hidden');
    $('toggle-ficha-btn').textContent = fichaCard.classList.contains('hidden') ? 'Ver ficha' : 'Ocultar ficha';
  });
  $('delete-company-btn').addEventListener('click', deleteCompany);
  planBtn.addEventListener('click', runPlan);
  oneBtn.addEventListener('click', runSingle);
  $('one-format').addEventListener('change', syncNetworkOptions);
  syncNetworkOptions();

  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    currentTab = tab.dataset.tab;
    renderPieces();
  }));
  document.querySelectorAll('.ptab').forEach(tab => tab.addEventListener('click', () => {
    currentPTab = tab.dataset.ptab;
    renderProspects();
  }));
  document.querySelectorAll('.module').forEach(m => m.addEventListener('click', () => {
    currentModule = m.dataset.module;
    renderModule();
  }));
  prosBtn.addEventListener('click', runProspects);
  $('export-csv-btn').addEventListener('click', exportProspectsCSV);

  $('export-data-btn').addEventListener('click', () => {
    saveBlob(new Blob([Store.exportJSON()], { type: 'application/json' }), `vinereach-studio-${new Date().toISOString().slice(0, 10)}.json`);
  });
  $('import-data').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { Store.importJSON(await file.text()); hideError(); render(); }
    catch (err) { showError(err.message); }
    e.target.value = '';
  });

  updateMode();
  render();
})();

// A personal link (#clave=…) saves the key in whatever browser opens it.
// The key goes in the fragment, which browsers never send to the server.
function keyFromLink() {
  const m = location.hash.match(/(?:^#|&)clave=([^&]+)/);
  if (!m) return;
  const key = decodeURIComponent(m[1]).trim();
  const engine = key.startsWith('sk-ant-') ? 'claude' : 'gemini';
  localStorage.setItem(ENGINES[engine].storage, key);
  localStorage.setItem(ENGINE_STORAGE, engine);
  document.querySelector(`input[name="engine"][value="${engine}"]`).checked = true;
  history.replaceState(null, '', location.pathname + location.search);
}

async function copyKeyLink() {
  const key = apiKeyInput.value.trim();
  if (!key) return;
  const link = `${location.origin}${location.pathname}#clave=${encodeURIComponent(key)}`;
  const btn = $('key-link-btn');
  try { await navigator.clipboard.writeText(link); btn.textContent = 'Enlace copiado: solo para ti, no lo compartas'; }
  catch { window.prompt('Tu enlace personal (no lo compartas):', link); }
  setTimeout(() => { btn.textContent = 'Copiar mi enlace con la clave'; }, 4000);
}

function currentProvider() {
  return document.querySelector('input[name="engine"]:checked').value;
}

function getApiKey() { return apiKeyInput.value.trim(); }

// Demo mode: no key of your own, Gemini through the shared, capped proxy.
function demoMode() { return !getApiKey() && currentProvider() === 'gemini' && !!DEMO_PROXY; }
// FreeLLM needs its unified key; other addresses (Ollama…) may not ask for one.
function otherReady() {
  const cfg = otherConfig();
  return !!cfg && (!/:31415(\/|$)/.test(cfg.base) || !!getApiKey());
}
function agentReady() { return currentProvider() === 'openai' ? otherReady() : !!getApiKey() || demoMode(); }
// In demo mode each visitor gets one company of their own (the example aside).
// The proxy enforces it too; this just says so before calling it.
function demoCompanyUsed() { return Store.companies().some(c => !c.showcase); }
const DEMO_ONE_COMPANY = 'En el modo demo puedes crear una sola empresa. Para crear más, pega tu propia API key gratis de Gemini.';

// What ai.js needs to call the chosen model.
function getEngine() {
  return {
    provider: currentProvider(),
    key: getApiKey(),
    backups: backupConfigs(),
    onBackup: (name, provider) => {
      modeNote.innerHTML = provider === 'openai'
        ? `Tu modelo no responde: está respondiendo <b>${esc(name)}</b> como respaldo.`
        : `Gemini está saturado: está respondiendo <b>${esc(name)}</b> como respaldo.`;
    },
    onWait: (secs) => {
      if (secs) modeNote.innerHTML = `Límite gratuito del modelo alcanzado: sigo en <b>${secs} s</b>. No cierres la página; las piezas se escriben de una en una.`;
      else updateMode();
    },
  };
}

// The "other model" you set up (any OpenAI-compatible API, such as FreeLLM API
// on your computer), or null.
function otherConfig() {
  const base = (localStorage.getItem(OTHER_BASE) || '').trim();
  // No model chosen: "auto", so a router such as FreeLLM API picks the best free one each time.
  const model = (localStorage.getItem(OTHER_MODEL) || '').trim() || 'auto';
  if (!/^https?:\/\/\S+$/.test(base)) return null;
  return { base, model, key: localStorage.getItem(ENGINES.openai.storage) || '', ...(base === OVH_BACKUP.base && !localStorage.getItem(ENGINES.openai.storage) ? { perMinute: OVH_BACKUP.perMinute } : {}) };
}

// Who answers when Gemini is saturated, in order: your own other model, the
// demo proxy's backup (demo mode) and OVHcloud's free anonymous models.
function backupConfigs() {
  const list = [];
  const other = otherConfig();
  if (other) list.push(other);
  // With "Otro modelo" chosen, a saved Gemini key is the first backup.
  const geminiKey = localStorage.getItem(ENGINES.gemini.storage);
  if (currentProvider() === 'openai' && geminiKey) list.push({ label: 'Gemini', gemini: true, base: 'gemini', model: GEMINI_WRITER, key: geminiKey });
  if (demoMode()) list.push({ label: 'el modelo de respaldo', base: `${DEMO_PROXY.replace(/\/$/, '')}/openai/v1`, model: 'respaldo', key: '' });
  list.push(OVH_BACKUP);
  return list;
}

// "Mi modelo": FreeLLM API on this computer unless another address is given.
const DEFAULT_OTHER_BASE = 'http://127.0.0.1:31415/v1';
function ensureOtherBase() {
  if ($('other-base').value.trim()) return;
  $('other-base').value = DEFAULT_OTHER_BASE;
  localStorage.setItem(OTHER_BASE, DEFAULT_OTHER_BASE);
}

// Offers the models the API lists (GET /models) in «Modelo».
async function refreshModelList() {
  const base = $('other-base').value.trim();
  if (!/^https?:\/\//.test(base)) return;
  const names = await listModels(base, apiKeyInput.value.trim());
  $('other-models').innerHTML = names.map(n => `<option value="${esc(n)}"></option>`).join('');
}

// The model names an OpenAI-compatible API offers (GET /models), if it says.
async function listModels(base, key) {
  try {
    const res = await fetch(base.replace(/\/+$/, '') + '/models', { headers: key ? { authorization: `Bearer ${key}` } : {} });
    if (!res.ok) return [];
    const j = await res.json();
    return (j.data || j.models || []).map(m => m.id || m.name).filter(Boolean).slice(0, 200);
  } catch { return []; }
}

// Sends a one-line question to the chosen engine and says who answered.
async function testConnection() {
  const result = $('test-ai-result');
  if (!agentReady()) { result.className = 'hint bad'; result.textContent = 'Falta la clave o el modelo.'; return; }
  result.className = 'hint';
  result.textContent = 'Probando…';
  const engine = getEngine();
  let answeredBy = currentProvider() === 'openai' ? (otherConfig().model === 'auto' ? 'tu modelo (automático)' : otherConfig().model) : currentProvider() === 'claude' ? 'Claude' : demoMode() ? 'Gemini (modo demo)' : 'Gemini';
  engine.onBackup = (name) => { answeredBy = `${name} (respaldo)`; };
  const t0 = performance.now();
  try {
    const ask = { system: 'Responde solo con la palabra: listo', userText: 'Di listo.', maxTokens: 1000 };
    // "Mi modelo" is tested on its own, without backups, so a CORS problem shows up here.
    const { text } = currentProvider() === 'openai' ? await openaiStreamText(ask, { ...otherConfig(), connectTimeout: 15000 }) : await streamText(ask, engine);
    if (!text.trim()) throw new Error('Respuesta vacía.');
    result.className = 'hint ok';
    result.textContent = `✓ Responde ${answeredBy} en ${((performance.now() - t0) / 1000).toFixed(1)} s`;
  } catch (err) {
    result.className = 'hint bad';
    result.textContent = `✗ ${err.message}`;
    if (currentProvider() === 'openai' && err.status === 0 && !/no responde/.test(err.message) && /127\.0\.0\.1|localhost/.test(otherConfig().base)) {
      result.innerHTML = `✗ Esta web no puede hablar con FreeLLM en tu ordenador. Mientras tanto, usa <b>Gemini</b> arriba con tu clave de Google.<br>Para FreeLLM: en cmd, <code>setx DASHBOARD_ORIGINS "${esc(location.origin)}"</code>, cierra FreeLLM desde la bandeja (Salir), ábrelo otra vez y, si Chrome pregunta por la red local, pulsa Permitir.`;
    }
  }
}

// Only offer the networks where the chosen format exists.
function syncNetworkOptions() {
  const fmt = $('one-format').value;
  const select = $('one-network');
  select.disabled = fmt === 'guia';
  const allowed = FORMATS[fmt] ? ['auto', ...FORMATS[fmt].redes] : ['auto', 'instagram', 'tiktok', 'linkedin'];
  [...select.options].forEach(o => { o.disabled = !allowed.includes(o.value); });
  if (!allowed.includes(select.value)) select.value = 'auto';
}

function updateMode() {
  const other = currentProvider() === 'openai';
  $('other-fields').classList.toggle('hidden', !other);
  $('other-model-row').classList.toggle('hidden', !other);
  if (other) { ensureOtherBase(); if (!$('other-models').children.length) refreshModelList(); }
  $('test-ai-result').textContent = '';
  const needsKey = other && /:31415(\/|$)/.test($('other-base').value || '');
  const own = other ? otherReady() : !!getApiKey();
  const demo = demoMode();
  const engine = ENGINES[currentProvider()];
  modeBadge.textContent = own ? 'Listo' : demo ? 'Modo demo' : 'Falta la clave';
  modeBadge.dataset.mode = own || demo ? 'ai' : 'demo';
  apiKeyInput.placeholder = demo ? 'Opcional: tu propia API key' : engine.placeholder;
  modeNote.innerHTML = own ? engine.withKey : demo ? DEMO_NOTE : engine.noKey;
  if (other && !needsKey && own) modeNote.textContent = 'Si no responde, pasa sola a Gemini u OVH.';
  forgetKeyBtn.classList.toggle('hidden', !getApiKey());
  $('key-link-btn').classList.toggle('hidden', !getApiKey() || other);
  updateButtons();
}

function updateButtons() {
  const ai = agentReady();
  const active = Store.active();
  const kind = active ? running.get(active.id) : null;
  const rr = $('reresearch-btn');
  if (rr) { rr.disabled = !!kind || !ai; rr.classList.toggle('loading', kind === 'research-again'); }
  researchBtn.disabled = running.has('research') || !ai || !fuenteInput.value.trim();
  planBtn.disabled = !!kind || !ai;
  oneBtn.disabled  = !!kind || !ai;
  prosBtn.disabled = !!kind || !ai;
  researchBtn.classList.toggle('loading', running.has('research'));
  planBtn.classList.toggle('loading', kind === 'plan');
  oneBtn.classList.toggle('loading', kind === 'one' || kind === 'guide');
  prosBtn.classList.toggle('loading', kind === 'pros');
  [researchBtn, planBtn, oneBtn, prosBtn].forEach(b => b.title = !ai ? 'Añade tu API key (Gemini es gratis) para usar el agente' : kind ? 'El agente está trabajando en esta empresa. Mientras, puedes pasar a otra.' : '');
}

// A fresh step list for a company's new task, shown if it is on screen.
function startLog(companyId) {
  const list = document.createElement('ol');
  list.className = 'agent-steps';
  companyLogs.set(companyId, list);
  showCompanyLog();
  return list;
}

function showCompanyLog() {
  const active = Store.active();
  const list = active && companyLogs.get(active.id);
  agentSection.replaceChildren(...(list ? [list] : []));
  agentSection.classList.toggle('hidden', !list);
}

// ── Render ─────────────────────────────────────────────────────────────────
function render() {
  const company = Store.active();
  renderCompanyList();

  const showNew = showNewCompany || !company;
  viewNew.classList.toggle('hidden', !showNew);
  viewCompany.classList.toggle('hidden', showNew);
  if (!showNew) researchLog.classList.add('hidden');
  if (showNew) return;

  $('company-name').textContent = company.ficha.nombre;
  $('company-summary').textContent = [company.ficha.denominacion && `D.O. ${company.ficha.denominacion}`, company.ficha.ubicacion, company.ficha.resumen].filter(Boolean).join(' · ');
  $('company-notice').textContent = company.aviso || '';
  $('company-notice').classList.toggle('hidden', !company.aviso);
  fichaCard.innerHTML = fichaHTML(company);
  const rr = $('reresearch-btn');
  if (rr) { rr.disabled = running.has(company.id) || !agentReady(); rr.addEventListener('click', () => reresearch(company)); }
  bindBrandEditor(company);
  fichaCard.classList.add('hidden');
  $('toggle-ficha-btn').textContent = 'Ver ficha';
  $('net-instagram').checked = company.redes.includes('instagram');
  $('net-tiktok').checked    = company.redes.includes('tiktok');
  $('net-linkedin').checked  = company.redes.includes('linkedin');
  $('pros-zone').value = '';
  $('pros-zone').placeholder = `Zona: ${company.ficha.ubicacion || 'Madrid centro, Valladolid…'}`;
  showCompanyLog();
  updateButtons();
  renderModule();
}

function renderModule() {
  document.querySelectorAll('.module').forEach(m => m.classList.toggle('active', m.dataset.module === currentModule));
  for (const mod of ['atraer', 'contactar', 'medir']) {
    $(`mod-${mod}`).classList.toggle('hidden', mod !== currentModule);
  }
  if (currentModule === 'atraer') renderPieces();
  if (currentModule === 'contactar') renderProspects();
  if (currentModule === 'medir') renderMetrics();
}

function renderCompanyList() {
  const active = Store.active();
  companyList.innerHTML = '';
  for (const c of Store.companies()) {
    const pending = Store.pieces(c.id, ['draft', 'writing']).length + Store.prospects(c.id, ['draft', 'writing']).length;
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'company-item' + (active && c.id === active.id && !showNewCompany ? ' active' : '');
    const working = running.has(c.id) ? '<span class="working" title="El agente está trabajando en esta empresa"></span>' : '';
    btn.innerHTML = `<span>${esc(c.ficha.nombre)}${c.showcase ? ' <em class="demo-tag">ejemplo</em>' : ''}</span>${working}${pending ? `<span class="count">${pending}</span>` : ''}`;
    btn.addEventListener('click', () => { showNewCompany = false; Store.setActive(c.id); hideError(); render(); });
    li.appendChild(btn);
    companyList.appendChild(li);
  }
}

function fichaHTML(company) {
  const f = normalizeFicha(company.ficha);
  // "Protos Crianza … [web: /vinos]" → the item, with its source as a small tag.
  const item = (i) => {
    const m = String(i).match(/^(.*?)\s*\[([^\]]{1,80})\]\s*$/);
    return m ? `${esc(m[1])} <span class="src-tag">${esc(m[2])}</span>` : esc(i);
  };
  const list = (items) => items.length ? `<ul>${items.map(i => `<li>${item(i)}</li>`).join('')}</ul>` : '—';
  const row = (label, html) => html && html !== '—' ? `<dt>${label}</dt><dd>${html}</dd>` : '';
  const sources = f.fuentes.map(url => {
    const safe = /^https?:\/\//.test(url) ? esc(url) : '#';
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${esc(shortUrl(url))}</a>`;
  }).join(' · ');
  const cols = f.marca.colores || DEFAULT_BRAND.colores;
  const letra = f.marca.letra || 'moderna';
  const color = (i, label) => `<label>${label}<input type="color" data-brand-color="${i}" value="${esc(cols[i] || cols[0])}"></label>`;
  return `
<div class="brief-head"><div class="brief-title">Ficha de la empresa</div>${company.showcase ? '' : '<button type="button" class="btn-secondary btn-sm" id="reresearch-btn" title="Vuelve a leer su web y fuentes públicas para completar la ficha">Volver a investigar</button>'}</div>
<dl>
  <dt>Marca</dt><dd><div class="brand-row">
    ${color(0, 'Principal')}${color(1, 'Secundario')}${color(2, 'Acento')}
    <label>Letra <select data-brand-font>
      ${[['clasica', 'Clásica'], ['moderna', 'Moderna'], ['artesanal', 'Artesanal']].map(([v, l]) => `<option value="${v}"${v === letra ? ' selected' : ''}>${l}</option>`).join('')}
    </select></label>
  </div></dd>
  ${row('Web', f.web ? `${pal_logo(f)}<a href="${esc(f.web)}" target="_blank" rel="noopener noreferrer">${esc(shortUrl(f.web))}</a>` : '')}
  ${row('Redes', f.redes_sociales.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(shortUrl(u))}</a>`).join(' · '))}
  ${row('Historia', esc(f.historia))}
  <dt>Tono</dt><dd>${esc(f.tono || '—')}</dd>
  ${row('Sus expresiones', esc(f.expresiones.join(' · ')))}
  ${row('Nunca', esc(f.evitar.join(' · ')))}
  ${row('Lo que solo ellos tienen', list(f.diferencias))}
  ${row('Nombres propios', esc(f.nombres.join(', ')))}
  <dt>Públicos</dt><dd>${esc(f.publicos.join(', ') || '—')}</dd>
  <dt>Productos</dt><dd>${list(f.productos)}</dd>
  ${row('Ofertas y servicios', list(f.ofertas))}
  <dt>Datos reales</dt><dd>${list(f.datos)}</dd>
  <dt>Temas</dt><dd>${list(f.temas)}</dd>
  ${sources ? `<dt>Fuentes</dt><dd class="brief-sources">${sources}</dd>` : ''}
</dl>`;
}

function pal_logo(f) {
  const url = brandLogoUrl(f);
  return url ? `<img class="ficha-logo" src="${esc(url)}" alt="" onerror="this.remove()">` : '';
}

// Colours and lettering of the company's slides, editable from its profile.
function bindBrandEditor(company) {
  const save = () => {
    const colores = [...fichaCard.querySelectorAll('[data-brand-color]')].map(i => i.value);
    const letra = fichaCard.querySelector('[data-brand-font]').value;
    Store.updateCompany(company.id, { ficha: { ...company.ficha, marca: { colores, letra } } });
    renderPieces();
  };
  fichaCard.querySelectorAll('[data-brand-color], [data-brand-font]').forEach(el => el.addEventListener('change', save));
}

function renderPieces() {
  const company = Store.active();
  if (!company) return;
  for (const [tab, statuses] of Object.entries(STATUS_GROUPS)) {
    $(`count-${tab}`).textContent = Store.pieces(company.id, statuses).length;
  }
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === currentTab));
  $('count-guide').textContent = Store.guidePieces(company.id).filter(p => p.status !== 'discarded').length;
  if (currentTab === 'guide') return renderGuide(company);

  const pieces = Store.pieces(company.id, STATUS_GROUPS[currentTab]).sort(bySchedule);
  pieceList.innerHTML = '';
  if (!pieces.length) {
    const empty = {
      calendar:  'El calendario está vacío. Pide al agente un calendario de contenido.',
      pending:   'No hay nada pendiente. Pide un calendario o una pieza suelta.',
      approved:  'Aún no has aprobado nada.',
      discarded: 'No hay piezas descartadas.',
    }[currentTab];
    pieceList.innerHTML = `<p class="empty">${empty}</p>`;
    return;
  }
  if (currentTab === 'calendar') return renderCalendar(pieces);
  pieces.forEach(p => pieceList.appendChild(pieceCard(p, company)));
}

function bySchedule(a, b) {
  return `${a.fecha || '9999'} ${a.hora || ''} ${a.createdAt}`.localeCompare(`${b.fecha || '9999'} ${b.hora || ''} ${b.createdAt}`);
}

function formatDay(iso, long = false) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('es-ES', long
    ? { weekday: 'long', day: 'numeric', month: 'long' }
    : { weekday: 'short', day: 'numeric', month: 'short' });
}

function renderCalendar(pieces) {
  const byDay = {};
  pieces.forEach(p => { (byDay[p.fecha || 'sin fecha'] = byDay[p.fecha || 'sin fecha'] || []).push(p); });
  const statusLabel = { writing: 'Escribiendo', draft: 'Pendiente', approved: 'Aprobada', published: 'Publicada' };

  pieceList.innerHTML = Object.entries(byDay).map(([day, items]) => `
<section class="cal-day">
  <h3 class="cal-date">${day === 'sin fecha' ? 'Sin fecha' : esc(formatDay(day, true))}</h3>
  ${items.map(p => `
  <button class="cal-row" data-id="${p.id}" title="${esc(p.motivoHora || '')}">
    <span class="cal-time">${esc(p.hora || '—')}</span>
    <span class="pill">${FORMAT_LABEL[p.formato]}</span>
    <span class="pill net-${p.red}">${NET_LABEL[p.red]}</span>
    <span class="cal-topic">${esc(p.tema)}</span>
    <span class="pill status-${p.status}">${statusLabel[p.status]}</span>
  </button>`).join('')}
</section>`).join('');

  pieceList.querySelectorAll('.cal-row').forEach(row => row.addEventListener('click', () => {
    const piece = Store.piece(row.dataset.id);
    currentTab = ['approved', 'published'].includes(piece.status) ? 'approved' : 'pending';
    renderPieces();
    const card = pieceList.querySelector(`[data-piece="${piece.id}"]`);
    if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); card.classList.add('flash'); }
  }));
}

function refreshPieceCard(piece) {
  const company = Store.company(piece.companyId);
  const old = pieceList.querySelector(`[data-piece="${piece.id}"]`);
  if (old && company && Store.active()?.id === company.id) old.replaceWith(pieceCard(piece, company));
}

// ── Piece card ─────────────────────────────────────────────────────────────
function pieceCard(piece, company) {
  const card = document.createElement('article');
  card.className = 'piece';
  card.dataset.piece = piece.id;

  const statusLabel = {
    writing: 'Escribiendo…', draft: 'Pendiente', approved: 'Aprobada',
    published: 'Publicada', discarded: 'Descartada',
  }[piece.status];

  card.innerHTML = `
<div class="piece-head">
  <div class="piece-tags">
    ${piece.fecha ? `<span class="pill when" title="${esc(piece.motivoHora ? 'Hora sugerida: ' + piece.motivoHora : 'Hora sugerida')}">${esc(formatDay(piece.fecha))} · ${esc(piece.hora || '')}</span>` : ''}
    <span class="pill">${FORMAT_LABEL[piece.formato]}</span>
    <span class="pill net-${piece.red}">${NET_LABEL[piece.red]}</span>
    <span class="pill status-${piece.status}">${statusLabel}</span>
  </div>
  <h3 class="piece-title">${esc(piece.tema)}</h3>
  ${piece.objetivo ? `<p class="piece-goal">${esc(piece.objetivo)}${piece.campana ? ` · Campaña: ${esc(piece.campana)}` : ''}</p>` : ''}
  ${piece.referencia || piece.referenciasUsuario ? `<p class="piece-goal piece-ref">Referencia: ${esc(piece.referenciasUsuario ? 'las tuyas' + (piece.referencia ? ' · ' + piece.referencia : '') : piece.referencia)}</p>` : ''}
</div>
<div class="piece-body">
  <div class="piece-preview"></div>
  <div class="piece-side">
    <div class="section-label">${piece.formato === 'story' ? 'Nota para publicar' : 'Caption'}</div>
    <pre class="caption-box">${esc(piece.caption || (piece.status === 'writing' ? '…' : ''))}</pre>
    ${(piece.hashtags || []).length ? `<div class="hashtags">${piece.hashtags.map(h => `<span>${esc(h)}</span>`).join('')}</div>` : ''}
    <div class="piece-actions"></div>
    <div class="revise hidden">
      <input type="text" placeholder="Qué cambiar: más corto, otro gancho, menciona la cata del sábado…" />
      <button class="btn-secondary btn-sm">Enviar al agente</button>
    </div>
  </div>
</div>`;

  mountCarousel(card.querySelector('.piece-preview'), piece, company.ficha);

  const actions = card.querySelector('.piece-actions');
  const add = (label, handler, cls = '') => {
    const b = document.createElement('button');
    b.className = `btn-secondary btn-sm ${cls}`;
    b.textContent = label;
    b.disabled = piece.status === 'writing';
    b.addEventListener('click', () => handler(b));
    actions.appendChild(b);
    return b;
  };

  if (piece.status === 'draft' || piece.status === 'writing') {
    add('Aprobar', () => setStatus(piece, 'approved'), 'btn-highlight');
    add('Pedir cambios', () => {
      const box = card.querySelector('.revise');
      box.classList.toggle('hidden');
      box.querySelector('input').focus();
    });
    add('Descartar', () => setStatus(piece, 'discarded'));
  } else if (piece.status === 'approved' || piece.status === 'published') {
    if (piece.formato === 'reel') {
      add('Descargar guion', () => downloadScript(piece, company), 'btn-highlight');
    } else {
      add(piece.slides.length > 1 ? 'Descargar imágenes' : 'Descargar imagen', (b) => downloadImages(piece, company, b), 'btn-highlight');
    }
    if (piece.red === 'linkedin' && ['carousel', 'post'].includes(piece.formato)) add('PDF', (b) => downloadPDF(piece, company, b));
    add('Copiar caption', (b) => copyText(fullCaption(piece), b));
    if (piece.status === 'approved') add('Marcar publicada', () => setStatus(piece, 'published'));
    add('Volver a pendientes', () => setStatus(piece, 'draft'));
  } else {
    add('Recuperar', () => setStatus(piece, 'draft'));
    add('Borrar', () => { Store.removePiece(piece.id); renderPieces(); renderCompanyList(); });
  }

  const revise = card.querySelector('.revise');
  const send = () => {
    const text = revise.querySelector('input').value.trim();
    if (text) revisePiece(piece.id, text);
  };
  revise.querySelector('button').addEventListener('click', send);
  revise.querySelector('input').addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });

  return card;
}

function setStatus(piece, status) {
  Store.updatePiece(piece.id, { status });
  renderPieces();
  renderCompanyList();
}

// Small self-contained carousel for one piece.
function mountCarousel(container, piece, ficha) {
  const pal = brandPalette(ficha);
  const slides = piece.slides;
  if (!slides.length) {
    container.innerHTML = `<div class="placeholder small"><div class="placeholder-icon spinning">⟳</div><p>Escribiendo…</p></div>`;
    return;
  }
  let current = Math.min(container._current || 0, slides.length - 1);
  const media = `<div class="carousel-container fmt-${piece.formato}">
  <div class="carousel-track">${slides.map((s, i) => buildSlideHTML(s, i, slides.length, pal)).join('')}</div>
</div>`;
  container.innerHTML = `
${ficha ? socialFrame(piece, ficha, media) : media}
${slides.length > 1 ? `<nav class="carousel-nav">
  <button class="nav-btn prev" aria-label="Anterior">&#8592;</button>
  <div class="dots">${slides.map((_, i) => `<div class="dot" data-i="${i}"></div>`).join('')}</div>
  <button class="nav-btn next" aria-label="Siguiente">&#8594;</button>
</nav>` : ''}
<p class="visual-note"></p>
${(ficha?.imagenes || []).length ? '<button type="button" class="link-btn photo-btn">Cambiar foto de este slide</button>' : ''}`;

  const track = container.querySelector('.carousel-track');
  const note  = container.querySelector('.visual-note');
  const go = (i) => {
    if (i < 0 || i >= slides.length) return;
    current = i;
    container._current = i;
    track.style.transform = `translateX(-${i * 100}%)`;
    container.querySelectorAll('.dot').forEach((d, j) => d.classList.toggle('active', j === i));
    const prev = container.querySelector('.prev');
    const next = container.querySelector('.next');
    if (prev) prev.disabled = i === 0;
    if (next) next.disabled = i === slides.length - 1;
    note.textContent = slides[i].visual ? `Visual: ${slides[i].visual}` : '';
  };
  container.querySelector('.prev')?.addEventListener('click', () => go(current - 1));
  container.querySelector('.next')?.addEventListener('click', () => go(current + 1));
  container.querySelectorAll('.dot').forEach(d => d.addEventListener('click', () => go(Number(d.dataset.i))));
  container.querySelector('.photo-btn')?.addEventListener('click', () => {
    // Cycles the current slide through the company's real photos, then none.
    const options = [...ficha.imagenes.map(im => im.url), null];
    const i = options.indexOf(slides[current].foto ?? null);
    const updated = slides.map((sl, j) => j === current ? { ...sl, foto: options[(i + 1) % options.length] } : sl);
    Store.updatePiece(piece.id, { slides: updated });
    mountCarousel(container, Store.piece(piece.id), ficha);
  });
  go(current);
  applySlidePhotos(container, pal);
}

function applySlidePhotos(container, pal) {
  container.querySelectorAll('.slide[data-photo]').forEach(el => {
    const url = el.dataset.photo;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      el.setAttribute('style', slideStyleVars(pal, el.dataset.theme, url));
      el.classList.add('has-photo');
    };
    img.src = url;
  });
}

function buildSlideHTML(s, index, total, pal) {
  const layout = slideLayout(s, index, total);
  const tag      = s.tag ? `<div class="slide-tag">${s.tag}</div>` : '';
  const headline = s.headline ? `<h2 class="slide-headline">${s.headline}</h2>` : '';
  let content    = '';
  if (Array.isArray(s.bullets) && s.bullets.length) {
    content = `<ul class="slide-bullets">${s.bullets.map(b => `<li>${b}</li>`).join('')}</ul>`;
  } else if (s.body) {
    content = `<p class="slide-body">${s.body}</p>`;
  }
  const sticker = s.sticker ? `<div class="slide-sticker">${s.sticker}</div>` : '';
  const cta     = s.cta     ? `<div class="slide-cta-btn">${s.cta}</div>` : '';
  const brandMark = pal && pal.name ? `<div class="slide-brand">${pal.logo ? `<img src="${esc(pal.logo)}" alt="" onerror="this.remove()">` : ''}<span>${esc(pal.name)}</span></div>` : '';
  const counter = total > 1 ? `<div class="slide-counter">${index + 1}/${total}</div>` : '';
  let inner;
  if (layout === 'producto') {
    inner = `<div class="slide-photo"></div><div class="slide-panel">${tag}${headline}${content}${cta}</div>`;
  } else if (layout === 'cita') {
    inner = `<div class="slide-quote-mark">“</div>${headline}${s.body ? `<p class="slide-body slide-attrib">— ${s.body}</p>` : content}${cta}`;
  } else if (layout === 'foto') {
    inner = `<div class="slide-text">${headline}</div>`;
  } else {
    inner = `<div class="slide-text">${['texto', 'dato'].includes(layout) ? tag : ''}${headline}${content}${sticker}${cta}</div>`;
  }
  // The photo is applied once it loads (applySlidePhotos); until then, or if
  // the brand's site doesn't serve it, the slide keeps the brand colours.
  const style = pal ? ` style="${slideStyleVars(pal, s.theme)}"` : '';
  const photo = s.foto ? ` data-photo="${esc(s.foto)}"` : '';
  return `<div class="slide L-${layout}" data-theme="${s.theme || 'default'}" data-layout="${layout}"${photo}${style}>${brandMark}${inner}${counter}</div>`;
}

// Instagram / LinkedIn / TikTok handle for the preview frame.
function socialHandle(ficha) {
  const ig = (ficha.redes_sociales || []).find(u => /instagram\.com\//.test(u));
  if (ig) { const m = ig.match(/instagram\.com\/([^/?#]+)/); if (m) return m[1]; }
  return slugify(ficha.nombre || 'marca').replace(/-/g, '');
}

// A function declaration, so it exists when init() renders the first cards.
function icons() { return {
  heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.5-9.3C1 8.2 3.4 5 6.6 5c2 0 3.4 1.1 4.4 2.5C12 6.1 13.4 5 15.4 5c3.2 0 5.6 3.2 4.1 6.7C19.5 16.4 12 21 12 21z"/></svg>',
  comment: '<svg viewBox="0 0 24 24"><path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.2A8.5 8.5 0 1 1 21 12z"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M22 3 9.5 13.5M22 3l-7 18-4-8-8-4z"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
  music: '<svg viewBox="0 0 24 24"><path d="M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zm11-2a3 3 0 1 1-3-3 3 3 0 0 1 3 3z"/></svg>',
}; }

// Wraps the slides in a mock of the post as it would look on the network.
function socialFrame(piece, ficha, media) {
  const handle = esc(socialHandle(ficha));
  const name = esc(ficha.nombre || '');
  const logo = brandLogoUrl(ficha);
  const avatar = `<span class="sf-avatar">${logo ? `<img src="${esc(logo)}" alt="" onerror="this.remove()">` : ''}<b>${name.charAt(0)}</b></span>`;
  const caption = esc(piece.caption || '');
  const short = caption.length > 140 ? caption.slice(0, 140).replace(/\s+\S*$/, '') + '… <span class="sf-more">más</span>' : caption;
  const tags = (piece.hashtags || []).map(h => `<span class="sf-tag">${esc(h)}</span>`).join(' ');
  if (piece.red === 'linkedin') {
    return `<div class="sf sf-linkedin">
  <div class="sf-head">${avatar}<div><b>${name}</b><small>${esc(ficha.sector || 'Empresa')} · ${esc(formatDay(piece.fecha || isoDate(new Date())))}</small></div></div>
  <p class="sf-caption">${short.replace(/\n/g, '<br>')}${tags ? `<br>${tags}` : ''}</p>
  ${media}
  <div class="sf-bar"><span>Recomendar</span><span>Comentar</span><span>Compartir</span><span>Enviar</span></div>
</div>`;
  }
  if (piece.formato === 'story') {
    return `<div class="sf sf-story"><div class="sf-overlay">${avatar}<b>${handle}</b></div>${media}</div>`;
  }
  if (piece.formato === 'reel') {
    return `<div class="sf sf-reel sf-${piece.red}">${media}
  <div class="sf-side">${icons().heart}${icons().comment}${icons().send}</div>
  <div class="sf-reel-foot">${avatar}<b>${handle}</b><p>${esc((piece.caption || '').slice(0, 80))}</p><small>${icons().music} Audio original · ${name}</small></div>
</div>`;
  }
  return `<div class="sf sf-instagram">
  <div class="sf-head">${avatar}<div><b>${handle}</b><small>${esc(ficha.ubicacion || '')}</small></div></div>
  ${media}
  <div class="sf-actions">${icons().heart}${icons().comment}${icons().send}<span class="sf-spacer"></span>${icons().save}</div>
  <p class="sf-caption"><b>${handle}</b> ${short.replace(/\n/g, ' ')}${tags ? `<br>${tags}` : ''}</p>
</div>`;
}

// ── Agent tasks ────────────────────────────────────────────────────────────
function logTo(list, text, state = 'done') {
  const li = document.createElement('li');
  li.textContent = text;
  li.dataset.state = state;
  list.appendChild(li);
  return li;
}

async function runTask(button, task, key, kind) {
  if (running.has(key)) return;
  hideError();
  running.set(key, kind);
  updateButtons();
  renderCompanyList();
  try {
    await task();
  } catch (err) {
    console.error(err);
    const log = companyLogs.get(key);
    if (log) log.querySelectorAll('li[data-state="active"]').forEach(li => { li.dataset.state = 'error'; li.textContent += ' (no se pudo)'; });
    const company = Store.company(key);
    const active = Store.active();
    showError((company && (!active || active.id !== key) ? `${company.ficha.nombre}: ` : '') + (err.message || 'Algo ha fallado.'));
  } finally {
    running.delete(key);
    updateButtons();
    renderCompanyList();
  }
}

// Researches an existing company again, deeper, keeping its brand, D.O. and pieces.
function reresearch(company) {
  const btn = $('reresearch-btn');
  runTask(btn, async () => {
    const steps = startLog(company.id);
    const working = logTo(steps, `Investigando de nuevo ${company.ficha.nombre}…`, 'active');
    const old = company.ficha;
    const fuente = [company.fuente || old.nombre, old.web && !/https?:\/\//.test(company.fuente || '') ? old.web : ''].filter(Boolean).join(' ');
    const ficha = await researchCompany(old.denominacion ? `${fuente}\nDenominación de origen: ${old.denominacion}` : fuente, getEngine(), {
      onStep: (text) => { const li = logTo(steps, text); working.before(li); },
    });
    ficha.denominacion = old.denominacion || ficha.denominacion || '';
    if (old.marca && old.marca.colores) ficha.marca = old.marca;
    if (ficha.imagenes.length < (old.imagenes || []).length) ficha.imagenes = old.imagenes;
    Store.updateCompany(company.id, { ficha });
    working.textContent = `Ficha actualizada: ${ficha.productos.length} productos, ${ficha.datos.length} datos, ${ficha.fuentes.length} fuentes`;
    working.dataset.state = 'done';
    render();
  }, company.id, 'research-again');
}

function createCompany() {
  const fuente = fuenteInput.value.trim();
  const apiKey = getEngine();
  if (!fuente || !agentReady()) return;
  if (demoMode() && demoCompanyUsed()) return showError(DEMO_ONE_COMPANY);

  runTask(researchBtn, async () => {
    researchSteps.innerHTML = '';
    researchLog.classList.remove('hidden');
    viewNew.after(researchLog);
    logTo(researchSteps, /^https?:\/\//.test(fuente) ? 'Empiezo por la web que me has dado' : `Busco la web y las redes de ${fuente}`);
    const working = logTo(researchSteps, 'Investigando…', 'active');
    try {
      const denominacion = $('do-input').value.trim();
      const ficha = await researchCompany(denominacion ? `${fuente}\nDenominación de origen: ${denominacion}` : fuente, apiKey, {
        onStep: (text) => {
          const li = document.createElement('li');
          li.textContent = text;
          li.dataset.state = 'done';
          working.before(li);
        },
      });
      working.textContent = `Ficha de ${ficha.nombre} lista`;
      working.dataset.state = 'done';
      // Open the new company only if the user is still waiting on this screen.
      const stay = Store.active() && !showNewCompany;
      const before = Store.active();
      if (denominacion) ficha.denominacion = denominacion;
      $('do-input').value = '';
      const created = Store.addCompany({ fuente, ficha });
      if (stay && before) Store.setActive(before.id);
      else { currentModule = 'atraer'; showNewCompany = false; }
      fuenteInput.value = '';
      render();
      if (stay) showError(`Ficha de ${created.ficha.nombre} lista: la tienes en la lista de empresas.`);
    } catch (err) {
      working.textContent = 'No se pudo completar la investigación';
      working.dataset.state = 'error';
      throw err;
    }
  }, 'research', 'research');
}

// ── Guía de la bodega: a story by chapters, apart from the calendar ──────
function runGuide(company, { capitulos = 5, enfoque = '', refsText = '' } = {}) {
  if (!company) return;
  runTask(oneBtn, async () => {
    const referencias = await loadReferences(company, refsText);
    const steps = startLog(company.id);
    refsStep(steps, referencias);
    if (Store.active() && Store.active().id === company.id) { currentTab = 'guide'; renderPieces(); }
    const planning = logTo(steps, `Pensando la guía de ${company.ficha.nombre}…`, 'active');
    const outline = await planGuideOutline(company.ficha, {
      capitulos,
      enfoque: GUIDE_WORDS.test(enfoque) && enfoque.split(/\s+/).length <= 3 ? '' : enfoque,
      referencias,
    }, getEngine());
    $('one-idea').value = '';
    $('one-refs').value = '';
    planning.textContent = `«${outline.titulo}»: ${outline.capitulos.map((c, i) => `${i + 1}. ${c.titulo}`).join(' · ')}`;
    planning.dataset.state = 'done';

    // A new guide replaces the previous one.
    Store.guidePieces(company.id).forEach(p => Store.removePiece(p.id));
    const guiaId = `guia-${Date.now()}`;
    const chapters = outline.capitulos.map((c, ci) => ({
      titulo: c.titulo,
      intro: c.intro,
      piezaIds: c.piezas.map(item => Store.addPiece(company.id, {
        ...item, guiaId, referenciasUsuario: referencias, status: 'writing', fecha: null, hora: null,
        campana: `Guía de ${company.ficha.nombre}, capítulo ${ci + 1} de ${outline.capitulos.length}: «${c.titulo}». ${c.intro}`,
      }).id),
    }));
    Store.updateCompany(company.id, { guia: { id: guiaId, titulo: outline.titulo, subtitulo: outline.subtitulo, apertura: outline.apertura, cierre: outline.cierre, capitulos: chapters } });
    renderPieces();

    const all = chapters.flatMap(c => c.piezaIds);
    let failures = 0;
    for (const [i, id] of all.entries()) {
      const piece = Store.piece(id);
      const step = logTo(steps, `Escribiendo ${i + 1} de ${all.length}: ${piece.tema}`, 'active');
      try {
        const result = await writePiece(company.ficha, piece, getEngine(), {
          onSlide: (_, soFar) => { Store.updatePiece(id, { slides: [...soFar] }); refreshPieceCard(Store.piece(id)); },
        });
        Store.updatePiece(id, { ...result, status: 'draft' });
        step.dataset.state = 'done';
      } catch (err) {
        failures++;
        Store.updatePiece(id, { status: 'discarded' });
        step.textContent += ` (${err.message})`;
        step.dataset.state = 'error';
      }
      renderPieces();
      renderCompanyList();
    }
    logTo(steps, failures
      ? `Guía lista con ${failures} pieza(s) sin escribir. Revísala en la pestaña Guía y descarga el PDF.`
      : 'Guía lista: revísala en la pestaña Guía y descarga el PDF.');
  }, company.id, 'guide');
}

// The guide's pieces, in chapter order, for the tab and the PDF.
function guideChapters(company) {
  const g = company.guia;
  if (!g) return [];
  return g.capitulos.map(c => ({ ...c, piezas: c.piezaIds.map(id => Store.piece(id)).filter(p => p && p.status !== 'discarded') }));
}

function renderGuide(company) {
  const g = company.guia;
  const chapters = guideChapters(company);
  if (!g || !chapters.some(c => c.piezas.length)) {
    pieceList.innerHTML = '<p class="empty">Aún no hay guía. Pídela en «Pedir contenido», por ejemplo: «una guía de la bodega para el enoturismo».</p>';
    return;
  }
  const writing = chapters.some(c => c.piezas.some(p => p.status === 'writing'));
  pieceList.innerHTML = `
<div class="guide-head">
  <div><div class="guide-title">${esc(g.titulo)}</div>${g.subtitulo ? `<p class="hint">${esc(g.subtitulo)}</p>` : ''}</div>
  <button id="guide-pdf-btn" class="btn-primary" ${writing ? 'disabled title="Espera a que termine de escribirse"' : ''}>Descargar guía PDF</button>
</div>`;
  $('guide-pdf-btn').addEventListener('click', () => downloadGuide(company));
  chapters.forEach((c, i) => {
    if (!c.piezas.length) return;
    const h = document.createElement('div');
    h.className = 'guide-chapter';
    h.innerHTML = `<b>${i + 1}. ${esc(c.titulo)}</b>${c.intro ? `<p class="hint">${esc(c.intro)}</p>` : ''}`;
    pieceList.appendChild(h);
    c.piezas.forEach(p => pieceList.appendChild(pieceCard(p, company)));
  });
}

function downloadGuide(company) {
  const g = company.guia;
  const guide = {
    ...g,
    capitulos: guideChapters(company)
      .map(c => ({ titulo: c.titulo, intro: c.intro, piezas: c.piezas.filter(p => (p.slides || []).length).map(piece => ({ piece, enlace: '' })) }))
      .filter(c => c.piezas.length),
  };
  withBusyButton($('guide-pdf-btn'), 'Creando PDF…', async () => {
    const blob = await buildGuidePDF(company, guide);
    saveBlob(blob, `guia-${slugify(company.ficha.nombre)}.pdf`);
  });
}

function deleteCompany() {
  const company = Store.active();
  if (!company) return;
  const n = Store.pieces(company.id).length;
  if (!confirm(`¿Eliminar ${company.ficha.nombre} y sus ${n} piezas? No se puede deshacer.`)) return;
  Store.removeCompany(company.id);
  render();
}

function selectedNetworks(company) {
  const redes = [];
  if ($('net-instagram').checked) redes.push('instagram');
  if ($('net-linkedin').checked)  redes.push('linkedin');
  if ($('net-tiktok').checked)    redes.push('tiktok');
  if (!redes.length) throw new Error('Elige al menos una red.');
  Store.updateCompany(company.id, { redes });
  return redes;
}

function runPlan() {
  const company = Store.active();
  if (!company) return;
  runTask(planBtn, async () => {
    const redes = selectedNetworks(company);
    await planAndWrite(company, {
      piezas: Number($('plan-count').value),
      dias: Number($('plan-days').value),
      campana: $('plan-goal').value.trim(),
      redes,
    });
  }, company.id, 'plan');
}

// What the user asked for in «Pedir contenido»: a guide of the winery, or 1–5 pieces.
const GUIDE_WORDS = /\b(gu[ií]a|dossier|cat[aá]logo|libro|manual|pdf|memoria|presentaci[oó]n de la bodega)\b/i;
const COUNT_WORDS = { una: 1, un: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
function readRequest(text, formato) {
  if (formato === 'guia' || (formato === 'auto' && GUIDE_WORDS.test(text))) {
    const m = text.match(/(\d+)\s*cap[ií]tulos?/i);
    return { guia: true, capitulos: m ? Math.min(6, Math.max(3, Number(m[1]))) : 5 };
  }
  const m = text.match(/\b(\d+|una|un|uno|dos|tres|cuatro|cinco)\s+(carrusel|carruseles|publicaci|posts?|stories|story|historias|reels?|piezas?|v[ií]deos?)/i);
  const n = m ? (Number(m[1]) || COUNT_WORDS[m[1].toLowerCase()] || 1) : 1;
  return { guia: false, piezas: Math.min(5, Math.max(1, n)) };
}

// Reads the references the user pasted (links through Jina Reader, or text).
async function loadReferences(company, refsText) {
  return refsText ? readReferences(refsText) : '';
}

function refsStep(steps, referencias) {
  if (referencias) logTo(steps, 'Tus referencias: las imitará adaptadas a esta empresa');
}

function runSingle() {
  const company = Store.active();
  if (!company) return;
  const idea = $('one-idea').value.trim();
  const formato = $('one-format').value;
  const red = $('one-network').value;
  const ask = readRequest(idea, formato);
  const refsText = $('one-refs').value.trim();
  if (ask.guia) return runGuide(company, { capitulos: ask.capitulos, enfoque: idea, refsText });
  runTask(oneBtn, async () => {
    const referencias = await loadReferences(company, refsText);
    await planAndWrite(company, {
      referencias,
      piezas: ask.piezas,
      formato: formato === 'auto' ? undefined : formato,
      red: red === 'auto' ? undefined : red,
      dias: 7,
      idea,
      redes: company.redes,
    });
    $('one-idea').value = '';
    $('one-refs').value = '';
  }, company.id, 'one');
}

// Plans pieces for one company and writes each into its queue.
async function planAndWrite(company, request) {
  const apiKey = getEngine();
  const steps = startLog(company.id);
  refsStep(steps, request.referencias);
  if (Store.active() && Store.active().id === company.id) currentTab = 'pending';
  renderPieces();

  const planning = logTo(steps, `Planificando para ${company.ficha.nombre}${request.campana ? ` con el objetivo «${request.campana}»` : ''}…`, 'active');
  const plan = await planContent(company.ficha, request, Store.recentTopics(company.id), apiKey);
  planning.textContent = plan.length === 1
    ? `Plan: ${FORMAT_LABEL[plan[0].formato].toLowerCase()} para ${NET_LABEL[plan[0].red]}`
    : `Plan: ${plan.length} piezas (${summarizePlan(plan)})`;
  planning.dataset.state = 'done';

  // Every piece goes to the queue first, so the whole plan is visible at once.
  const queued = plan.map(item => Store.addPiece(company.id, { ...item, status: 'writing' }));
  renderPieces();
  renderCompanyList();

  let failures = 0;
  for (const [i, piece] of queued.entries()) {
    const step = logTo(steps, `Escribiendo ${i + 1} de ${queued.length}: ${piece.tema}`, 'active');
    try {
      const result = await writePiece(company.ficha, piece, apiKey, {
        onSlide: (_, soFar) => {
          Store.updatePiece(piece.id, { slides: [...soFar] });
          refreshPieceCard(Store.piece(piece.id));
        },
      });
      Store.updatePiece(piece.id, { ...result, status: 'draft' });
      step.dataset.state = 'done';
    } catch (err) {
      failures++;
      Store.removePiece(piece.id);
      step.textContent += ` (${err.message})`;
      step.dataset.state = 'error';
    }
    refreshPieceCard(Store.piece(piece.id) || piece);
    renderPieces();
    renderCompanyList();
  }

  logTo(steps, failures
    ? `Terminado con ${failures} pieza(s) sin escribir. El resto está en Pendientes.`
    : 'Todo listo en Pendientes para que lo revises');
}

function summarizePlan(plan) {
  const counts = {};
  plan.forEach(p => { counts[p.formato] = (counts[p.formato] || 0) + 1; });
  const plural = { carousel: 'carruseles', post: 'publicaciones', story: 'stories', reel: 'reels' };
  return Object.entries(counts).map(([f, n]) => `${n} ${n > 1 ? plural[f] : FORMAT_LABEL[f].toLowerCase()}`).join(', ');
}

function revisePiece(pieceId, instrucciones) {
  const piece = Store.piece(pieceId);
  const company = piece && Store.company(piece.companyId);
  if (!piece || !company) return;
  if (!agentReady()) return showError('Añade tu API key para que el agente pueda hacer cambios.');

  runTask(oneBtn, async () => {
    const steps = startLog(company.id);
    const step = logTo(steps, `Aplicando cambios a «${piece.tema}»`, 'active');
    const anterior = pieceToText(piece);
    const backup = { slides: piece.slides, caption: piece.caption };
    Store.updatePiece(piece.id, { status: 'writing', slides: [], caption: '' });
    refreshPieceCard(Store.piece(piece.id));
    try {
      const result = await writePiece(company.ficha, piece, getEngine(), {
        revision: { instrucciones, anterior },
        onSlide: (_, soFar) => {
          Store.updatePiece(piece.id, { slides: [...soFar] });
          refreshPieceCard(Store.piece(piece.id));
        },
      });
      const history = [...(piece.history || []), { at: new Date().toISOString(), instrucciones }];
      Store.updatePiece(piece.id, { ...result, status: 'draft', history });
      step.dataset.state = 'done';
    } catch (err) {
      Store.updatePiece(piece.id, { ...backup, status: 'draft' });
      step.dataset.state = 'error';
      throw err;
    } finally {
      renderPieces();
    }
  }, company.id, 'one');
}

// ── Contactar: prospects and first emails ──────────────────────────────────
function renderProspects() {
  const company = Store.active();
  if (!company) return;
  for (const [tab, statuses] of Object.entries(PROSPECT_GROUPS)) {
    $(`pcount-${tab}`).textContent = Store.prospects(company.id, statuses).length;
  }
  document.querySelectorAll('.ptab').forEach(t => t.classList.toggle('active', t.dataset.ptab === currentPTab));

  const items = Store.prospects(company.id, PROSPECT_GROUPS[currentPTab]);
  prospectList.innerHTML = '';
  if (!items.length) {
    prospectList.innerHTML = `<p class="empty">${{
      pending:   'No hay clientes pendientes. Pide al agente que busque en una zona.',
      approved:  'Aprueba un email para tenerlo aquí, listo para enviar.',
      sent:      'Cuando marques un email como enviado aparecerá aquí.',
      discarded: 'No hay clientes descartados.',
    }[currentPTab]}</p>`;
    return;
  }
  items.forEach(p => prospectList.appendChild(prospectCard(p, company)));
}

function refreshProspectCard(prospect) {
  const old = prospectList.querySelector(`[data-prospect="${prospect.id}"]`);
  if (old && Store.active()?.id === prospect.companyId) old.replaceWith(prospectCard(prospect, Store.company(prospect.companyId)));
}

function prospectCard(p, company) {
  const card = document.createElement('article');
  card.className = 'piece prospect';
  card.dataset.prospect = p.id;
  const statusLabel = {
    writing: 'Redactando…', draft: 'Pendiente', approved: 'Listo', sent: 'Enviado',
    replied: 'Ha respondido', discarded: 'Descartado',
  }[p.status];
  const link = (url, text) => url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : '';

  card.innerHTML = `
<div class="piece-head">
  <div class="piece-tags">
    <span class="pill">${esc(p.tipo)}</span>
    ${p.zona ? `<span class="pill">${esc(p.zona)}</span>` : ''}
    <span class="pill status-${p.status === 'replied' ? 'approved' : p.status}">${statusLabel}</span>
  </div>
  <h3 class="piece-title">${esc(p.nombre)}</h3>
  <p class="piece-goal">${esc(p.porQue)}</p>
  <p class="prospect-meta">
    ${p.email ? `✉ ${esc(p.email)}` : '<span class="muted">Sin email publicado</span>'}
    ${p.telefono ? ` · ☎ ${esc(p.telefono)}` : ''}
    ${p.web ? ` · ${link(p.web, shortUrl(p.web))}` : ''}
    ${p.fuente && p.fuente !== p.web ? ` · ${link(p.fuente, 'fuente')}` : ''}
  </p>
</div>
<div class="email">
  ${p.status === 'writing' && !p.cuerpo ? '<p class="muted">Redactando el email…</p>' : `
  <div class="email-subject"><span class="muted">Asunto:</span> ${esc(p.asunto)}</div>
  <pre class="caption-box">${esc(p.cuerpo)}</pre>
  ${p.contenidoReferido ? `<p class="hint">Menciona el contenido: «${esc(p.contenidoReferido)}»</p>` : ''}`}
</div>
<div class="piece-actions"></div>
<div class="revise hidden">
  <input type="text" placeholder="Qué cambiar: más corto, propón una cata, menciona el menú degustación…" />
  <button class="btn-secondary btn-sm">Enviar al agente</button>
</div>`;

  const actions = card.querySelector('.piece-actions');
  const add = (label, handler, cls = '') => {
    const b = document.createElement('button');
    b.className = `btn-secondary btn-sm ${cls}`;
    b.textContent = label;
    b.disabled = p.status === 'writing';
    b.addEventListener('click', () => handler(b));
    actions.appendChild(b);
  };
  const set = (status) => () => { Store.updateProspect(p.id, { status, [`${status}At`]: new Date().toISOString() }); renderProspects(); renderCompanyList(); };

  if (p.status === 'draft' || p.status === 'writing') {
    add('Aprobar', set('approved'), 'btn-highlight');
    add('Pedir cambios', () => { card.querySelector('.revise').classList.toggle('hidden'); card.querySelector('.revise input').focus(); });
    add('Descartar', set('discarded'));
  } else if (p.status === 'approved') {
    add('Abrir en mi correo', () => { window.location.href = mailtoLink(p); }, 'btn-highlight');
    add('Copiar email', (b) => copyText(`Asunto: ${p.asunto}\n\n${p.cuerpo}`, b));
    add('Marcar enviado', set('sent'));
    add('Volver a pendientes', set('draft'));
  } else if (p.status === 'sent') {
    add('Ha respondido', set('replied'), 'btn-highlight');
    add('Copiar email', (b) => copyText(`Asunto: ${p.asunto}\n\n${p.cuerpo}`, b));
  } else if (p.status === 'replied') {
    add('Copiar email', (b) => copyText(`Asunto: ${p.asunto}\n\n${p.cuerpo}`, b));
  } else {
    add('Recuperar', set('draft'));
    add('Borrar', () => { Store.removeProspect(p.id); renderProspects(); });
  }

  const revise = card.querySelector('.revise');
  const send = () => {
    const text = revise.querySelector('input').value.trim();
    if (text) reviseOutreach(p.id, text);
  };
  revise.querySelector('button').addEventListener('click', send);
  revise.querySelector('input').addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  return card;
}

function mailtoLink(p) {
  const to = p.email || '';   // validated in findProspects: no spaces or separators
  return `mailto:${to}?subject=${encodeURIComponent(p.asunto)}&body=${encodeURIComponent(p.cuerpo)}`;
}

function approvedContent(companyId) {
  return Store.pieces(companyId, ['approved', 'published']).slice(-8)
    .map(c => ({ formato: FORMAT_LABEL[c.formato], red: NET_LABEL[c.red], tema: c.tema }));
}

function runProspects() {
  const company = Store.active();
  if (!company) return;
  runTask(prosBtn, async () => {
    const apiKey = getEngine();
    const steps = startLog(company.id);
    currentPTab = 'pending';

    const zona = $('pros-zone').value.trim() || company.ficha.ubicacion || '';
    const searching = logTo(steps, `Buscando clientes para ${company.ficha.nombre}${zona ? ` en ${zona}` : ''}…`, 'active');
    const found = await findProspects(company.ficha, {
      zona,
      tipo: $('pros-type').value,
      cantidad: Number($('pros-count').value),
      excluir: Store.prospects(company.id).map(p => p.nombre),
    }, apiKey, {
      onStep: (text) => { const li = logTo(steps, text); searching.before(li); },
    });
    searching.textContent = found.length ? `${found.length} clientes encontrados` : 'No he encontrado clientes nuevos en esa zona';
    searching.dataset.state = 'done';
    if (!found.length) return;

    const queued = found.map(f => Store.addProspect(company.id, { ...f, status: 'writing' }));
    renderProspects();
    renderCompanyList();

    const content = approvedContent(company.id);
    for (const [i, prospect] of queued.entries()) {
      const step = logTo(steps, `Redactando ${i + 1} de ${queued.length}: ${prospect.nombre}`, 'active');
      try {
        const email = await writeOutreach(company.ficha, prospect, content, apiKey);
        Store.updateProspect(prospect.id, { ...email, status: 'draft' });
        step.dataset.state = 'done';
      } catch (err) {
        Store.updateProspect(prospect.id, { status: 'draft' });
        step.textContent += ` (${err.message})`;
        step.dataset.state = 'error';
      }
      refreshProspectCard(Store.prospect(prospect.id));
      renderCompanyList();
    }
    renderProspects();
    logTo(steps, 'Emails listos en Pendientes para que los revises');
  }, company.id, 'pros');
}

function reviseOutreach(id, instrucciones) {
  const p = Store.prospect(id);
  const company = p && Store.company(p.companyId);
  if (!p || !company) return;
  if (!agentReady()) return showError('Añade tu API key para que el agente pueda hacer cambios.');
  runTask(prosBtn, async () => {
    const steps = startLog(company.id);
    const step = logTo(steps, `Reescribiendo el email a ${p.nombre}`, 'active');
    const backup = { asunto: p.asunto, cuerpo: p.cuerpo, status: p.status };
    Store.updateProspect(id, { status: 'writing' });
    refreshProspectCard(Store.prospect(id));
    try {
      const email = await writeOutreach(company.ficha, p, approvedContent(company.id), getEngine(), {
        revision: { instrucciones, anterior: `Asunto: ${backup.asunto}\n${backup.cuerpo}` },
      });
      Store.updateProspect(id, { ...email, status: 'draft' });
      step.dataset.state = 'done';
    } catch (err) {
      Store.updateProspect(id, backup);
      step.dataset.state = 'error';
      throw err;
    } finally {
      renderProspects();
    }
  }, company.id, 'pros');
}

function exportProspectsCSV() {
  const company = Store.active();
  if (!company) return;
  const rows = Store.prospects(company.id).filter(p => p.status !== 'discarded');
  if (!rows.length) return showError('No hay clientes que exportar todavía.');
  const cols = ['nombre', 'tipo', 'zona', 'email', 'telefono', 'web', 'status', 'asunto', 'cuerpo', 'porQue'];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
  saveBlob(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), `${slugify(company.ficha.nombre)}-clientes.csv`);
}

// ── Medir ──────────────────────────────────────────────────────────────────
function renderMetrics() {
  const company = Store.active();
  if (!company) return;
  const pieces = Store.pieces(company.id).filter(p => p.status !== 'discarded');
  const pros   = Store.prospects(company.id).filter(p => p.status !== 'discarded');
  const count  = (list, statuses) => list.filter(x => statuses.includes(x.status)).length;

  const pending        = count(pieces, ['draft']);
  const approvedPieces = count(pieces, ['approved', 'published']);
  const published      = count(pieces, ['published']);

  const today = isoDate(new Date());
  const in7 = new Date(); in7.setDate(in7.getDate() + 7);
  const week = pieces.filter(p => ['draft', 'approved'].includes(p.status) && p.fecha && p.fecha >= today && p.fecha <= isoDate(in7)).length;
  const next = pieces
    .filter(p => ['draft', 'approved'].includes(p.status) && p.fecha && p.fecha >= today)
    .sort(bySchedule)[0];

  const tally = (list, key, labels) => {
    const t = {};
    list.forEach(x => { t[x[key]] = (t[x[key]] || 0) + 1; });
    return Object.entries(t).map(([k, n]) => `<li><span>${esc(labels[k] || k)}</span><b>${n}</b></li>`).join('') || '<li class="muted">—</li>';
  };

  const funnel = CONTACTAR_ON ? [
    ['Clientes encontrados', pros.length],
    ['Emails aprobados', count(pros, ['approved', 'sent', 'replied'])],
    ['Enviados', count(pros, ['sent', 'replied'])],
    ['Han respondido', count(pros, ['replied'])],
  ] : [
    ['Creadas', pieces.length],
    ['Pendientes de aprobar', pending],
    ['Aprobadas', approvedPieces],
    ['Publicadas', published],
  ];
  const max = Math.max(1, ...funnel.map(f => f[1]));

  $('metrics').innerHTML = `
<div class="kpis">
  <div class="kpi"><b>${pieces.length}</b><span>piezas creadas</span></div>
  <div class="kpi"><b>${pending}</b><span>por aprobar</span></div>
  <div class="kpi"><b>${approvedPieces}</b><span>aprobadas</span></div>
  <div class="kpi"><b>${published}</b><span>publicadas</span></div>
  <div class="kpi"><b>${week}</b><span>en los próximos 7 días</span></div>
</div>

<div class="metric-grid">
  <section class="metric-box">
    <h3>${CONTACTAR_ON ? 'Embudo de contacto' : 'Estado del contenido'}</h3>
    ${funnel.map(([label, n]) => `
    <div class="bar-row"><span>${label}</span><div class="bar"><i style="width:${(n / max) * 100}%"></i></div><b>${n}</b></div>`).join('')}
  </section>
  <section class="metric-box">
    <h3>Contenido por formato</h3>
    <ul class="tally">${tally(pieces, 'formato', FORMAT_LABEL)}</ul>
    <h3>Por red</h3>
    <ul class="tally">${tally(pieces, 'red', NET_LABEL)}</ul>
  </section>
  <section class="metric-box">
    <h3>Próxima publicación</h3>
    ${next ? `<p><b>${esc(formatDay(next.fecha, true))}</b> a las ${esc(next.hora)}</p>
      <p>${FORMAT_LABEL[next.formato]} en ${NET_LABEL[next.red]}: ${esc(next.tema)}</p>
      <p class="hint">${next.status === 'draft' ? 'Aún está pendiente de aprobar.' : 'Aprobada y lista.'}</p>`
      : '<p class="muted">Nada programado. Pide un calendario en Atraer.</p>'}
  </section>
</div>
<p class="hint">Las cifras salen de lo que marcas en el Studio: aprobado y publicado.</p>`;
}

// ── Downloads and clipboard ────────────────────────────────────────────────
async function withBusyButton(btn, label, task) {
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try { await task(); }
  catch (err) { console.error(err); showError('No se pudo exportar: ' + err.message); }
  finally { btn.disabled = false; btn.textContent = original; }
}

function fileBase(piece, company) {
  return `${slugify(company.ficha.nombre)}-${piece.formato}-${slugify(piece.tema)}`;
}

function downloadImages(piece, company, btn) {
  withBusyButton(btn, 'Creando…', async () => {
    const { blob, ext } = await exportPieceImages(piece, company.ficha);
    saveBlob(blob, `${fileBase(piece, company)}.${ext}`);
  });
}

function downloadPDF(piece, company, btn) {
  withBusyButton(btn, 'Creando…', async () => {
    saveBlob(await exportPiecePDF(piece, company.ficha), `${fileBase(piece, company)}.pdf`);
  });
}

function fullCaption(piece) {
  return [piece.caption, (piece.hashtags || []).join(' ')].filter(Boolean).join('\n\n');
}

function downloadScript(piece, company) {
  const lines = [
    `${company.ficha.nombre} · Reel para ${NET_LABEL[piece.red]}`,
    `${piece.tema}`,
    piece.fecha ? `Publicar: ${formatDay(piece.fecha, true)} a las ${piece.hora}` : '',
    '',
    ...piece.slides.map((s, i) => [
      `ESCENA ${i + 1}${s.tag ? ` (${stripTags(s.tag)})` : ''}`,
      `Texto en pantalla: ${stripTags(s.headline)}`,
      s.body ? `Voz / acción: ${stripTags(s.body)}` : '',
      s.visual ? `Plano: ${s.visual}` : '',
      s.cta ? `Llamada a la acción: ${stripTags(s.cta)}` : '',
      '',
    ].filter(Boolean).join('\n') + '\n'),
    'CAPTION',
    fullCaption(piece),
  ];
  saveBlob(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), `${fileBase(piece, company)}.txt`);
}

function copyText(text, btn) {
  navigator.clipboard.writeText(text || '').then(() => {
    const original = btn.textContent;
    btn.textContent = 'Copiado ✓';
    setTimeout(() => { btn.textContent = original; }, 1800);
  });
}

// ── Demo company (no API key needed) ───────────────────────────────────────
// Earlier versions shipped fictional demo companies: remove them.
function removeDemoCompanies() {
  for (const c of Store.companies().filter(c => c.demo)) Store.removeCompany(c.id);
}

// ── Helpers ────────────────────────────────────────────────────────────────
function esc(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showError(msg) { errorMsg.textContent = msg; errorMsg.classList.remove('hidden'); }
function hideError()    { errorMsg.classList.add('hidden'); }
