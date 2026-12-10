# Rollenroutes – upgrade "Endurance Studio"

Werkdocument bij de grote vernieuwing op de branch `nieuw-ontwerp`. De live versie (branch `main`, GitHub Pages) blijft ongewijzigd tot deze branch expliciet goedgekeurd en samengevoegd wordt.

## 1. Vertrekpunt (audit van de vorige versie)

- Eén pagina met routelijst, kaart, profiel, inkorten/knippen en ritmodus in één bestand (`js/app.js`).
- Werkte: GPX laden, inkorten, knippen, FTMS + Tacx FE-C, hartslag, simulator, TCX-export, gedeelde routes via Drive (alleen hoofdmap) of de map `routes/` op GitHub.
- Zwaktes: oogde als een prototype, opslag in `localStorage` (kleine limiet), geen ERG/workouts, geen ongedaan maken, hoogtedata niet opgekuist, geen herstel na een crash.

## 2. Ontwerpkeuzes

| Onderwerp | Keuze | Waarom |
|---|---|---|
| Stijl | Donker, rustig "endurance studio"-palet (#101513, #19221D, #222D26, #F0F0E7, #91A398, accent #C5E4B4), Manrope + Geist Mono, lokaal meegeleverd | Leesbaar op afstand op de fiets, geen externe lettertypediensten |
| Navigatie | Routes · Workouts · Vrij rijden; onderaan op telefoon | Drie duidelijke manieren om te rijden |
| Opbouw | Vanilla JS zonder buildstap, opgesplitst in modules | Blijft werken op GitHub Pages en in Bluefy, niets te installeren |
| Opslag | IndexedDB (routes, workouts, Drive-cache, laatste rit); instellingen in localStorage | Ruim genoeg voor veel GPX'en; oude gegevens worden één keer overgezet |
| Gedeelde map | Google Drive-map "iedereen met de link kan bekijken" + API-sleutel, geen inloggen | Gratis, werkt in Bluefy, geen Google-verificatie nodig. Toevoegen gebeurt in de Drive-app |
| Inloggen met Google (OAuth) | Niet gedaan | Vraagt verificatie van de app bij Google (gevoelige scope), waarschuwingsscherm, max. 100 testgebruikers, en pop-ups werken slecht in Bluefy |
| 3D-terrein | Niet gedaan | Zware kaartdiensten (meestal betalend/sleutel), traag op oudere iPads. Optionele latere stap |
| Aparte vermogens-/cadanssensoren, kalibratie | Niet gedaan | De ondersteunde trainers meten dat zelf |

## 3. Architectuur

```
index.html          alle schermen + SVG-iconen
css/app.css         ontwerpsysteem (tokens, componenten, responsive)
js/config.js        standaard Drive-map + API-sleutel (mag leeg)
js/geo.js           GPX, hoogte opkuisen, helling, beklimmingen, schatting, bewerkingen, GPX/TCX
js/store.js         IndexedDB (RR.db)
js/trainer.js       Bluetooth FTMS / FE-C / hartslag, simulator, helling- en ERG-modus
js/workout.js       workoutmodel, ingebouwde workouts, .zwo
js/drive.js         Drive-map lezen (recursief, max. 3 niveaus)
js/ui.js            router (#routes, #route/…, #workouts, #workout/…, #free), instellingen, dialogen
js/routes.js        routebibliotheek + routestudio
js/workouts.js      workoutbibliotheek + workoutstudio
js/ride.js          rijden (route / workout / vrij), dashboard, opslaan, herstel
```

## 4. Wat er gedaan is

**Fase 1 – Ontwerp en basis**
- Nieuw ontwerpsysteem, nieuwe navigatie, responsive voor telefoon (staand/liggend), iPad en computer.
- IndexedDB met automatische overname van de oude routes.

**Fase 2 – Routes**
- Bibliotheek met uitgelichte route, zoeken, collecties (Mijn routes, Gedeeld, favorieten, Drive-submappen), sorteren, raster/lijst.
- Routestudio: selectie via profiel (sleepbare grepen), kaart of km-velden; behouden, wegknippen, dupliceren, omdraaien, ronde herhalen, ongedaan maken/opnieuw, origineel herstellen, bewaren als eigen route, GPX-export.
- Hoogte: ontbrekende waarden aangevuld, uitschieters verwijderd, afgevlakt; ruwe hoogte optioneel zichtbaar.
- Beklimmingen, geschatte tijd (70% FTP), moeilijkheid (vlak → bergachtig).
- Drive: submappen als collecties, cache per bestand, laatst bekende lijst offline beschikbaar, "nieuwe versie"-detectie, cache wissen.

**Fase 3 – Workouts**
- 12 ingebouwde workouts, workoutstudio (blokken, herhalingen, cadansdoel, helling- en vrije blokken, slepen om duur te wijzigen).
- ERG via FTMS (0x05) en FE-C pagina 49; intensiteit ±5%.
- Import/export .zwo, import .json; gedeelde workouts uit de Drive-map.

**Fase 4 – Rijden**
- Eén ritscherm voor route, workout en vrij rijden: kaart/satelliet/profiel/cijfers, vermogenszones, doel-terugkoppeling, intervalmeldingen met piepjes, beklimmingsmeldingen.
- Moeilijkheid, max. helling, afdalingen vlak, geleidelijke overgangen.
- Automatisch opnieuw verbinden; rit elke 15 s bewaard, herstelmelding na een crash.
- TCX met rondes per interval; zonder GPS bij workouts/vrij rijden.

## 5. Externe configuratie

- **Google Drive-map**: delen als "Iedereen met de link – Kijker"; vrienden als Bewerker toevoegen.
- **API-sleutel**: Google Cloud Console → Drive API inschakelen → API-sleutel, beperkt tot `https://sennecuypers.github.io/*` en alleen Drive API. Kosteloos (gratis quotum ruim voldoende).
- Invullen in de app (Instellingen → Bibliotheek) of voor iedereen in `js/config.js`.
- Geen geheimen in de repository: de API-sleutel is publiek van aard en wordt beperkt door de restricties hierboven.

## 6. Tests

Automatisch getest in Chromium (Playwright) met een nagebootste trainer (FTMS en FE-C) en een nagebootste Drive-API:
bibliotheek, studio (selecteren, knippen met gat-waarschuwing, omdraaien, herhalen, ongedaan maken, bewaren, herladen, GPX-export en opnieuw import), routerit (helling naar trainer, verbinding verbreken en herstellen, moeilijkheid, pauze, TCX met GPS), workoutstudio en ERG-rit (doelvermogen, volgende interval, intensiteit, TCX met rondes), vrij rijden, herstelmelding, FE-C pagina 49, Drive-submappen en .zwo, schermen van iPhone en iPad zonder overloop, geen JavaScript-fouten.

**Nog niet getest (vraagt echte hardware/omgeving):**
- Echte Tacx Neo, Wahoo KICKR Core en Elite trainers (vooral ERG-reactie en FE-C).
- Bluefy op iPhone/iPad.
- Echte kaarttegels en een echte Drive-map met API-sleutel.
- Upload van de TCX naar Strava/Garmin.

## 7. Bekende beperkingen

- Drive is alleen-lezen vanuit de app: routes toevoegen gebeurt in de Google Drive-app.
- Herhalingen in workouts zijn één niveau diep.
- Kaarttegels hebben internet nodig; de rest werkt met de laatst bewaarde gegevens.
- Gegevens staan per browser/toestel; download belangrijke routes als GPX.

## 8. Mogelijke volgende stappen

1. Testen op echte trainers en in Bluefy; ERG-gedrag bijstellen.
2. Eventueel 3D-terrein als optionele weergave.
3. Rechtstreekse upload naar Strava (vraagt een kleine server of OAuth – pas na overleg).
