# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with this repository.

## Running the app

No build step — open `index.html` directly in a browser, or serve it with any static file server:

```
npx serve .
# or
python -m http.server 8080
```

The agent runs on one of two engines, chosen in the sidebar and called directly from the browser with the user's own key:

- **Gemini (default, free tier of Google AI Studio)** — `gemini-3.8-flash` writes; the web steps use `url_context` only (the free tier has no Google Search grounding), trying `gemini-3.5-flash-lite` and then `gemini-3.8-flash` when a model is not available. Research finds the official site without an AI call when it can (`findOfficialSite`: Wikidata "official website", then nombre.com/.es checked through the reader; the AI guesses only as a last resort) and reads it through Jina Reader (`r.jina.ai`, free, CORS, 20 pages/min without key) in depth (`readOfficialSite`: home, then up to 10 pages by kind, logged one by one — history, wines and each wine's own page, vineyard, visits, awards, shop), plus Wikipedia on the company and its D.O. (`readPublicSources`, free, CORS): page text plus a list of its real photos, which become `ficha.imagenes`. Items in `productos`, `ofertas` and `datos` end with their source in brackets (`[web: /vinos/crianza]`, `[Wikipedia]`), shown as tags in the ficha and stripped by `describeFicha` before prompts. "Volver a investigar" in the ficha redoes the research keeping brand, D.O. and pieces. Prospects come from OpenStreetMap (Nominatim + Overpass, free, CORS) and the agent picks among them. Key in `localStorage` `scg_gemini_key`.
- **Mi modelo** (`openai` engine; the sidebar defaults its address to FreeLLM API and only asks for its unified key: with no fixed model it sends `model: "auto"` and FreeLLM picks the provider each time; a fixed model is optional under "Más opciones") — any OpenAI-compatible API (`/chat/completions`, streaming): FreeLLM API on the owner's computer (`http://127.0.0.1:31415/v1`), Groq, OpenRouter, Ollama… Base URL, model and optional key in `scg_openai_base`, `scg_openai_model`, `scg_openai_key`. No web tools; research reads the site through Jina Reader.
- **Backups** — when Gemini is saturated (429/5xx/network) it retries once, tries `gemini-3.5-flash-lite`, then the backups in order (`backupConfigs()` in `script.js`): the user's other model (with "Otro modelo" chosen, a saved Gemini key comes next; an unreachable model, e.g. FreeLLM closed or blocked by CORS, rests 2 minutes and the next one answers), the demo proxy's `/openai/v1` route (demo mode), and OVHcloud AI Endpoints anonymously (`OVH_BACKUP` in `ai.js`, 2 requests/min per visitor and per model, so it rotates virtual models). Gemini then rests for 2 minutes. Backup calls share one queue across companies (OpenAI-compatible calls send `max_tokens` capped at 8000 so free tiers accept them; when everything fails the error names what the user's own model said, not only the last backup): a model that hits its limit (429, `retry-after`) rests, models with `perMinute` (OVH: 2) are spaced, and when all rest the call waits (up to 6 min) instead of failing.
- **Claude (paid)** — `claude-opus-5-5` with server-side `web_fetch` / `web_search`. Needs the header `anthropic-dangerous-direct-browser-access: true`. Key in `scg_api_key`.

Without a key the agent buttons are disabled, unless `DEMO_PROXY` (top of `ai.js`) points to the demo proxy in `proxy/` (Cloudflare Worker, free plan) that holds the owner's Gemini key and caps use: one company per visitor (IP, 30 days), requests per IP and per day. Several companies can run agent tasks at once (`running` map and per-company step logs in `script.js`). Each company can be tied to a denominación de origen (`ficha.denominacion`, set when creating it) that the writer must use. Besides the calendar, "Pedir contenido" takes a free request ("3 stories de la tienda", "una guía de la bodega para enoturismo") plus optional format and network (default: whatever the request says); `readRequest()` in `script.js` detects a guide or a number of pieces. A guide ("Guía de la bodega", `runGuide`) is a story by chapters planned by `planGuideOutline` (`GUIDE_SYSTEM`); its pieces carry `guiaId`, are kept out of the calendar (`Store.guidePieces`), show in the "Guía" tab, and `buildGuidePDF` in `export.js` joins them into one PDF in the brand's slide style (cover, opening, chapter openers, each piece's slides and copy, closing) for the winery to keep. References: the planner proposes for each piece a real similar content to learn from (`referencia`), and the user can paste links or text to imitate (`readReferences` in `ai.js`, links read through Jina Reader); the writer takes structure, rhythm and devices, never sentences. Controlling the tool from WhatsApp is planned only (`docs/whatsapp.md`). Contactar is hidden for now (`CONTACTAR_ON = false` in `script.js`); Medir shows content status only. There are no fictional companies: every company is a real one, researched from its name (old demo companies are removed on load).

## What it is

VineReach Studio: a content agent for several brands at once (wineries first, also restaurants and shops). Each company is researched once and keeps a profile ("ficha"). The agent plans a 1–2 week calendar (optionally around a campaign goal) with a suggested date and time per piece, and writes carousels, single posts, stories and reels for Instagram, TikTok or LinkedIn; the user approves, asks for changes in one sentence, or discards. Each company has three phases: **Atraer** (content), **Contactar** (the agent finds B2B prospects with web search and drafts first emails that can reference approved content; approve, revise, open in mail client, export CSV, mark sent/replied) and **Medir** (per-company KPIs, contact funnel, next scheduled post, link to the public `dashboard/`).

## Architecture

No framework, no dependencies, no build. Scripts load in this order:

- **`store.js`** — `Store`: companies, pieces and prospects in `localStorage` (`vr_studio_v1`). Every piece and prospect has a `companyId` and every query filters by it, so companies never mix. JSON export/import.
- **`ai.js`** — the agent. `streamText()` and `runWebAgent()` dispatch to the Gemini or Claude implementation; everything above them is provider-agnostic:
  - `researchCompany()` — server-side `web_fetch` / `web_search`, resumes `pause_turn` (sending the container id back), returns the ficha.
  - `planContent()` — decides pieces (format, network, date, time, topic, goal, angle, structure) for the period and campaign. `FORMATS` sets slide counts and allowed networks: carousel 4–10 and post 1 (Instagram/LinkedIn), story 1–5 (Instagram), reel 3–6 scenes (Instagram/TikTok).
  - `runWebAgent()` — shared loop for the web-tool calls (research and prospecting).
  - `findProspects()` / `writeOutreach()` — B2B prospects (only published contact data, deduped against the company's list) and the first email to each.
  - `writePiece()` — writes a piece as JSON Lines so slides render while streaming, then `{caption, hashtags}`; also used for revisions (`revision: { instrucciones, anterior }`). Output is sanitized in `sanitizeSlide`: only `<em>` survives. For reels each slide is a scene (tag = timing, headline = on-screen text, body = voice/action).
- **`export.js`** — `brandPalette(ficha)` turns the company's colours and lettering into per-theme slide colours (used by the preview as CSS variables and by the canvas), plus the logo from its web's favicon; draws slides on canvas (1080×1350, or 1080×1920 for stories) and writes PDF or ZIP files by hand.
- **`script.js`** — UI: sidebar of companies, workspace with ficha, calendar/single-piece orders, tabs (calendar, pending, approved, discarded), piece cards with their own carousel, reel script download, brand editor (colours and lettering) in the ficha.
- **`dashboard/`** — separate public page with the weekly prospecting metrics read from a published Google Sheet CSV.
- **`style.css`** — all styles. Slide themes are data-attribute-driven (`data-theme="hook|problem|solution|feature|proof|cta|default"`).

## Data model

```js
company = { id, demo?, fuente, redes: ["instagram","tiktok","linkedin"], ficha: { nombre, sector, ubicacion, web, redes_sociales[], resumen, historia, tono, expresiones[], evitar[], diferencias[], nombres[], publicos[], productos[], ofertas[], datos[], temas[], imagenes: [{ url, que }], marca: { colores[3 hex]|null, letra: "clasica"|"moderna"|"artesanal"|null }, fuentes[] } }
piece   = { id, companyId, guiaId?, referencia?, referenciasUsuario?, formato: "carousel"|"post"|"story"|"reel", red: "instagram"|"tiktok"|"linkedin", fecha, hora, motivoHora, campana,
            status: "writing"|"draft"|"approved"|"published"|"discarded",
            tema, objetivo, angulo, estructura[], slides[], caption, hashtags[], history[] }
prospect = { id, companyId, nombre, tipo, zona, web, email, telefono, porQue, gancho, fuente,
            status: "writing"|"draft"|"approved"|"sent"|"replied"|"discarded", asunto, cuerpo, contenidoReferido }
slide   = { theme, tag, headline /* may contain <em> */, body|null, bullets[]|null, cta|null, sticker|null, foto: url|null, visual }
```

## Key constraints

- Photos are hot-linked from the company's own site (`ficha.imagenes`, chosen per slide by the writer as `foto`). The canvas export only draws a photo when the site allows CORS; otherwise that slide is exported in the brand colours.

- Content must be specific to the real company: prompts apply a "competitor test" (a sentence that would fit any rival is rewritten with a name, place, person, figure, offer or expression from the ficha).

- Keep `anthropic-dangerous-direct-browser-access: true` on every browser fetch to the Anthropic API; without it the API rejects cross-origin requests.
- The default must stay free: Gemini free tier, no backend, no paid services.
