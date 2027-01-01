# DocTools

Small document tools that run in the browser. Files never leave the device: there is no account and no server.

- **Scan document**: photograph pages, adjust the corners, clean them up, and save or share them as PDF, JPG, PNG or Word.
  Scans are kept in the browser.
- **Images to PDF**: put pictures in order and save them as one PDF.
- **PDF to images**: save all pages of a PDF, or some, as JPG or PNG pictures.

The other tools on the home screen are ideas for later. The app can be installed from the browser, and all of it works
without internet after the first visit.

## Run it

Needs Node.js 22.13 or later.

    npm install
    npm run dev

Or as it would be online, with offline use and security headers:

    npm run build
    npm run preview

Both open at http://localhost:5180.

## Test it

    npx playwright install chromium webkit   # once
    npm test
    npm run test:e2e

`npm run test:e2e` builds the app, then tests it in Chromium at Android, iPhone and computer sizes. The camera tests need
Google Chrome installed. Stop `npm run preview` first: only one can run.

`npm run test:e2e:webkit` tests it in WebKit, the closest match to Safari. Windows Smart App Control blocks that browser,
so GitHub runs every test, in both browsers, after each push.

## How it is put together

- `src`: the home screen, and what all tools share (`platform`, `files`, `store`)
- `src/scanner`, `src/tools`: the tools, each loaded only when it is opened
- `config`, `scripts`: the offline files, security headers, icons, and the OpenCV and PDF.js files that the app serves itself

The build writes `sw.js`, a service worker that keeps every file of the app on the device, with a checksum of each. An upload
whose files differ from the build is never installed. A new version is fetched in the background, and used the next time
the app is opened or once the user taps Update.

Security headers live in `public/_headers`. They also ask search engines not to list the site. Run
`node scripts/make-icons.mjs` after changing `public/icon.svg`.
