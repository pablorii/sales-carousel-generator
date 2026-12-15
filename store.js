// ── Studio storage: companies and their content, kept apart ───────────────
//
// Everything lives in this browser's localStorage under one key. Each piece
// belongs to exactly one company (companyId), and every query filters by it,
// so the work of one client never shows up in another's.

const STORE_KEY = 'vr_studio_v1';

const Store = (() => {
  let data = load();

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY));
      if (raw && Array.isArray(raw.companies) && Array.isArray(raw.pieces)) {
        raw.prospects = Array.isArray(raw.prospects) ? raw.prospects : [];
        return raw;
      }
    } catch { /* corrupt or missing */ }
    return { version: 1, companies: [], pieces: [], prospects: [], activeCompanyId: null };
  }

  function save() {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  }

  const uid = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  return {
    companies: () => data.companies,
    company:   (id) => data.companies.find(c => c.id === id) || null,
    active:    () => data.companies.find(c => c.id === data.activeCompanyId) || null,

    setActive(id) { data.activeCompanyId = id; save(); },

    addCompany(fields) {
      const company = { id: uid('emp'), createdAt: new Date().toISOString(), redes: ['instagram', 'linkedin'], ...fields };
      data.companies.push(company);
      data.activeCompanyId = company.id;
      save();
      return company;
    },

    updateCompany(id, fields) {
      const c = this.company(id);
      if (c) { Object.assign(c, fields); save(); }
      return c;
    },

    removeCompany(id) {
      data.companies = data.companies.filter(c => c.id !== id);
      data.pieces    = data.pieces.filter(p => p.companyId !== id);
      data.prospects = data.prospects.filter(p => p.companyId !== id);
      if (data.activeCompanyId === id) data.activeCompanyId = data.companies[0]?.id || null;
      save();
    },

    // Calendar and single pieces. Pieces written for the company's guide
    // (guiaId) live apart: see guidePieces.
    pieces(companyId, status) {
      return data.pieces
        .filter(p => p.companyId === companyId && !p.guiaId && (!status || [].concat(status).includes(p.status)))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    piece: (id) => data.pieces.find(p => p.id === id) || null,

    guidePieces(companyId) {
      return data.pieces.filter(p => p.companyId === companyId && p.guiaId);
    },

    addPiece(companyId, fields) {
      if (!this.company(companyId)) throw new Error('Empresa no encontrada.');
      const piece = { id: uid('pza'), companyId, createdAt: new Date().toISOString(), status: 'draft', slides: [], caption: '', ...fields };
      data.pieces.push(piece);
      save();
      return piece;
    },

    updatePiece(id, fields) {
      const p = this.piece(id);
      if (p) { Object.assign(p, fields); save(); }
      return p;
    },

    removePiece(id) {
      data.pieces = data.pieces.filter(p => p.id !== id);
      save();
    },

    // ── Prospects (B2B clients to contact), also per company ──
    prospects(companyId, status) {
      return data.prospects
        .filter(p => p.companyId === companyId && (!status || [].concat(status).includes(p.status)))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    prospect: (id) => data.prospects.find(p => p.id === id) || null,

    addProspect(companyId, fields) {
      if (!this.company(companyId)) throw new Error('Empresa no encontrada.');
      const prospect = { id: uid('cli'), companyId, createdAt: new Date().toISOString(), status: 'draft', asunto: '', cuerpo: '', ...fields };
      data.prospects.push(prospect);
      save();
      return prospect;
    },

    updateProspect(id, fields) {
      const p = this.prospect(id);
      if (p) { Object.assign(p, fields); save(); }
      return p;
    },

    removeProspect(id) {
      data.prospects = data.prospects.filter(p => p.id !== id);
      save();
    },

    // Topics this company already has, so the planner does not repeat them.
    recentTopics(companyId, limit = 20) {
      return this.pieces(companyId, ['draft', 'approved', 'published']).slice(0, limit).map(p => p.tema);
    },

    exportJSON() { return JSON.stringify(data, null, 2); },

    importJSON(text) {
      const incoming = JSON.parse(text);
      if (!incoming || !Array.isArray(incoming.companies) || !Array.isArray(incoming.pieces)) {
        throw new Error('El archivo no es una copia de VineReach Studio.');
      }
      data = { version: 1, activeCompanyId: incoming.companies[0]?.id || null, prospects: [], ...incoming };
      save();
    },

    // Pieces left mid-writing when the page was closed become drafts again.
    recoverInterrupted() {
      let changed = false;
      data.pieces.forEach(p => {
        if (p.status === 'writing') { p.status = p.slides.length ? 'draft' : 'failed'; changed = true; }
      });
      data.pieces = data.pieces.filter(p => p.status !== 'failed');
      data.prospects.forEach(p => {
        if (p.status === 'writing') { p.status = 'draft'; changed = true; }
      });
      if (changed) save();
    },
  };
})();
