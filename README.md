# Rollenroutes

Rijd je eigen GPX-routes en gestructureerde trainingen op je smart trainer, vanaf je iPhone, iPad, Android-toestel of computer.

**Routes**
- GPX-routes laden, bekijken op de kaart (donker, topografisch of satelliet) met een hoogteprofiel ingekleurd per helling
- Routestudio: een stuk selecteren op het profiel of de kaart, inkorten, eruit knippen, dupliceren, omdraaien of als ronde herhalen, met ongedaan maken en opnieuw
- Hoogtedata worden automatisch opgekuist (uitschieters weg, afgevlakt); de ruwe hoogte kan je nog tonen
- Beklimmingen, geschatte rijtijd en moeilijkheidsgraad per route
- Gedeelde map in **Google Drive**: iedereen ziet dezelfde routes, submappen worden collecties

**Workouts**
- 12 kant-en-klare trainingen (duur, sweet spot, drempel, VO2max, cadans, hellingrepetities)
- Workoutstudio om zelf blokken, herhalingen en cadansdoelen samen te stellen
- Trainer in **ERG-modus** (vast vermogen) of op helling; import en export van **.zwo** (Zwift-formaat)

**Rijden**
- Verbinden met **Tacx Neo / Flux / Flow Smart**, **Wahoo KICKR / KICKR Core / Snap**, **Elite Direto / Suito / Justo** (Bluetooth FTMS, met Tacx FE-C als reserve) en een Bluetooth-hartslagband
- Vrij rijden op vast vermogen of vaste helling
- Je rit opslaan als TCX-bestand voor Strava, Garmin Connect, intervals.icu …; een rit die onderbroken werd, kan je nadien nog opslaan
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
   (`index.html`, `manifest.webmanifest`, `README.md` en de mappen `css`, `js`, `lib`, `icons`, `fonts`).
   Tip: sleep de mappen mee, GitHub behoudt dan de mapstructuur.
   Klik onderaan op **Commit changes**.
4. Ga naar **Settings** → **Pages**.
   Bij *Branch* kies je **main** en **/ (root)** → **Save**.
5. Na een minuut staat je app op:
   **`https://JOUWNAAM.github.io/rollenroutes/`**

