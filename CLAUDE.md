# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with this repository.

## Running the app

No build step — open `index.html` directly in a browser, or serve it with any static file server:

```
npx serve .
# or
python -m http.server 8080
```

The app calls the Anthropic API directly from the browser with the header `anthropic-dangerous-direct-browser-access: true`. Users provide their own API key (stored in `localStorage` under `scg_api_key`). Without a key the agent buttons are disabled and a demo company with sample pieces is shown.

## What it is

VineReach Studio: a content agent for several wineries/companies at once. Each company is researched once and keeps a profile ("ficha"). The agent plans and writes carousels, single posts and stories for Instagram or LinkedIn; the user approves, asks for changes in one sentence, or discards.

## Architecture

No framework, no dependencies, no build. Scripts load in this order:

- **`store.js`** — `Store`: companies and pieces in `localStorage` (`vr_studio_v1`). Every piece has a `companyId` and every query filters by it, so companies never mix. JSON export/import.
- **`ai.js`** — the agent on the Claude API (`claude-opus-5-5`, streaming):
  - `researchCompany()` — server-side `web_fetch` / `web_search`, resumes `pause_turn` (sending the container id back), returns the ficha.
  - `planContent()` — decides pieces (format, network, topic, goal, angle, structure). Story is always Instagram. Carousel 4–10 slides, post 1, story 1–5.
  - `writePiece()` — writes a piece as JSON Lines so slides render while streaming; also used for revisions (`revision: { instrucciones, anterior }`). Output is sanitized in `sanitizeSlide`: only `<em>` survives.
- **`export.js`** — draws slides on canvas (1080×1350, or 1080×1920 for stories) and writes PDF or ZIP files by hand.
- **`script.js`** — UI: sidebar of companies, workspace with ficha, plan/single-piece orders, approval tabs, piece cards with their own carousel, demo company seed.
- **`style.css`** — all styles. Slide themes are data-attribute-driven (`data-theme="hook|problem|solution|feature|proof|cta|default"`).

## Data model

```js
company = { id, demo?, fuente, redes: ["instagram","linkedin"], ficha: { nombre, ubicacion, resumen, tono, publicos[], productos[], datos[], temas[], fuentes[] } }
piece   = { id, companyId, formato: "carousel"|"post"|"story", red: "instagram"|"linkedin",
            status: "writing"|"draft"|"approved"|"published"|"discarded",
            tema, objetivo, angulo, estructura[], slides[], caption, history[] }
slide   = { theme, tag, headline /* may contain <em> */, body|null, bullets[]|null, cta|null, sticker|null, visual }
```

## Key constraint

Keep `anthropic-dangerous-direct-browser-access: true` on every browser fetch to the API; without it the API rejects cross-origin requests.
