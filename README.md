# Debrief

Driver debrief notes after every run, made for the iPad. It works offline and the data stays on the device.

App: https://kubo-claude.github.io/debrief/

## Guide (English)

**Install**
1. Open the link above in **Safari** on the iPad, while you are online.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open **Debrief** from the Home Screen. Wait until the bottom of the list says **Ready offline**.
4. Always use the Home Screen app. It has its own storage, separate from Safari.

**After every run**
- Tap **+ New run**, or **Next run**, which copies the event, track and car and adds 1 to the run number.
- Everything saves automatically. Tap the mic on the keyboard to dictate notes.
- Corners: open a corner and set the balance, the phase, **Lost time here** and a note.
- To send the debrief: **Copy as text** or **Share…** (Mail, WhatsApp). For a PDF: **Print / PDF**, then pinch out on the preview and choose **Save to Files**.

**Backups.** The data lives only on this iPad, and Safari can delete it.
- After every session: **Backup** → **Save backup to Files / iCloud** → **Save to Files** → iCloud Drive (for example in a folder called `Debrief`).
- To restore: **Backup** → **Import backup file**. An import only adds runs or updates them to the newer version. It never deletes anything.
- The banner at the top tells you when some runs are not backed up yet.

**Tracks.** Built-in tracks: Portimão, Most, Brno, Slovakiaring, Spa, Red Bull Ring, Hungaroring, Lausitzring, Sachsenring, Hockenheim and Nürburgring GP. Tracks marked ⚠ number their corners differently in different sources: compare them with the official track map and fix them under **Tracks**. You can also add your own track there.

## Návod (česky)

**Instalace**
1. Na iPadu otevři odkaz nahoře v **Safari**, a to online.
2. **Sdílet** → **Přidat na plochu** → **Přidat**.
3. Otevři **Debrief** z plochy a počkej, až bude dole pod seznamem **Ready offline**.
4. Vždycky používej appku z plochy. Má vlastní úložiště, oddělené od Safari.

**Po každé jízdě**
- **+ New run**, nebo **Next run**: zkopíruje akci, trať a auto a zvýší číslo runu o 1.
- Všechno se ukládá samo. Poznámky můžeš diktovat mikrofonem na klávesnici.
- Zatáčky: otevři zatáčku a nastav balance, fázi, **Lost time here** a poznámku.
- Pro inženýra: **Copy as text** nebo **Share…**. PDF: **Print / PDF**, náhled roztáhni dvěma prsty a dej **Uložit do Souborů**.

**Zálohy.** Data jsou jen v iPadu a Safari je může smazat.
- Po každé session: **Backup** → **Save backup to Files / iCloud** → **Uložit do Souborů** → iCloud Drive (třeba složka `Debrief`).
- Obnova: **Backup** → **Import backup file**. Import jen přidává nebo aktualizuje na novější verzi, nikdy nemaže.
- Žlutý pruh nahoře ukazuje, kolik runů ještě není zálohovaných.

**Tratě.** Trať se značkou ⚠ má v různých zdrojích jinak číslované zatáčky. Porovnej ji s oficiální mapou a oprav v **Tracks**. Tam jde přidat i vlastní trať.

## Development

Plain HTML, CSS and ES modules: no build step, no CDN.
- `npm start`: http://localhost:4173/debrief/
- `npm test`: logic and storage tests (node, fake-indexeddb)
- `npm run test:e2e`: Playwright on iPad viewports (Edge)
- Bump `VERSION` in `sw.js` on every change, otherwise installed apps keep the cached version.
