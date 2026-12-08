# CLAUDE.md – Debrief

Offline PWA (iPad) pro debrief po jízdě. Čisté HTML + CSS + ES moduly, bez buildu a bez CDN. Veřejné repo: žádná osobní data, poznámky ani jména (pracovní stav je v `STAV.md`, který je v `.gitignore`).

## Spuštění
- `npm start` → http://localhost:4173/debrief/ (napodobí cestu GitHub Pages)

## Testy
- `npm test` – logika (`js/logic.js`) a úložiště (`js/db.js` přes fake-indexeddb), `node --test`
- `npm run test:e2e` – Playwright, kanál `msedge`, viewport iPadu na výšku i na šířku. Po testu zkontroluj, že nezůstal headless `msedge`.

## Nasazení
- GitHub Pages z větve `main`, kořen repa. Push = nasazení (pár minut).
- **Při každé změně souborů appky zvyš `VERSION` v `sw.js` (a `APP_VERSION` v `js/app.js`)**, jinak iPad drží starou verzi z cache. Nový soubor přidej do `ASSETS` v `sw.js`.
- Ikony: uprav `icons/icon.svg`, pak `npm run icons`.
- Ověření: `curl -I` na index, `manifest.webmanifest`, `sw.js`, `icons/*.png`.

## Data
- IndexedDB `debrief` (stores `debriefs`, `tracks`, `meta`). Záloha = JSON (`app: "debrief"`, `schemaVersion`). Import jen přidává / přepíše novějším (`updatedAt`), nikdy nemaže.
- Tratě: `js/tracks.js`; `verify: true` = číslování zatáček se mezi zdroji liší.