Die link deel je met je vrienden. (Deze versie staat op **https://sennecuypers.github.io/IndoorTraining/**.)

## 2. Gebruiken op iPhone of iPad

Safari en Chrome op iPhone/iPad laten geen Bluetooth-verbinding met een trainer toe. Daarom:

1. Installeer de gratis app **Bluefy – Web BLE Browser** uit de App Store.
2. Open je link (`https://JOUWNAAM.github.io/rollenroutes/`) in Bluefy.
3. Tik rechtsboven op **Geen trainer** → **Trainer zoeken** en kies je trainer.
4. Kies een route en tik op **Rijden**, of kies een workout en tik op **Starten**.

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

Je maakt één gedeelde Drive-map. Iedereen die de app opent, ziet de GPX-bestanden uit die map in de routebibliotheek. Submappen (bijvoorbeeld `België`, `Frankrijk`) worden collecties. `.zwo`-bestanden in de map verschijnen als gedeelde workouts. Je vrienden zetten er zelf routes in met de gewone Google Drive-app.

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

**Eenvoudigst (per toestel):** open de app → **Instellingen** (tandwiel) → **Bibliotheek**, plak de link van de map en de API-sleutel. De routes verschijnen meteen.

**Voor iedereen tegelijk:** open op GitHub het bestand **js/config.js**, klik op het potloodje en vul in:

```js
window.RR.config = {
  driveFolder: 'https://drive.google.com/drive/folders/1AbC...',   // je link uit stap 4a
  googleApiKey: 'AIza...'                                         // je sleutel uit stap 4b
};
```

Na **Commit changes** ziet iedereen die de app opent de gedeelde map, zonder iets in te stellen.

### Routes toevoegen

- **Op je computer**: sleep GPX-bestanden in de Drive-map.
- **Op iPhone/iPad**: open de GPX (bijvoorbeeld uit een mail of uit Komoot/Strava) → deelknop → **Drive** → kies de map `Rollenroutes`.
- **Een route die je in de app hebt ingekort**: tik op **Download GPX** → in het deelmenu kies je **Drive** → map `Rollenroutes`.
- In de app tik je op **Vernieuwen**. Wordt een bestand in Drive later vervangen door een nieuwe versie, dan toont de app **nieuwe versie**: tik erop om ze bij te werken.

> **Is de sleutel geheim?** Hij staat zichtbaar in de code, maar door de beperkingen uit stap 5 werkt hij alleen vanaf jouw github.io-adres en alleen om openbaar gedeelde Drive-bestanden te lezen. Niemand kan er iets mee wijzigen of je andere bestanden mee zien.

### Cache

De app bewaart de routes uit Drive op je toestel, zodat ze ook werken met een slechte verbinding. Via **Instellingen → Bibliotheek → Cache wissen** lees je alles opnieuw in.

## 5. Workouts

- Kies een workout onder **Workouts** en tik op **Starten**. De trainer zet zelf het juiste vermogen (ERG). Met **−/+** maak je de hele training lichter of zwaarder.
- **Nieuwe workout** of **Bewerken** opent de workoutstudio: voeg blokken toe (opwarmen, constant, herstel, oplopend, helling, vrij), sleep aan de rechterrand van een blok om de duur te wijzigen, of groepeer blokken in een herhaling.
- Workouts uit Zwift of andere apps importeer je als **.zwo**-bestand; je eigen workouts exporteer je ook zo.
- Je FTP vul je in bij **Instellingen → Renner**. Alle vermogens worden daaruit berekend.

## 6. Je rit naar Strava

Na de rit tik je op **Exporteer activiteit als TCX**.
- Op iPhone/iPad opent het deelmenu: kies **Bewaar in Bestanden**.
- Upload het bestand op **strava.com → Upload activiteit → Bestand** en zet het type op **Virtuele rit**.

Valt de app onverwacht uit? De rit wordt elke 15 seconden bewaard: bovenaan de routebibliotheek verschijnt dan een melding waarmee je hem nog kan opslaan.

---

## Hoe het werkt (voor wie wil verder bouwen)

| Bestand | Inhoud |
|---|---|
| `js/config.js` | Standaardlink naar de gedeelde Drive-map en de Google API-sleutel (mag leeg blijven) |
| `js/geo.js` | GPX inlezen, hoogte opkuisen, helling, beklimmingen, rijtijdschatting, bewerkingen, GPX- en TCX-export |
| `js/store.js` | Opslag op het toestel (IndexedDB) |
| `js/trainer.js` | Bluetooth: FTMS (0x1826), Tacx FE-C over BLE, hartslag (0x180D), simulator; helling- en ERG-modus |
| `js/workout.js` | Workoutmodel, ingebouwde workouts, .zwo-import/-export |
| `js/drive.js` | De gedeelde Google Drive-map lezen (met submappen) |
| `js/ui.js` | Navigatie, instellingen, dialogen |
| `js/routes.js` | Routebibliotheek en routestudio (kaart, profiel, bewerken) |
| `js/workouts.js` | Workoutbibliotheek en workoutstudio |
| `js/ride.js` | Rijden: natuurkundig model, helling/vermogen naar de trainer, dashboard, opslaan |

Meer achtergrond (ontwerpkeuzes, wat nog niet getest is, volgende stappen) staat in `PROJECT_UPGRADE.md`.

- **Naar de trainer**: FTMS-opdracht *Set Indoor Bike Simulation Parameters* (0x11) met helling, rolweerstand (0,004) en windweerstand; bij Tacx FE-C pagina 51 (helling) en pagina 55 (gewicht).
- **Van de trainer**: vermogen, cadans en snelheid uit *Indoor Bike Data* (0x2AD2) of FE-C-pagina's 16 en 25.
- **Virtuele snelheid**: vermogen = (zwaartekracht + rolweerstand + luchtweerstand) × snelheid, met CdA 0,32 m².
- **ERG**: FTMS *Set Target Power* (0x05) of FE-C pagina 49.
- De helling wordt maximaal 1× per seconde gestuurd en enkel als ze minstens 0,2% verandert; overgangen worden geleidelijk gemaakt.

Kaart: © OpenStreetMap-bijdragers, CARTO, Esri, OpenTopoMap. Kaartbibliotheek: Leaflet (BSD-2-licentie, `lib/leaflet/LICENSE`). Lettertypes: Manrope en Geist Mono (SIL Open Font License, `fonts/`).
