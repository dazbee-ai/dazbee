# Landing page

The marketing site at dazbee.com: one static page built with Vite and GSAP, with its privacy and terms pages. It is separate from the app (`apps/web`) and shares only its fonts' faces.

```sh
pnpm install
pnpm dev --filter @dazbee/landing      # http://localhost:3100
pnpm --filter @dazbee/landing build    # static files in apps/landing/dist/
pnpm --filter @dazbee/landing preview  # serve dist/ on http://localhost:3100
pnpm --filter @dazbee/landing valley   # only when scripts/valley-source.jpg changes: rebuilds public/images/valley-*
```

## Deploy

dazbee.com is a Cloudflare Pages site uploaded by hand: build, then upload `dist/`. Nothing in CI or `deploy/` serves it.

## Layout

```
index.html          the page, its sections in order: hero, statement, ideas per buyer, partner, how, what it makes,
                    every size, why, compare, who it is for, questions, closing form
pricing/            the pricing page
privacy/, terms/    the privacy and terms pages, built beside the page (vite.config.js)
public/site/assets/ the page system: tokens, layout, cards, motion and the moments
public/site/v9/     the page's own styles and scenes (site.css, site.js), the drawn ads (ads.css, ads.js) and the fonts
public/site/v10/    the Studio look laid over v9: the app's palette, the dot canvas, the hero's ruler and selection
public/v6/          the example brand's photos and cans
```

The palette and fonts are set in each page's `<style>` block (`--p-*`, `--font-*`), from the app's Studio tokens:
stone and charcoal grounds and one cobalt accent, with the page's own Funnel faces and DM Mono for sizes.

The closing form opens the visitor's mail app with a message to the address in the form's `mailto:` action.

## Rules for the page

- Colours come from the `--p-*` tokens and `public/site/v10/studio.css`; raw colours only inside the drawn ads.
- Headings use Funnel Display and text Funnel Sans; DM Mono only for sizes and measurements. Don't add a font file whose licence forbids a public repository.
- Example brands are made up. No competitor names, no pricing, and only promise what Dazbee has built.
- Under reduced motion nothing moves and every scene shows its end state.
- Before uploading a build, look at it at 1440 and 390 wide.
