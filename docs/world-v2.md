# Velo World v2: integratie, metingen en iPad-proef

Status: **alleen op de testtak `nieuw-ontwerp`**, niet live. De oude wereld (`js/world.js`) staat er nog volledig naast.

## Wat er veranderd is

| Bestand | Waarom |
|---|---|
| `js/world2.js` | Nieuwe wereld met hetzelfde contract als `js/world.js`: `createWorld(canvas, route, opts)` → `update / resize / setCamera / dispose / info`. Extra (optioneel): `setQuality`, `settle`, `refreshShadow`. Bevat de afstelbare parameters (`PROFILES`, `P`) bovenaan. |
| `js/world/materials.js`, `assets.js`, `landmarks.js`, `rider.js`, `arches.js` | Bouwstenen uit de Quality Lab, ongewijzigd overgenomen. |
| `js/world/route.js` | Middenlijn van de GPX-route (om de 4 m, echte hoogtes, schaal `VS = 1`), ruimtelijke index, en herkenning van stukken die over een eerder deel van de route lopen (ronde 2, heen-en-terug). Die worden niet dubbel getekend. |
| `js/world/terrain.js` | Hoogte als zuivere functie van (x, z) + route. Tegels van 256 m in 4 detailniveaus (4/8/16/32 m raster) met randen tegen kieren. Eén akkershader voor het hele terrein (weide, tarwe, ploeg, maïs, stoppels, koolzaad, bermgras, grasranden). |
| `js/world/road.js` | Asfalt (6,8 m) met slijtsporen en middenstreep in één materiaal, grindbermen, per stuk van 500 m. |
| `js/world/scatter.js` | Vaste plaatsing (zelfde route = zelfde wereld, geen `Math.random`): huizen, boerderijen met schuur, boomgaard en afsluiting, kapellen, populierenrijen, hagen, knotwilgen, kerktorens, molens, bosjes. Niets op of vlak naast een weg, ook niet bij andere delen van de route. |
| `js/ride3d.js` | Toont de wereld in het ritscherm (weergave **3D**). Tekent alleen als die weergave zichtbaar is. Ruimt alles op als de rit stopt. |
| `js/ride.js` | Weergave "3D" bij de routeweergaven (knop en bolletje, ook met swipen). `RR.rideState()` geeft de wereld de ritpositie. |
| `index.html`, `css/app.css`, `js/ui.js` | Schakelaar in Instellingen › Weergave: **3D-wereld** (Nieuw / Oud / Uit) en **3D-kwaliteit** (Automatisch / Licht / Gebalanceerd / Hoog). Deze instellingen gelden per toestel; ze worden niet gesynchroniseerd. |
| `world-test.html` | Testpagina: `?wereld=1|2&q=licht|gebalanceerd|hoog&route=heuvel|t10|t40|t150|heenterug&cam=achter|zij|hoog&still=1&hud=0`, meetfunctie `__bench`. |
| `tests/world/routes.js` | Synthetische testroutes, duidelijk als test gemarkeerd. Ze komen niet in de routebibliotheek. |

De wereld bepaalt nooit de rit zelf. Afstand, snelheid, helling, trainersturing, opname en TCX blijven in `ride.js`. Tussen twee ritberekeningen (om de 250 ms) trekt de wereld de positie alleen voor het beeld vloeiend door.

## Opbouw voor lange routes

- **Streaming:**
  - terreintegels tot ±1,1 km rond de camera;
  - wegstukken tot ±950 m;
  - bogen en borden vanaf 1,3 km vóór tot 150 m na de renner.
- **Tijdsbudget:**
  - bouwen gebeurt in stukjes van ±4 ms per frame;
  - een eenmalige piek bij een tegel met veel huizen ligt rond 10 ms.
- **Bomen:**
  - per soort, variant en onderdeel één `InstancedMesh`, opnieuw gevuld om de 8 m;
  - dichtbij gedetailleerd (Licht 48 m, Gebalanceerd 69 m, Hoog 100 m), met hysterese;
  - verder vereenvoudigd, en boven 360 m alleen de kruin.
- **Gebouwen:**
  - gebatcht per tegel en per materiaal;
  - ver weg een eenvoudig silhouet.
- **Begrensd:**
  - op de 150 km-route blijven geometrieën, texturen en JS-geheugen gelijk tijdens het rijden;
  - ze groeien niet met de routelengte.
- **Coördinaten:**
  - oorsprong in het midden van de route;
  - elke tegel en elk wegstuk heeft een eigen lokale oorsprong.

## Kwaliteitsstanden

| Stand | Max. DPR | Detailbomen | Schaduw | Gras/bloemen |
|---|---:|---:|---|---|
| Licht | 0,85 | 48 m | geen shadow map, contactschaduw onder bomen en renner | nee |
| Gebalanceerd | 1,0 | 69 m | één lokale shadow map 2048², ververst na 13 m (of als er nabij iets bijkomt) | ja |
| Hoog (test) | 1,5 | 100 m | shadow map elk frame, ook de renner | ja, verder vooruit |

