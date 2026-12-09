# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with this repository.

## Running the app

No build step — open `index.html` directly in a browser, or serve it with any static file server:

```
npx serve .
# or
python -m http.server 8080
```

The app calls the Anthropic API directly from the browser with the header `anthropic-dangerous-direct-browser-access: true`. Users provide their own API key (stored in `localStorage` under `scg_api_key`). Without a key the app runs in demo mode with a fixed template.

## Architecture

No framework, no dependencies, no build:

- **`index.html`** — layout: left panel (one source field, LinkedIn/Instagram toggle, advanced overrides, API key), right panel (agent log, brief, preview, exports).
- **`style.css`** — all styles. Slide themes are data-attribute-driven (`data-theme="hook|problem|solution|feature|proof|cta|default"`).
- **`ai.js`** — the content agent on the Claude API (`claude-opus-5-5`, streaming):
  - `researchBrief()` — reads the winery's site and searches the web with the server-side `web_fetch` / `web_search` tools, resumes `pause_turn`, and returns a JSON brief (topic, audience, benefits, real facts, slide plan of 4–10 slides, sources).
  - `writeCarousel()` — writes the slides from the brief as JSON Lines so each slide renders as soon as it streams in. Output is sanitized (`sanitizeSlide`): only `<em>` survives.
- **`export.js`** — draws slides on a 1080×1350 canvas and writes a PDF (LinkedIn) or a ZIP of PNGs (Instagram) by hand, no libraries.
- **`script.js`** — UI wiring, demo templates (`buildSlides`, `buildCaption`), preview carousel, HTML export.

## Slide data model

```js
{
  theme: "hook" | "problem" | "solution" | "feature" | "proof" | "cta" | "default",
  tag: string,
  headline: string,     // may contain <em> for accent colour
  body: string | null,  // mutually exclusive with bullets
  bullets: string[] | null,
  cta: string | null,   // button label, only on last slide
  visual: string        // design note for the slide
}
```

## Key constraint

Keep `anthropic-dangerous-direct-browser-access: true` on every browser fetch to the API; without it the API rejects cross-origin requests.
