# Debrief

Corner by corner debrief for the race engineer, made for the iPad and iPhone. It works offline and the data stays on the device.

App: https://kubo-claude.github.io/debrief/

## Guide (English)

**Install.** Open the link in **Safari** while online, then **Share** → **Add to Home Screen**. Open **Debrief** from the Home Screen and wait for **Ready offline**. Always use the Home Screen app: its storage is separate from Safari.

**New event.** Open the engineer's link in Safari, save the page to Files and tap **New event** → **Open the page saved from the link** (`.html` or `.trackdef.json`). Or use the "Debrief" shortcut and **Paste**.

**After every run.** Tap **Next run**, check the session and run number, **Start**. Tap a corner on the map, type or dictate a comment and set the numbers. Everything saves itself and empty corners can stay empty. Then **Review & send**.

**Sending.** The button opens the share sheet with the file: pick WhatsApp, then the chat.

**Backups.** Safari can delete the data. Use **Settings** → **Save backup to Files…** regularly. An import only adds or updates, it never deletes. Notes from version 1 stay under **Older notes**.

## Návod (česky)

**Instalace.** Odkaz otevři online v **Safari**, pak **Sdílet** → **Přidat na plochu**. Spusť **Debrief** z plochy a počkej na **Ready offline**. Používej vždy appku z plochy, má vlastní úložiště.

**Nový závod.** Odkaz od inženýra otevři v Safari, stránku ulož do Souborů a v appce dej **New event** → **Open the page saved from the link** (`.html` nebo `.trackdef.json`). Nebo použij zkratku „Debrief“ ([návod](NAVOD_ZKRATKA.md)) a **Paste**.

**Po každé jízdě.** **Next run**, zkontroluj jízdu a číslo, **Start**. Klepni na zatáčku v mapě, napiš nebo nadiktuj komentář a nastav čísla. Ukládá se samo, prázdné zatáčky můžou zůstat prázdné. Pak **Review & send**.

**Odeslání.** Tlačítko otevře sdílení se souborem: vyber WhatsApp a chat.

**Zálohy.** Safari může data smazat, proto pravidelně **Settings** → **Save backup to Files…**. Import jen přidává a aktualizuje, nic nemaže. Poznámky z první verze jsou v **Older notes**.

## Development

Plain HTML, CSS and ES modules: no build step, no CDN.
- `npm start`: http://localhost:4173/debrief/
- `npm test`: logic and storage tests.
- `npm run test:e2e`: Playwright, iPad and iPhone size (Edge). `DEBRIEF_WEB=<address>` runs them against the published app.
- Bump `VERSION` in `sw.js` and `APP_VERSION` in `js/app.js` on every change, otherwise installed apps keep the cached version.