**Automatisch** kiest Licht op iPhone/iPad en Gebalanceerd op een computer, zolang er geen iPad-meting is.

## Metingen

Gemeten op 1280×720, deviceScaleFactor 1, rijcamera "achter", in headless Chromium met **SwiftShader**: een software-renderer op de processor, zonder GPU.

- De rendertijden zijn alleen onderling te vergelijken. Ze zeggen **niets** over fps op de iPad.
- Driehoeken en draw calls zijn echte `renderer.info`-tellingen. De schaduwpass is apart geteld.
- De vaste punten per route staan in `bench.js` (3 à 4 punten per route).
- Per punt: 40 opwarmstappen, daarna 12 frames met `readPixels` als synchronisatie.

| Wereld | Route | Bouwtijd (ms) | Driehoeken hoofdpass | Draw calls | Schaduwpass bij verversen | Rendertijd mediaan / p95 (ms, SwiftShader) | Geometrieën / texturen | JS-heap (MB) |
|---|---|---:|---:|---:|---|---:|---:|---:|
| Oud (v1) | heuvel | 336 | 453–455k | 49–92 | – | 89 / 100 | 92 / 24 | 20 |
| Oud (v1) | t10 | 338 | 421–422k | 54–86 | – | 102 / 114 | 95 / 25 | 18 |
| Oud (v1) | t40 | 594 | 591–591k | 94–136 | – | 112 / 124 | 176 / 63 | 33 |
| Oud (v1) | t150 | 1143 | 1144–1144k | 113–214 | – | 123 / 153 | 343 / 141 | 55 |
| Licht | heuvel | 468 | 129–204k | 101–109 | – | 88 / 110 | 121 / 14 | 39 |
| Licht | t10 | 455 | 69–159k | 82–100 | – | 84 / 93 | 123 / 15 | 48 |
| Licht | t40 | 430 | 96–177k | 90–114 | – | 89 / 105 | 136 / 17 | 45 |
| Licht | t150 | 543 | 139–185k | 92–115 | – | 102 / 105 | 130 / 19 | 103 |
| Licht | heenterug | 447 | 89–147k | 95–121 | – | 86 / 100 | 142 / 21 | 55 |
| Gebalanceerd | heuvel | 504 | 192–264k | 109–114 | 12–24 calls, 43–95k | 164 / 203 | 126 / 14 | 58 |
| Gebalanceerd | t10 | 533 | 112–219k | 87–108 | 5–24 calls, 6–70k | 148 / 173 | 131 / 15 | 68 |
| Gebalanceerd | t40 | 457 | 150–228k | 92–127 | 16–25 calls, 25–28k | 166 / 170 | 147 / 17 | 53 |
| Gebalanceerd | t150 | 547 | 205–275k | 97–123 | 17–29 calls, 17–95k | 194 / 204 | 135 / 19 | 77 |
| Gebalanceerd | heenterug | 442 | 127–173k | 97–120 | 18–23 calls, 23–25k | 142 / 162 | 154 / 21 | 48 |
| Hoog | heuvel | 484 | 224–362k | 117–120 | 36–48 calls, 66–189k | 207 / 317 | 136 / 13 | 55 |
| Hoog | t10 | 666 | 124–290k | 88–120 | 25–45 calls, 18–128k | 174 / 240 | 145 / 14 | 58 |
| Hoog | t40 | 487 | 184–266k | 101–141 | 34–46 calls, 47–61k | 206 / 213 | 158 / 16 | 53 |
| Hoog | t150 | 627 | 240–375k | 105–129 | 38–47 calls, 30–185k | 267 / 346 | 141 / 18 | 63 |
| Hoog | heenterug | 494 | 157–186k | 107–129 | 36–47 calls, 35–44k | 175 / 180 | 163 / 20 | 43 |

Opmerkingen:

- **Rendertijd:**
  - de eerste versie van de akkershader was in SwiftShader 2,5× trager dan de oude wereld (247 ms tegen 89 ms op hetzelfde punt);
  - na vereenvoudiging (gewone `texture()`-lookups in plaats van `textureGrad`) is dat punt 81 ms;
  - Licht is nu even snel als de oude wereld;
  - Gebalanceerd kost ±1,7× zoveel: schaduw-map (zacht gefilterd), gras en bloemen, en volle resolutie (DPR 1 tegen 0,85);
  - Hoog kost ±2×.
- **Driehoeken:** de nieuwe wereld tekent 2 à 6× minder driehoeken dan de oude. De oude tekent altijd het hele terrein van de route (1,1 miljoen op 150 km).
- **Draw calls:**
  - de nieuwe wereld zit op ±90–130 (doel ChatGPT: 105–130);
  - de renner zelf is ±20 calls (zo ontworpen in de Quality Lab), de ghost nog eens zoveel.
