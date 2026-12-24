# Practicum tutorial site

Live: https://aarushlohit.github.io/LES-Embedding-Circuit-Simulator/

- `content.mjs`: the tutorial text. Edit this to change a page.
- `capture.mjs`: runs every practicum in the real engines and writes `captured.json`. Run it again if a lab changes: `source tools/les-dev-env.sh && node website/capture.mjs`.
- `build.mjs`: `node website/build.mjs` writes the site to `website/dist/`.
- `deploy.sh`: builds, tests and publishes to the `gh-pages` branch. It publishes nothing else from this repository.

Created by AarushLohit
