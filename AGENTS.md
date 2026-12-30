# Project workflow

- Single-file app: everything lives in `index.html` (inline CSS/JS, WebGL1, GLSL ES 1.0, RGBA8 only). No build step.
- Commit and push completed changes to `main`. Never commit secrets.
- Owner prefers minimal questions: make reasonable assumptions and proceed.

## Deploy (Netlify)

Production: https://fogvision.in/ (custom domain, DNS at GoDaddy: A @ 75.2.60.5, CNAME www fog-vision.netlify.app) and https://fog-vision.netlify.app/ (Netlify site `fog-vision`, id `44c31011-bbbd-42de-a104-db41c74b0a61`).
A Netlify token is saved as a network secret for `api.netlify.com` in the cloud environment; send `Authorization: Bearer proxy-injected` and the proxy injects the real token.

    bash test/get-vendor.sh; bash test1/get-vendor.sh   # AI files for /test and /test1, not in git
    zip -qr /tmp/site.zip index.html favicon.ico apple-touch-icon.png README.md LICENSE netlify.toml paper/photos/CREDITS.md test test1 -x test/motion.sim.js test/get-vendor.sh test/stamp.mjs test1/get-vendor.sh test1/make.mjs
    curl -sS -X POST https://api.netlify.com/api/v1/sites/44c31011-bbbd-42de-a104-db41c74b0a61/deploys \
      -H "Authorization: Bearer proxy-injected" -H "Content-Type: application/zip" --data-binary @/tmp/site.zip

Poll `GET /api/v1/deploys/<id>` until `state` is `ready`, then load the live site in headless Chromium
with a test photo (the "test with a photo" button) and confirm there are no console errors.

## Paper

The site does not host the PDF. Its link and the old address `/paper/fog-vision-paper.pdf` (redirect in `netlify.toml`) go to the copy on GitHub, to save data.

`paper/` holds the technical report. Never put invented, synthetic or simulated results in it as if they were
measurements: rendered images are for illustration only and must be labelled as such. Cartoon mode stays out of it.
Figures use the real, openly licensed photographs in `paper/photos`; keep `CREDITS.md` and the credits in the paper up to date.

## Experiments (/test)

`test/` is an unlisted page (https://fogvision.in/test) for trying features before production. Do not link to it, and do
not change the production `index.html` for an experiment. `test/index.html` is a patched copy of it, `lab.js` the UI,
`motion.js` RedMode's engine (runs in a worker), `ai.js` the object detector.  `see.js` the fog meter and red-light finder (plain functions on pixels). Check the engine with
`node test/motion.sim.js`. Every deploy replaces the whole site, so always include `test/` in the zip.

/test works offline through `test/sw.js` (scope `/test/` only). **After any change in `test/`, run `node test/stamp.mjs` before
deploying**, or visitors keep the old version. New app files must also be listed in `APP_FILES`. To retire /test, deploy a `sw.js`
that deletes its caches and unregisters itself; just deleting the file leaves saved copies on phones.

If the Netlify API answers 401, the saved token has expired. The Netlify connector's `deploy-site` operation also works: copy
only the files listed in the zip above into a clean folder with a `netlify.toml` (`publish = "."`), and run the command it gives
from there with `NODE_USE_ENV_PROXY=1`. Never commit that command: it contains a temporary access key.

## Experiments (/test1)

`test1/` is a second unlisted page (https://fogvision.in/test1) for newer experiments; `/test` stays as it is. Now: fog filter, then the
AnimeGANv3 Hayao model as the last stage. **Do not edit `test1/index.html`**: `node test1/make.mjs` makes it from the production page.
`hayao.js` is the UI, `worker.js` runs the model (WebGPU, else processor). The model is for non-commercial use only and stays unmodified.
It starts with Light fog: after Dense fog the model turns grain into false lines. It can also redraw real things wrongly (a car became a
tunnel in one test photo), so keep the safety text and do not move it to production as a driving aid.

## Visit counting

Production `index.html` loads Google Tag Manager (GTM-KZP2FKHL, which contains Google Analytics G-PRB1P52X2Q). `/test` has none,
on purpose. Never send camera images, location or personal details to it. Keep the consent lines above the loader.

Usage counts in `index.html` go through `count()`: fixed names only (`camera_tapped`, `camera_started`, `camera_failed_*`, `camera_help_*`, `camera_recovered` (started after a refusal), `info_opened`, `instagram_tapped`, `zoomed`, `mode_*`), once per page load.

## Licence

Source-available, not open source (`LICENSE`): no hosting by others, no commercial use, no donations; forks are for pull requests.
Do not call the project "open source" or "MIT" anywhere. Versions before 29 December 2026 stay MIT for people who have them.
To correct the paper's text without new figures, run `src/build_pdf.js` with `PAPER_COMMIT` and `PAPER_DATE` set to the values printed in the PDF.

## Address on the picture

`#mark` in `index.html` shows "FogVision.in" on the live picture at all times, also when the controls hide, so that it appears in
people's recordings (owner's request). 70 % of the width upright, 45 % sideways. It is an outline, not a font file.

## Search

- `https://fogvision.in/` is the one address for search engines: canonical link, `sitemap.xml`, `robots.txt`, and a permanent redirect from fog-vision.netlify.app in `netlify.toml`.
- The camera starts only from a tap (owner's decision), so visitors see the start screen and the author card.
- Keep the text on the start screen true and readable: no keyword lists. `/test` stays unlisted (its page says noindex); do not name it in `robots.txt` or the sitemap.