- **Bouwtijd:**
  - de oude wereld groeit met de routelengte (1,1 s op 150 km);
  - de nieuwe blijft ±0,5–0,8 s, ongeacht de lengte.

### Niet gemeten / beperkingen

- **Geen echte GPU gemeten**, dus geen uitspraak over fps, warmte of batterij op de iPad. Dat moet de proef hieronder uitwijzen.
- Fill rate is op een echte GPU de grootste onbekende: de akkershader, de bladkaarten met alpha-test, en de schaduw in Gebalanceerd/Hoog.
- Bluetooth en de echte trainer zijn niet fysiek getest. De bestaande test met nagebootste FTMS-trainer (74 controles) en een nieuwe 3D-rittest met de simulator (26 controles, desktop en iPad-formaat) slagen.

## Screenshots (voor/na)

Zelfde GPX-punt en camera per rij (SwiftShader, 1280×720). Links oud (v1), midden Licht, rechts Gebalanceerd:

![vergelijking](world-v2/vergelijking.jpg)

| Punt | Oud | Licht | Gebalanceerd | Hoog |
|---|---|---|---|---|
| heuvel 2600 m | [oud](world-v2/oud-heuvel-2600.jpg) | [licht](world-v2/licht-heuvel-2600.jpg) | [gebal.](world-v2/gebalanceerd-heuvel-2600.jpg) | [hoog](world-v2/hoog-heuvel-2600.jpg) |
| klim 1 (boog) | [oud](world-v2/oud-klim1.jpg) | [licht](world-v2/licht-klim1.jpg) | [gebal.](world-v2/gebalanceerd-klim1.jpg) | |
| zijzicht 5600 m | [oud](world-v2/oud-zij.jpg) | [licht](world-v2/licht-zij.jpg) | [gebal.](world-v2/gebalanceerd-zij.jpg) | |
| 150 km, 60 km ver | [oud](world-v2/oud-150km-60000.jpg) | | [gebal.](world-v2/gebalanceerd-150km-60000.jpg) · [boven](world-v2/gebalanceerd-150km-boven.jpg) | |

Ghost-renner: [gebalanceerd-ghost](world-v2/gebalanceerd-ghost.jpg).

## iPad-proef (Bluefy)

1. Open de testversie en kies een bekende route van 30–50 km.
2. Instellingen › Weergave: **3D-wereld = Nieuw**, **3D-kwaliteit = Licht**. Voeg `?fps=1` toe aan het adres; dan staat linksonder een teller (fps · driehoeken · calls · stand).
3. Start de rit met de trainer en blijf op **3D**. Rijd 15–20 minuten.
   - Noteer de fps na 2, 10 en 20 minuten.
   - Noteer haperingen: bij bochten, dorpen, bogen, of om de ±13 m in Gebalanceerd.
   - Noteer of de iPad warm wordt en hoeveel batterij hij verbruikt.
4. Herhaal met **Gebalanceerd**.
5. Wissel één keer tijdens de rit van stand (dat moet zonder herstart gaan). Probeer ook de knop **Achter / Zijkant / Boven** en de swipe naar Kaart en terug.
6. Controleer na de rit of de TCX-export en de cijfers kloppen zoals vroeger.

**Beslissing:**

- Gebalanceerd stabiel boven ±30 fps (liefst rond 60) zonder terugkerende haperingen: dan wordt Gebalanceerd de standaard op iPad.
- Anders blijft Licht de standaard.
- Hapert Gebalanceerd alleen bij het verversen van de schaduw: probeer `shadowMap: 1024` en `shadowRefresh: 20` in `js/world2.js` (`P`).

## Terugschakelen (rollback)

- **Per toestel, zonder code:** Instellingen › Weergave › 3D-wereld = **Oud** of **Uit**.
- **Voor iedereen:** zet in `js/ui.js` de standaard `world3d: 'v2'` op `'v1'` of `'uit'`.
- **Volledig:**
  - verwijder `js/world2.js`, `js/world/`, `js/ride3d.js` en de 3D-regels in `index.html`, `css/app.css`, `js/ride.js` en `js/ui.js`;
  - de oude `js/world.js` wordt pas verwijderd na jouw akkoord.

## Open punten

- **Beeldhoek op gsm** (feedback na de gsm-rit, december 2026): staand voelt het
  uitzicht versmald, liggend verbreed. Oorzaak: de camera heeft een vaste
  verticale beeldhoek van 58° (`js/world2.js`, `PerspectiveCamera(58, …)`), dus
  de horizontale beeldhoek volgt de schermverhouding. Mogelijke aanpak: de
  verticale beeldhoek laten meeschalen zodat de horizontale beeldhoek binnen
  een vaste band blijft (staand ruimer, liggend krapper). Nog niet beslist;
  eerst overleggen.
