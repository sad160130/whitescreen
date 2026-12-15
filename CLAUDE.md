# WhiteScreen.wiki

Color screen utility website providing full-screen color displays for focus, photography, design, and relaxation.

## Project Structure

```
/
├── index.html              # Homepage with color grid
├── colors.html             # All colors listing page
├── about.html              # About page
├── faq.html                # FAQ page
├── contact.html            # Contact page
├── sitemap.xml             # XML sitemap for SEO
├── llms.txt                # Plain-text site map for AI crawlers
├── [color]-screen.html     # Individual color pages (100 pages)
├── monitor-test.html       # Monitor test pillar page (links every test page)
├── ghosting-test.html      # Moving-object ghosting test (supports monitor-test)
├── clean-screen.html       # White, black, gray screens and cleaning steps (supports monitor-test)
├── tracing-light-box.html  # Tracing light box (supports white-screen)
├── editorial-lint.config.json  # Linter config: page to pillar map, source domains
├── scripts/editorial-lint.mjs  # Editorial linter (Node 20, no dependencies)
├── snippets/               # Copy-paste templates (not deployed)
└── assets/
    ├── css/style.css       # Main stylesheet
    ├── css/tool-page.css   # Shared layout for the newer tool pages (tp- classes)
    ├── css/components.css  # Evidence figure, video explainer, author byline
    ├── evidence/           # Real screenshots and photos used as evidence (WebP, under 200 KB)
    ├── js/script.js        # Main JavaScript
    └── img/                # Images and og-images
```

## Color Pages

Each color page includes:
- SEO meta tags (title, description, keywords, canonical)
- Open Graph and Twitter Card tags
- Schema.org JSON-LD (WebApplication + FAQPage)
- Interactive brightness slider with presets
- Color psychology content
- Technical specs (Hex, RGB, HSL, CMYK)
- FAQ accordion
- Related colors sidebar
- Internal linking to similar colors

## Adding New Colors

1. Create `[color]-screen.html` following existing page structure
2. Add color card to `colors.html` grid
3. Add entry to `sitemap.xml`
4. Update homepage `index.html` if adding to featured colors

## Editorial rules

- No em dashes, en dashes or " -- " as punctuation in anything visible, the title, meta description or alt text.
- Every factual claim links its source (VESA, ISO, W3C, MDN, manufacturer support pages) in the same paragraph or list item.
- Screenshots and photos are real captures of the tools running, used as evidence, never as decoration.
- Each page shows a byline linking to /about.html and an "Updated" date that matches the JSON-LD dateModified. Only change dateModified when the content really changes.
- JSON-LD: WebApplication for tools or Article for guides, with author, datePublished and dateModified; BreadcrumbList; FAQPage only for questions that are visible on the page; ImageObject or VideoObject when the page has one.

## Editorial linter

```bash
node scripts/editorial-lint.mjs --self-test          # fixtures, one passing and one failing page per rule
node scripts/editorial-lint.mjs ghosting-test.html   # lint files or globs (default: every *.html)
node scripts/editorial-lint.mjs --changed            # only .html files changed against Master
node scripts/editorial-lint.mjs --changed --new-only # what CI runs: only findings not already on Master
node scripts/editorial-lint.mjs --summary            # site-wide markdown table by rule
node scripts/editorial-lint.mjs --json               # machine-readable output
node scripts/editorial-lint.mjs --fix                # safe fixes only (a dash in a title or heading becomes a colon)
node scripts/editorial-lint.mjs --net                # also check external links
node scripts/editorial-lint.mjs --url https://example.vercel.app/ghosting-test.html
```

Rules EL001 to EL019 are listed in `node scripts/editorial-lint.mjs --help`. Errors exit 1, warnings do not. The page to pillar map, the authoritative domains and the query owners live in `editorial-lint.config.json`. `.github/workflows/editorial-lint.yml` runs the self-test and `--changed --new-only` on every pull request that touches HTML.

## Components

### Evidence figure

Use for a real screenshot or photo that proves a claim. Template: `snippets/evidence-figure.html`.

```html
<figure class="evidence" data-evidence>
    <img src="/assets/evidence/ghosting-test-960.webp" alt="What the image shows" width="1280" height="800" loading="lazy">
    <figcaption>What it shows. Source: <a href="https://whitescreen.wiki/ghosting-test.html">https://whitescreen.wiki/ghosting-test.html</a>. Captured December 14, 2026.</figcaption>
</figure>
```

Add a matching ImageObject in JSON-LD (contentUrl, caption, creator, dateCreated). Images go in `/assets/evidence/`, WebP, under 200 KB, with width and height. If no honest capture exists yet, leave an HTML comment where the figure goes. Do not use a stock image or a mock-up.

### Video explainer

Lite YouTube embed: a thumbnail first, the youtube-nocookie iframe only after a click. Needs `/assets/css/components.css` and `/assets/js/video-explainer.js`. Template: `snippets/video-explainer.html`.

```html
<figure class="video-explainer" data-video-id="VIDEO_ID">
    <div class="video-explainer-frame">
        <button type="button" class="video-explainer-play" aria-label="Play video: Video title">
            <img src="https://i.ytimg.com/vi/VIDEO_ID/hqdefault.jpg" alt="" width="480" height="360" loading="lazy">
            <span class="video-explainer-icon" aria-hidden="true"></span>
        </button>
    </div>
    <figcaption>One line on what the video shows.</figcaption>
</figure>
```

Add a VideoObject in JSON-LD with name, description, thumbnailUrl, uploadDate, embedUrl and duration (ISO 8601, for example PT2M30S). Until a page has a real video ID, leave only an HTML comment. The figure renders nothing visible without a valid `data-video-id`.

## Key Files

- **colors.html**: Contains the color grid (~line 447-780) and detailed color insights
- **sitemap.xml**: XML sitemap with all pages listed
- **index.html**: Homepage with featured color buttons

## Tech Stack

- Static HTML/CSS/JS
- No build process required
- Google Fonts: Inter, DM Serif Display

## Commands

```bash
# View in browser
open index.html

# Check file count
ls -la *.html | wc -l

# Editorial checks
node scripts/editorial-lint.mjs --self-test && node scripts/editorial-lint.mjs --changed
```

## Current Color Count

100 unique color screen pages (as of 2026-07-15)

Latest additions: Garnet, Arctic, Clover, Peony, Caramel
