# Rollenroutes

Rijd je eigen GPX-routes op je smart trainer, vanaf je iPhone, iPad, Android-toestel of computer.

- GPX-routes laden, bekijken op de kaart (ingekleurd per helling) met hoogteprofiel
- Routes inkorten of een stuk eruit knippen, en opnieuw downloaden als GPX
- Verbinden met **Tacx Neo / Flux / Flow Smart**, **Wahoo KICKR / KICKR Core / Snap**, **Elite Direto / Suito / Justo** (Bluetooth FTMS, met Tacx FE-C als reserve) en een Bluetooth-hartslagband
- De trainer volgt de helling van de route; je virtuele snelheid wordt berekend uit je vermogen, gewicht en helling
- Moeilijkheid instelbaar (zoals "trainer difficulty" in andere apps)
- Je rit opslaan als TCX-bestand voor Strava, Garmin Connect, intervals.icu …
- Gedeelde routes voor je vrienden via een Google Drive-map (of de map `routes/` op GitHub)
- Simulator om alles te proberen zonder trainer

Alles is gratis: geen account, geen server, geen App Store.

---

## 1. Online zetten met GitHub Pages (eenmalig, ±10 minuten)

1. Maak een gratis account op **github.com**.
2. Klik rechtsboven op **+** → **New repository**.
   - Naam: `rollenroutes`
   - Kies **Public** (GitHub Pages is gratis voor publieke repositories)
   - Klik **Create repository**.
3. Klik op **uploading an existing file** en sleep **de inhoud** van deze map erin
   (`index.html`, `manifest.webmanifest`, `README.md` en de mappen `css`, `js`, `lib`, `icons`, `routes`).
   Tip: sleep de mappen mee, GitHub behoudt dan de mapstructuur.
   Klik onderaan op **Commit changes**.
4. Ga naar **Settings** → **Pages**.
   Bij *Branch* kies je **main** en **/ (root)** → **Save**.
5. Na een minuut staat je app op:
   **`https://JOUWNAAM.github.io/rollenroutes/`**

Die link deel je met je vrienden.

## 2. Gebruiken op iPhone of iPad

Safari en Chrome op iPhone/iPad laten geen Bluetooth-verbinding met een trainer toe. Daarom:

1. Installeer de gratis app **Bluefy – Web BLE Browser** uit de App Store.
2. Open je link (`https://JOUWNAAM.github.io/rollenroutes/`) in Bluefy.
3. Tik op **Trainer verbinden** → **Trainer zoeken** en kies je trainer.
4. Kies een route en tik op **Start rit**.

Op **Android** gebruik je gewoon **Chrome**. Via het menu → *Toevoegen aan startscherm* krijg je een app-icoon.

## 3. Voor je eerste rit

- **Sluit andere apps** die met je trainer verbinden (Tacx Training, Wahoo, Zwift, Garmin): een trainer kan maar met één app tegelijk praten.
- **Update de firmware** van je trainer via de app van de fabrikant (Tacx Utility, Wahoo, My E-Training). Oudere firmware spreekt soms nog geen FTMS.
- Vul bij **Instellingen** je gewicht en dat van je fiets in. Die bepalen je virtuele snelheid bergop.
- **Moeilijkheid 50%** (standaard): een helling van 10% voelt als 5%. Zet hoger voor meer realisme.

### Werkt de verbinding niet?

- Zet bij **Instellingen → Protocol** eens **Tacx FE-C** (voor Tacx) of **FTMS** in plaats van *Automatisch*, en verbind opnieuw.
- Zie je je trainer niet in de lijst? Trap even, zodat hij wakker wordt, en zorg dat er geen andere app mee verbonden is.
- Probeer eerst de **Simulator** om te zien of de rest werkt.

## 4. Routes delen met vrienden via Google Drive

Je maakt één gedeelde Drive-map. Iedereen die de app opent, ziet de GPX-bestanden uit die map onder **Gedeelde routes**. Je vrienden zetten er zelf routes in met de gewone Google Drive-app.

### 4a. De gedeelde map maken (2 minuten)

1. Open **drive.google.com** en maak een nieuwe map, bijvoorbeeld `Rollenroutes`.
2. Klik met de rechtermuisknop op de map → **Delen**.
   - Bij **Algemene toegang** kies je **Iedereen met de link** → rol **Kijker**. (Zo kan de app de routes lezen.)
   - Voeg je vrienden toe met hun e-mailadres als **Bewerker**, zodat zij ook routes kunnen toevoegen.
3. Klik op **Link kopiëren**. Bewaar die link even.

### 4b. Een Google API-sleutel maken (eenmalig, ±10 minuten, gratis)

De app heeft een sleutel nodig om de inhoud van de map te mogen opvragen. Je hoeft geen betaalgegevens in te vullen.

