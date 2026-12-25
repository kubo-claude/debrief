# Zkratka „Debrief“ na iPadu a iPhonu

Zkratka stáhne stránku od inženýra a dá ji do schránky. V appce pak stačí **New event → Paste**. Appka sama cizí stránku přečíst nesmí.

> **Nevyzkoušeno na skutečném iPadu.** Postup je napsaný podle toho, jak Zkratky fungují. Názvy akcí se můžou podle verze systému trochu lišit.

## Vytvoření (jednou)

1. Otevři appku **Zkratky** a klepni na **+**.
2. Nahoře ji přejmenuj na **Debrief**.
3. V podrobnostech zkratky (ikona **i**) zapni **Zobrazit na listu sdílení** a jako vstup nech jen **URL adresy**.
4. Přidej akci **Získat obsah URL** (Get Contents of URL). Jako URL vyber **Vstup zkratky**.
5. Přidej akci **Zakódovat Base64** (Base64 Encode). Zalomení řádků nastav na **Žádné**.
6. Přidej akci **Zkopírovat do schránky** (Copy to Clipboard).
7. Hotovo.

Base64 je jen přepis souboru do obyčejných písmen. Bez něj by iPad mohl ze stránky zkopírovat jen viditelný text a data trati by se ztratila.

## Použití

1. Podrž prst na odkazu od inženýra a dej **Sdílet → Debrief**.
2. Napoprvé povol zkratce přístup k té stránce.
3. V appce **New event → Paste** a povol vložení.
4. Zkontroluj závod, trať a jezdce a klepni na **Save event**.

## Když to nejde

- Appka napíše **Not loaded**: otevři odkaz v Safari, **Sdílet → Uložit do Souborů** a v appce použij **Open the page saved from the link**. Soubor musí být `.html`, ne PDF ani webarchiv.
- Nebo si od inženýra nech poslat přímo soubor `.trackdef.json`.