1. Ga naar **console.cloud.google.com** en log in met je Google-account.
2. Bovenaan: **Project selecteren** → **Nieuw project** → naam `Rollenroutes` → **Maken**. Zorg dat dit project geselecteerd is.
3. Menu ☰ → **API's en services** → **Bibliotheek**. Zoek **Google Drive API** en klik **Inschakelen**.
4. Menu ☰ → **API's en services** → **Inloggegevens** → **+ Inloggegevens maken** → **API-sleutel**. Kopieer de sleutel.
5. Klik op de nieuwe sleutel om ze te **beperken** (belangrijk):
   - **Applicatiebeperkingen** → **Websites** → voeg toe: `https://JOUWNAAM.github.io/*`
   - **API-beperkingen** → **Sleutel beperken** → vink alleen **Google Drive API** aan.
   - **Opslaan**. (Het kan tot 5 minuten duren voor de sleutel werkt.)

### 4c. Beide in de app zetten

1. Open op GitHub het bestand **js/config.js** en klik op het potloodje (bewerken).
2. Vul in:
   ```js
   window.RR.config = {
     driveFolder: 'https://drive.google.com/drive/folders/1AbC...',   // je link uit stap 4a
     googleApiKey: 'AIza...'                                         // je sleutel uit stap 4b
   };
   ```
3. **Commit changes**. Na een minuut toont de app je Drive-routes, en een knop **Open de gedeelde map in Google Drive**.

### Routes toevoegen

- **Op je computer**: sleep GPX-bestanden in de Drive-map.
- **Op iPhone/iPad**: open de GPX (bijvoorbeeld uit een mail of uit Komoot/Strava) → deelknop → **Drive** → kies de map `Rollenroutes`.
- **Een route die je in de app hebt ingekort**: tik op **Download GPX** → in het deelmenu kies je **Drive** → map `Rollenroutes`.
- In de app tik je op **Vernieuwen**. Wordt een bestand in Drive later vervangen door een nieuwe versie, dan toont de app **nieuwe versie**: tik erop om ze bij te werken.

> **Is de sleutel geheim?** Hij staat zichtbaar in de code, maar door de beperkingen uit stap 5 werkt hij alleen vanaf jouw github.io-adres en alleen om openbaar gedeelde Drive-bestanden te lezen. Niemand kan er iets mee wijzigen of je andere bestanden mee zien.

### Wil je zonder Google Drive werken?

Laat `js/config.js` leeg en zet GPX-bestanden in de map **routes/** van je GitHub-repository (**Add file → Upload files**). Die verschijnen dan ook onder Gedeelde routes. Met `routes/index.json` kun je ze een mooiere naam geven:

```json
[{"file": "kwaremont.gpx", "name": "Kwaremont + Paterberg"}]
```

## 5. Je rit naar Strava

Na de rit tik je op **Opslaan voor Strava / Garmin (TCX)**.
- Op iPhone/iPad opent het deelmenu: kies **Bewaar in Bestanden**.
- Upload het bestand op **strava.com → Upload activiteit → Bestand** en zet het type op **Virtuele rit**.

Valt de app onverwacht uit? De rit wordt elke 30 seconden bewaard: onder **Laatste rit** kun je hem nog opslaan.

---

## Hoe het werkt (voor wie wil verder bouwen)

| Bestand | Inhoud |
|---|---|
| `js/config.js` | Link naar de gedeelde Drive-map en de Google API-sleutel |
| `js/geo.js` | GPX inlezen, afstand/hoogte/helling berekenen, GPX- en TCX-export |
| `js/trainer.js` | Bluetooth: FTMS (0x1826), Tacx FE-C over BLE, hartslag (0x180D), simulator |
| `js/app.js` | Routelijst, kaart (Leaflet), hoogteprofiel, inkorten/knippen, gedeelde routes (Drive + GitHub) |
| `js/ride.js` | Ritmodus: natuurkundig model, helling naar de trainer, dashboard, opslaan |

- **Naar de trainer**: FTMS-opdracht *Set Indoor Bike Simulation Parameters* (0x11) met helling, rolweerstand (0,004) en windweerstand; bij Tacx FE-C pagina 51 (helling) en pagina 55 (gewicht).
- **Van de trainer**: vermogen, cadans en snelheid uit *Indoor Bike Data* (0x2AD2) of FE-C-pagina's 16 en 25.
- **Virtuele snelheid**: vermogen = (zwaartekracht + rolweerstand + luchtweerstand) × snelheid, met CdA 0,32 m².
- De helling wordt maximaal 1× per seconde gestuurd en enkel als ze minstens 0,2% verandert.

Kaart: © OpenStreetMap-bijdragers, CARTO, Esri, OpenTopoMap. Kaartbibliotheek: Leaflet (BSD-2-licentie, `lib/leaflet/LICENSE`).
