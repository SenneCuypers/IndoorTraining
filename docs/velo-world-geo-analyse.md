# Velo World – geografisch realistische wereld: kritische analyse

Status: analyse, geen code. Basis: het voorstel "Velo World – geografisch realistische virtuele fietswereld" en de huidige codebase (branch `nieuw-ontwerp`, World v2 live sinds 13/12).

Legende bij feiten over databronnen: **(zeker)** gekend en stabiel, **(na te gaan)** waarschijnlijk juist maar vóór gebruik te controleren.

---

## Kort antwoord

1. **Het doel is haalbaar voor Vlaanderen.** De Vlaamse open data zijn uitzonderlijk goed: gebouwcontouren, wegoppervlakken en een hoogtemodel van 1 m. Geografisch herkenbaar maken is dus niet het moeilijke deel.
2. **Het moeilijke deel is grafisch realisme op een iPad in een browser.** "Moderne videogame" is daar niet haalbaar. Wel haalbaar: een verzorgde, herkenbare, rustige wereld op 30 fps, met een fijne zone rond de weg en een eenvoudige zone verder weg.
3. **Behoud Three.js en bouw verder op World v2.** De streaming, LOD, instancing, kwaliteitsstanden en ritintegratie die al bestaan, zijn precies wat dit voorstel nodig heeft. Wat ontbreekt, is een tweede invoer: *echte geodata* in plaats van procedurele ruis.
4. **Begin met minder modules en minder techniek dan voorgesteld.**
   - Er is geen backend nodig.
   - Er is nog geen eigen Blender-pipeline nodig.
   - Er is geen tegelopslag voor heel Vlaanderen nodig.
   - Er is geen bibliotheek van 100 assets nodig.

   Begin met één offline Python-script dat voor één route een corridor van tegels maakt. Die tegels publiceer je als statische bestanden en geef je weer met de bestaande motor.
5. **De eerste test is "Fase G1".** Neem 1 à 2 km van een route die je goed kent en reconstrueer die met:
   - echt terrein uit DHMV;
   - echte wegvlakken uit GRB;
   - geëxtrudeerde gebouwen met zadeldaken;
   - bomen op basis van de Groenkaart.

   Dat alles in de bestaande testpagina, met meting op je iPad. Geschatte omvang: één tot twee werksessies.

---

## 1. Wat bestaat er al? (vraag 1 en 2)

| Voorstel | Bestaat al | Waar | Herbruikbaar? |
|---|---|---|---|
| Ride Engine (trainer, vermogen, ERG, registratie) | ja | `js/trainer.js`, `js/ride.js`, `js/workout.js` | blijft ongewijzigd |
| GPX inlezen, afstand, hoogteprofiel, helling | ja | `js/geo.js` | ja; het trainingsprofiel blijft de bron voor de weerstand |
| Route → 3D-middellijn, herhaalde stukken (rondes, heen-en-terug) | ja | `js/world/route.js` | ja; wordt de basis voor de gematchte lijn |
| Terreintegels van 256 m met LOD (4/8/16/32 m) en skirts, streaming rond de renner | ja | `js/world/terrain.js`, `js/world2.js` | ja: dit is al de "Render Engine". Hoogte komt nu uit een functie en wordt straks uit een heightmap gelezen |
| Terreinshader met lagen (akker, gras, berm) per pixel | ja | `terrain.js` | ja: de landgebruikskaart vervangt de procedurele perceelkeuze |
| Weg als mesh langs de middellijn, met markering en grindberm | ja | `js/world/road.js` | deels: blijft de fallback; echte wegvlakken worden een nieuwe weglaag |
| Instancing van bomen, gras en bloemen met near/far/vfar-niveaus | ja | `js/world/scatter.js` | ja: posities komen straks uit tegeldata in plaats van een hash |
| Gebouwen | primitief | `js/world/assets.js`, `landmarks.js` | nee voor echte contouren; wel voor de fallback |
| Tijdgedeelde opbouw met een budget van 4 ms per beeld | ja | `world2.js` (jobs) | ja: tegels laden en ombouwen past hierin |
| Kwaliteitsstanden Licht/Gebalanceerd/Hoog, schaduwcache, automatische keuze op iOS | ja | `world2.js`, `ride3d.js` | ja |
| Meetpunt (fps, draw calls, driehoeken, geheugen, schaduwpass) | ja | `world-test.html` (`__bench`) | ja: dit is de kern van de "World Studio" |
| Schakelaar oud/nieuw/uit, ritintegratie, interpolatie alleen voor de weergave | ja | `js/ride3d.js`, `js/ui.js` | ja |
| Lokale opslag in de browser (IndexedDB) | ja | `js/store.js` | ja, voor de cache van tegels |
| Service worker / offline cache van bestanden | nee | – | nodig zodra er tegels en assets van meerdere MB zijn |
| glTF-lader, Draco, meshopt, KTX2 | nee | alleen `three.module.min.js` in `lib/three` | lokaal toe te voegen uit Three.js r171 `examples/jsm` (zelfde licentie) |
| Echte geodata (GRB, DHMV, OSM) | nee | – | nieuw |
| Map matching | nee | – | nieuw |

**Conclusie:** van de zeven voorgestelde modules zijn er twee al grotendeels gebouwd, de Render Engine en een eerste vorm van de World Studio. De World Generator bestaat in procedurele vorm. Wat echt nieuw is: Geo Engine, Tile Storage en een betere assetset.

---

## 2. Is Three.js nog de juiste keuze? (vraag 3)

**Ja, voorlopig wel.** Afweging:

| Optie | Voor | Tegen |
|---|---|---|
| **Three.js (WebGL2)**, nu | Werkt al; klein; geen build-stap; draait in Bluefy (WKWebView); instancing, LOD en KTX2 zijn beschikbaar | Geen ingebouwde terrein- of streamingmotor (die hebben we zelf al) |
| Three.js WebGPURenderer | Zelfde API; compute shaders; mogelijk sneller | WebGPU in iOS/WKWebView alleen op recente iOS-versies **(na te gaan voor jouw toestel)**; zonder WebGPU valt hij terug op WebGL2. Nu geen winst |
| Babylon.js | Meer ingebouwd (LOD, octree, node materials) | Herschrijven; groter; geen duidelijke winst voor deze use case |
| CesiumJS | Gemaakt voor geodata (3D Tiles, terrein) | Gericht op kaarten, niet op een gamelook; zwaar op iPad; kosten zodra je Cesium ion gebruikt |
| Unity/Unreal (web-export) | Mooie tools | Grote downloads, slecht op iOS-web; botst met "geen build, eigen site" |
| **Native iPad-app** (Swift + RealityKit/Metal, of Unity iOS) | 2–4× meer grafisch budget; Bluetooth direct, zonder Bluefy | Een tweede app; App Store; Mac nodig om te bouwen; een heel ander project |

**Wanneer Three.js de grens wordt:** als in Fase G1 blijkt dat de iPad in Licht geen 30 fps haalt met een *eenvoudige* echte wereld. Dan is het knelpunt de browser zelf, niet de bibliotheek, en is een native app het enige alternatief dat echt meer oplevert. Dat is een beslissing voor later, op basis van metingen.

---

## 3. Geografische reconstructie: haalbaar en hoe nauwkeurig? (vraag 4 en 5)

### Databronnen voor Vlaanderen

| Bron | Wat het geeft | Nauwkeurigheid | Bruikbaarheid |
|---|---|---|---|
| **GRB** (Grootschalig Referentiebestand) | Gebouwcontouren (Gbg), **wegbaan als vlakken** (Wbn), waterlopen, kunstwerken (bruggen), percelen | Opgemeten; ordegrootte dm **(zeker voor de orde, exacte waarde per laag na te gaan)** | Uitstekend. De wegbaanvlakken zijn de oplossing voor "echte wegcontouren" |
| **Wegenregister** | Middellijnen met eigenschappen: morfologie (o.a. rotonde, ventweg, fietspad), verharding, breedte, aantal rijstroken **(attributen na te gaan)** | Volgt het GRB | Voor de topologie: kruispunten, bochten, verharding (asfalt/beton/kasseien) |
| **DHMV II** (Digitaal Hoogtemodel Vlaanderen) | DTM (maaiveld) en DSM (met bomen en gebouwen), raster van 1 m, LiDAR 2013–2015 | Hoogte ± enkele cm tot ~10 cm op verharding | Uitstekend voor terrein, taluds en grachten. **Let op:** de data zijn ~10 jaar oud |
| **3D GRB** | Gebouwen met hoogte en (vereenvoudigde) dakvorm **(niveau van detail en dekking na te gaan)** | dm | Bespaart het zelf afleiden van daken uit LiDAR |
| **Groenkaart Vlaanderen** | Raster van ~1 m met hoge en lage vegetatie **(jaar en klassen na te gaan)** | m | Goed voor bomen, hagen en bosranden |
| **Orthofoto's** (zomer/winter, 25 cm of fijner) | Luchtfoto's | dm | Voor controle in de Studio. Ook als bron voor de "kleur van een akker". **Niet** als textuur op de grond dichtbij: dan wordt het wazig en zie je auto's en schaduwen |
| **OpenStreetMap** | Landgebruik (akker, weide, bos, tuin), fietspaden als aparte lijn, oppervlak, kruispunttypes, verlichting, hagen | Wisselend. In Vlaanderen komen veel gebouwen uit een GRB-import en zijn ze dus goed | Aanvulling waar GRB niets zegt (landgebruik, aparte fietspaden). Wereldwijd de enige bron |

### Wat realistisch is

- **Herkenbaarheid: hoog.** Met GRB-gebouwen, GRB-wegvlakken en het DHMV-terrein liggen huizen, bochten, bermen en taluds op de juiste plaats. Iemand die de route kent, zal ze herkennen.
- **Positie van de renner:** een GPX van een gsm of Garmin wijkt 3–10 m af. Zonder map matching rijd je dus soms in de berm of door een voortuin. **Map matching is verplicht, niet optioneel.**
- **Dakvormen:** voor de meeste Vlaamse woningen (rechthoek of L-vorm) geeft een zadeldak langs de lange as een goed resultaat. Complexe daken zijn beter uit 3D GRB te halen dan zelf te raden.
- **Hoogte:** het DHMV is veel beter dan de GPX-hoogte. Er ontstaat dan wel een spanning: de helling die je *ziet* (DHMV) wijkt af van de helling die je *voelt* (GPX-profiel). Zie §4.
- **Actualiteit:** het GRB is vrij actueel. Het DHMV en de Groenkaart lopen jaren achter. Nieuwe wijken of gekapte bossen kloppen dus niet altijd.
- **Wat niet te reconstrueren is:** boomsoort, gevelkleur, raamindeling, tuininrichting, verkeersborden. Die worden *geschat* en zo gemarkeerd, zoals het voorstel vraagt.

---

## 4. Wegen en fietspaden (vraag 6)

Voorgestelde aanpak in vier lagen. Elke laag werkt ook zonder de volgende.

1. **Map matching (offline, Python).**
   - Koppel de GPX aan het wegengraaf: het Wegenregister, plus OSM voor aparte fietspaden.
   - Gebruik een eenvoudig *Hidden Markov Model*: de kans dat een punt bij een weg hoort hangt af van de afstand; de overgangskans hangt af van de afstand langs de weg ten opzichte van de rechte lijn.
   - Een kant-en-klare tool (Valhalla/OSRM) kan ook, maar is zwaar om lokaal op te zetten. Een eigen HMM op een corridor van enkele km is een paar honderd regels.
   - **Aparte fietspaden:** die liggen vaak maar 2–5 m naast de rijbaan, dus binnen de GPS-fout. Afstand alleen beslist dat niet betrouwbaar. Oplossing:
     - geef een fietspad dat parallel loopt een lichte voorkeur, want het is een fietsroute;
     - kijk naar de *continuïteit*: wissel niet heen en weer;
     - laat de keuze in de Studio per stuk overschrijven: "dit stuk: fietspad / rijbaan".
   - Het resultaat is een *gematchte lijn* naast de originele GPX. **De GPX zelf wordt nooit gewijzigd.**
2. **Synchronisatie training ↔ beeld.**
   - De training blijft rekenen op de GPX-afstand `m`.
   - De weergave zet `m` om naar een positie op de gematchte lijn via herparametrisatie: de relatieve afstand wordt overgenomen, zodat ze altijd samen aankomen.
   - Dit past op de bestaande `update({m})`-interface.
3. **Wegvlakken.**
   - De GRB-wegbaanpolygonen worden getrianguleerd (offline) en krijgen hun hoogte uit het DHMV, licht afgevlakt in de rijrichting.
   - Het terrein wordt onder de weg licht aangepast, met een "uitsnijdingsmasker" in de heightmap. Zo prikt het gras niet door het asfalt.
   - Verharding (asfalt/beton/kasseien) komt uit het Wegenregister of OSM en bepaalt het materiaal.
4. **Markeringen en details.**
   - Middellijn en kantlijnen worden *afgeleid* uit breedte en type, als ze niet als data bestaan **(na te gaan of de GRB-weginrichting markeringen bevat)**.
   - Fietssuggestiestroken en de rode kleur van fietspaden komen uit OSM-tags.
   - Rotondes en kruispunten volgen automatisch uit de GRB-vlakken. Dat is het grote voordeel tegenover zelf "een lint" tekenen.

**Hoogte en helling.**
- Het trainingsprofiel blijft dat van de GPX.
- Het beeld gebruikt het DHMV.
- Het verschil wordt *gemeten* en getoond in de Studio. Bij een groot verschil (bv. > 3 % over 100 m) volgt een waarschuwing.
- Later kan een **optie** "gecorrigeerd profiel (DHMV)" komen, die de gebruiker zelf kiest. GPX-hoogtes van een gsm zijn vaak slechter dan het DHMV. Dat mag niet stilzwijgend gebeuren.

---

## 5. Assets en echte gebouwen (vraag 7)

**Kritiek op het voorstel:** een kant-en-klaar woningmodel past zelden op een echte contour. Een "mooi huis" op de verkeerde contour ziet er erger uit dan een eenvoudig huis op de juiste. Daarom:

- **Gebouwen zijn procedureel, op basis van de echte contour:**
  - muren = extrusie van de GRB-contour tot de hoogte uit 3D GRB, of een schatting uit het aantal bouwlagen;
  - dak = parametrisch: zadeldak langs de lange as, schilddak, of plat bij grote of industriële gebouwen; complexe vormen uit 3D GRB;
  - gevels = *tileable* PBR-materialen (Vlaamse baksteen, crepi, dakpannen, leien) uit ambientCG/Poly Haven, met een *trim sheet* voor ramen, deuren, dakgoten en plinten;
  - variatie (kleur van steen en dak, raamritme) is deterministisch, met de gebouw-ID als zaad.
- **Assets** (modellen) gebruik je voor wat geen contour heeft: bomen, hagen, struiken, gras, hekken, paaltjes, verkeersborden, brievenbussen, bankjes, haagkantoortjes.
- **De omvang van de bibliotheek in het voorstel is te groot om mee te starten.** Begin met ±12 stuks:
  - 4 bomen (eik, beuk, populier, wilg/knotwilg);
  - 2 hagen;
  - 2 grassen;
  - 4 straatobjecten;
  - 6 gevel- en dakmaterialen.

  Uitbreiden kan als de pipeline werkt.
- **Driehoeksbudget** (kritisch op het voorbeeld in het voorstel):
  - een boom van 6 000–12 000 driehoeken voor LOD0 is te veel op een iPad als er tientallen in beeld zijn;
  - realistisch is LOD0 2 000–4 000, LOD1 300–800, en verder een impostor (plat beeld vanuit 8 hoeken);
  - het echte knelpunt bij bladeren is **overdraw van transparante pixels**, niet het aantal driehoeken.

---

## 6. Permanente tegels (vraag 8)

**Eens met het principe:** één wereld, waar routes doorheen lopen. Een paar aanpassingen:

- **Tegelschema: het wereldwijde slippy-map-raster (Web Mercator) op zoom 17.**
  - Een tegel is ~190 × 190 m in Vlaanderen.
  - Dit schema is wereldwijd bruikbaar, standaard en eenvoudig te adresseren (`17/x/y`).
  - Binnen een tegel wordt alles opgeslagen in lokale meters ten opzichte van de hoek. Zo ontstaan geen problemen met float-precisie.
  - Een Belgisch stelsel (Lambert) zou eenvoudiger rekenen, maar maakt uitbreiding naar het buitenland lastiger.
  - Zoom 16 (~380 m) is een alternatief als blijkt dat er te veel bestanden zijn.
- **Inhoud per tegel**, gescheiden in lagen met elk een eigen versienummer:
  - `geo`: genormaliseerde data (contouren, lijnen, vlakken, hoogteraster) → verandert alleen bij nieuwe brondata;
  - `gen`: gegenereerde wereld (meshes van weg en gebouwen, instance-lijsten `[assetId, x, y, z, rot, schaal]`, landgebruikmasker) → verandert bij een nieuwe generatorversie;
  - assets staan **apart** en worden alleen bij ID aangeroepen. Een boom staat dus één keer op schijf, ook als hij 10 000 keer voorkomt.
- **Grootte (schatting):**
  - hoogteraster 2 m (96×96, uint16) + masker + gebouwen + weg + instances ≈ **50–150 kB per tegel** na compressie;
  - een corridor van 10 km × 400 m ≈ 120 tegels ≈ **6–18 MB**;
  - heel Vlaanderen ≈ 370 000 tegels ≈ **20–50 GB**: **niet** haalbaar op GitHub Pages (limiet ±1 GB per site). Dus: alleen corridors langs gebruikte routes genereren. Heel Vlaanderen op voorhand pas met betaalde of gratis-maar-beperkte objectopslag (bv. Cloudflare R2, met een gratis tier; **vraagt jouw akkoord**).
- **Twee detailniveaus in de ruimte.** Het voorstel zegt hier niets over, maar het is essentieel voor de iPad:
  - **corridor** (±150 m rond de route): alle details (gebouwen, wegvlakken, bomen als model);
  - **verte** (tot 2–5 km): laag terrein van 25 m, landgebruik als textuur, bomenranden als impostor-banden, geen gebouwen of alleen blokjes.

  Wat je vanop de fiets ziet, is 95 % corridor.

---

## 7. Lokaal, browser of backend? (vraag 9)

| Stap | Fase 1–3 | Later |
|---|---|---|
| Brondata ophalen (GRB, DHMV, OSM) | **Lokaal Python** (ontwikkelcomputer of deze cloudomgeving), gecachet per tegel | Idem, of een GitHub Action |
| Map matching, generatie van tegels | **Lokaal Python**, deterministisch | GitHub Action (gratis voor publieke repo's) die bij een nieuwe route draait en de tegels publiceert |
| Tegels hosten | **GitHub Pages** (statische bestanden), voor jouw routes | Objectopslag als het > 1 GB wordt |
| Tegels laden, omzetten naar GPU-buffers | **Browser**, in een **Web Worker**, zodat de trainer nooit hapert | Idem |
| Cache | **Browser**: service worker + Cache Storage / IndexedDB | Idem |
| Rijden zonder tegels (nieuwe route, geen data) | **Fallback naar de huidige procedurele World v2** | Idem |

**Een backend is voor de eerste bruikbare versie niet nodig.** In de browser zelf geodata ophalen en verwerken (Overpass, WFS-diensten) is een slecht idee:
- traag;
- afhankelijk van CORS en de gebruiksvoorwaarden van die diensten;
- zwaar op een iPad die tegelijk een trainer aanstuurt.

**De fallback is een kernbeslissing:** elke GPX blijft fietsbaar. De echte wereld is een *verbetering* waar data beschikbaar zijn, geen voorwaarde.

---

## 8. Downloads, bibliotheekgrootte en GPU-geheugen (vraag 10)

- **Assets:**
  - texturen van 512–1024 px in **KTX2** (wordt op de GPU ASTC/ETC, ±4–8× minder geheugen dan PNG);
  - meshes met **meshopt** of Draco;
  - streefdoel voor de eerste download van alle assets: **< 15 MB**, daarna gecachet.
- **GPU-geheugen:** streef naar < 300 MB in totaal. iOS sluit een tabblad of WKWebView zonder waarschuwing af bij te veel geheugen. Dat is het grootste stabiliteitsrisico voor ritten van meerdere uren. De bestaande meting (stabiele geometrie en heap op een route van 150 km) moet uitgebreid worden met textuurgeheugen.
- **Vrijgeven:** tegels achter de renner zijn al weggegooid in World v2. Hetzelfde patroon geldt voor tegeldata en texturen, met een vaste pool in plaats van steeds nieuwe buffers.
- **Content Security Policy:** de decoders voor KTX2, Draco en meshopt gebruiken **WebAssembly**. De huidige CSP (`script-src 'self'`) blokkeert dat. Er moet `'wasm-unsafe-eval'` bij. Dat is een kleine, bewuste beveiligingsafweging. Zonder WebAssembly moet je terugvallen op ongecomprimeerde texturen, die veel groter zijn.

---

## 9. Prestaties op iPhone/iPad (vraag 11)

Eerlijke verwachting, in WebGL via Bluefy:

| Toestel (indicatief) | Realistisch doel |
|---|---|
| iPad met M-chip / iPhone 14+ | 60 fps in Licht, 30–60 in Gebalanceerd met een echte corridor |
| iPad met A12–A14 | 30 fps in Licht; Gebalanceerd alleen met een lagere renderresolutie |
| Ouder | Licht op 30 fps met een kortere zichtafstand |

Aanbevelingen die verder gaan dan het voorstel:

- **Begrens standaard op 30 fps op mobiel**, met de optie voor 60. Rond een fiets die 8 m/s rijdt, oogt 30 fps vloeiend. Het halveert de warmte en de batterij, en dat is bij trainingen van 2 uur doorslaggevend.
- **Dynamische renderresolutie** (`pixelRatio` 1,0–1,5) op basis van gemeten frametijden. Dat is effectiever dan objecten weglaten.
- **Meet de warmte**: na 20 en 60 minuten, via de daling van de fps. Een getal in Safari zegt niets over minuut 45.
- **Hiërarchie:** BLE en training > beeld. Generatie gebeurt in een worker en er komt geen lange JavaScript-taak op de hoofdthread. Dat is al het principe van de tijdgedeelde jobs.

Zonder meting op jouw toestel zijn bovenstaande cijfers schattingen.

---

## 10. Licenties (vraag 12)

| Bron | Licentie | Gevolg |
|---|---|---|
| GRB, DHMV, Groenkaart, orthofoto's, Wegenregister | **Modellicentie Gratis Hergebruik** (Vlaanderen) **(zeker voor GRB/DHMV; per dataset bevestigen)** | Vrij te gebruiken, ook commercieel; **bronvermelding** verplicht |
| OpenStreetMap | **ODbL** | Bronvermelding "© OpenStreetMap-bijdragers". **Share-alike**: publiceer je een *afgeleide database* (onze tegels met OSM-gegevens) openbaar, dan moet die ook onder ODbL beschikbaar zijn. Gerenderde beelden ("produced work") vallen daar niet onder. Gevolg: houd OSM-afgeleide gegevens herkenbaar gescheiden in de tegels en documenteer dat |
| Overpass API / OSM-servers | Gebruiksvoorwaarden: geen zware of geautomatiseerde bevraging vanuit apps | Alleen offline en zuinig gebruiken, of een Geofabrik-extract van België (gratis download) |
| Poly Haven, ambientCG, Kenney, Quaternius | **CC0** | Vrij; toch bron registreren |
| Sketchfab en andere | Gemengd (CC-BY, CC-BY-NC, ...) | Alleen CC0/CC-BY; **geen NC of ND**, want dat blokkeert later elk commercieel gebruik |
| Google Maps/Earth, Apple, Bing, Mapbox-imagery | Verboden voor dit gebruik | **Niet gebruiken**, ook niet "om even te vergelijken" in de app |
| Three.js | MIT | Ok |
| GitHub Pages | Gebruiksvoorwaarden: niet bedoeld als commerciële SaaS; ±1 GB per site, ±100 GB verkeer per maand (zachte limieten) | Goed voor tests en persoonlijk gebruik; niet voor een publiek platform |

Elk asset en elke tegel krijgt metadata: bron, licentie, datum en status (gemeten / afgeleid / geschat).

---

## 11. Wat is te complex of onnodig? (vraag 13)

| Onderdeel uit het voorstel | Oordeel | Beter of eenvoudiger |
|---|---|---|
| 7 aparte modules vanaf de start | Te zwaar | Start met 3: **geo-pipeline (Python)**, **tegelformaat + lader**, **assetset**. De Render Engine en Studio bestaan al (World v2 en `world-test.html`) |
| Velo Asset Optimizer in Blender + Python | Te vroeg | **gltf-transform** (Node, gratis): vereenvoudigen, meshopt, KTX2, LOD in één commando. Blender alleen voor impostors en handwerk aan een paar modellen |
| Boom van 250 000 driehoeken als bron, fotogrammetrie | Onnodig | CC0-modellen van 5–30 k driehoeken zijn genoeg als bron |
| 100 assets | Te veel om mee te starten | ±12, uitbreiden als de pipeline staat |
| Regionale bibliotheken (Alpen, Spanje, ...) | Te vroeg | Wel voorzien in het formaat (`regio`-veld), niet bouwen |
| Daken en boomhoogtes uit ruwe LiDAR afleiden | Onnodig in Vlaanderen | 3D GRB en Groenkaart doen dit al. Het DSM–DTM-verschil kan eventueel de boomhoogte geven |
| Volledige regio's vooraf genereren | Niet haalbaar gratis | Corridors per route |
| PostGIS, Azure Functions, Blob Storage | Onnodig in deze fase | Python + bestanden; GitHub Action als "backend" |
| Orthofoto als grondtextuur | Afgeraden | Alleen in de Studio ter controle; eventueel voor de *gemiddelde kleur* van een perceel |
| Aparte World Studio-app | Onnodig | `world-test.html` uitbreiden met lagen aan/uit, orthofoto-overlay en een meetpaneel |
| "Grafisch realisme van een moderne videogame" | Niet haalbaar op iPad-web | Doel: "rustig, verzorgd, herkenbaar". Goede belichting, mist en kleur leveren meer op dan polygonen |

Wat het voorstel **mist** en wel nodig is:
- de fallback naar de procedurele wereld;
- de corridor/verte-scheiding;
- een fps-begrenzing en warmtemeting;
- de CSP-aanpassing voor WebAssembly;
- de spanning tussen het GPX-hoogteprofiel en het DHMV.

---

## 12. Samenwerking ChatGPT en Claude Code (vraag 14)

Een les uit World v2: de Quality Lab-code van ChatGPT bevatte demo-onderdelen (vaste klok, autopilot, schuifregelaar, eigen X(z)/Y(z)) die er bij de integratie weer uit moesten. Daarom:

- **Eén eigenaar van de code:** Claude Code werkt in de repo, test en publiceert naar `nieuw-ontwerp`.
- **ChatGPT levert specificaties en onderzoek, geen lossere codekopieën:**
  - welke datasets en welke velden;
  - een shortlist van assets (link + licentie);
  - een referentiebeeld van "zo moet het eruitzien";
  - een onafhankelijke review van de documenten in `docs/`.
- Levert ChatGPT toch code aan, dan als **zelfstandige module met het contract** (`createWorld`, tegelformaat), zonder eigen camera, klok of UI, en met een testroute.
- **Gedeelde waarheid:** de documenten `docs/world-v2.md` en dit bestand. Beslissingen worden daar geactualiseerd.

---

## 13. Wat is nog nodig? (vraag 15)

Van jou:
1. **Referentietoestel:** welk iPad-model en welke iOS-versie? Ook je iPhone als die meetelt.
2. **De testroute:** een GPX van 5–10 km die je goed kent, plus welk stuk van 1–2 km het meest herkenbaar is. Bij voorkeur een stuk met huizen, een fietspad naast de weg, een rotonde en wat reliëf.
3. **Een paar eigen foto's van dat stuk**, met je gsm vanop het fietspad. Die dienen als referentie voor "klopt het?".
4. **Akkoord met netwerktoegang** in deze cloudomgeving. Die blokkeert nu de geodiensten. Alternatief: jij downloadt de bestanden en zet ze in de repo of de scratch.
   - **na te gaan:** de juiste host voor GRB, DHMV en Groenkaart (Digitaal Vlaanderen: `download.vlaanderen.be` / `geo.api.vlaanderen.be`);
   - OSM: `download.geofabrik.de` (België-extract) of `overpass-api.de`;
   - assets: `polyhaven.com` / `dl.polyhaven.org`, `ambientcg.com`.
5. **Akkoord met `'wasm-unsafe-eval'` in de CSP**, voor KTX2- en mesh-compressie (pas in Fase G2).

Software (allemaal gratis, geen nieuwe afhankelijkheid in de *app* zelf):
- Python met shapely, numpy, rasterio, pyproj in de pipeline;
- `gltf-transform` en `toktx` (KTX-Software) in de assetpipeline;
- de Three.js r171-addons (GLTFLoader, KTX2Loader, meshopt-decoder) als lokale kopie in `lib/three/`.

---

## 14. Ontwikkelplan (herzien)

| Fase | Doel | Resultaat | Toets |
|---|---|---|---|
| **G1 – geo-proef** | 1–2 km van jouw route echt reconstrueren | Python-script `tools/geo/` → tegels in `data/tiles/` (eigen formaat, JSON + binair); `world-test.html?geo=...` toont ze in World v2 | Herken je de plek? fps op iPad in Licht ≥ 30? Omvang < 5 MB? |
| **G1b – assetproef** (parallel, klein) | 3 bomen + 1 haag + 2 gevelmaterialen als CC0 glTF/KTX2 | Lader in de bestaande motor; zelfde plek als G1 | Visueel beter dan nu? GPU-geheugen en fps op iPad? |
| G2 – corridor en verte | Volledige route van 10 km, map matching, fietspadkeuze, impostors in de verte | Tegels voor de hele route; fallback naar procedureel waar geen tegel is | Rit van 60 min op iPad: geen haperingen, geheugen vlak, temperatuur ok |
| G3 – cache en opslag | Service worker, versies per laag, hergebruik tussen routes | Tweede route over hetzelfde gebied laadt geen nieuwe tegels | Downloadgrootte, offline rijden |
| G4 – automatisch | GitHub Action die een nieuwe GPX verwerkt | Route uploaden → ±minuten later echte wereld | Werkt zonder jouw tussenkomst |
| G5 – integratie in de app | Schakelaar "Echte wereld" in het ritscherm | Zelfde patroon als de World v2-schakelaar | Bestaande tests + nieuwe 3D-rittest |
| G6 – buiten Vlaanderen | OSM + open DEM (bv. Copernicus GLO-30) als bron | Lagere nauwkeurigheid, zelfde formaat | – |

Elke fase eindigt met screenshots, metingen en jouw goedkeuring. Er gaat niets live zonder aparte opdracht.

---

## 15. Risico's

| Risico | Kans | Impact | Maatregel |
|---|---|---|---|
| iPad haalt geen 30 fps met de echte corridor | middel | hoog | G1 meet dit al op 1–2 km; corridor smal houden; fps-begrenzing; dynamische resolutie; terugval naar procedureel |
| WKWebView sluit door geheugen tijdens een lange rit | middel | hoog | GPU-budget < 300 MB; KTX2; pools; rittest van 60–120 min als poort |
| Map matching kiest de verkeerde kant (fietspad/rijbaan) | hoog | middel | Voorkeur voor fietspad, continuïteit, handmatige overschrijving in de Studio |
| Zichtbare helling ≠ gevoelde helling | hoog | middel | Verschil meten en tonen; optioneel gecorrigeerd profiel, alleen op keuze van de gebruiker |
| Brondata of URL's van Digitaal Vlaanderen veranderen | middel | laag | Ruwe downloads cachen met datum; formaat gescheiden van de bron |
| ODbL share-alike botst met latere commerciële plannen | laag (nu) | middel | OSM-gegevens gescheiden houden; zoveel mogelijk GRB gebruiken in Vlaanderen |
| GitHub Pages-limieten | laag (nu) | middel | Alleen corridors; later objectopslag (met akkoord) |
| Verwachting "videogame-realisme" niet ingelost | hoog | middel | Doel vooraf vastleggen met referentiebeelden; vergelijken op dezelfde plek |
| Te veel tegelijk (7 modules) → niets af | middel | hoog | Kleine fases met een beslissing na elke fase |
| Netwerk in de cloudomgeving blokkeert databronnen | zeker | laag | Toegang toevoegen (met jouw akkoord) of bestanden aanleveren |

---

## 16. Voorstel voor de eerste praktische test (vraag 16)

**Fase G1: "Ken ik dit?"**

1. Jij levert de GPX en kiest een stuk van 1–2 km.
2. Offline Python-pipeline voor een corridor van ±150 m:
   - DHMV II DTM 1 m → hoogteraster per tegel (2 m);
   - GRB-gebouwen → extrusie + zadel- of plat dak, hoogte uit 3D GRB of een schatting;
   - GRB-wegbaan → wegvlakken met DHMV-hoogte, terrein eronder uitgesneden;
   - Groenkaart (hoge vegetatie) → boomposities (deterministisch per tegel);
   - OSM-landgebruik → akker, weide, tuin, bos voor de terreinshader;
   - eenvoudige map matching → gematchte lijn voor de renner.
3. In de bestaande World v2-motor, via een testparameter, **zonder iets aan de app te veranderen**: dezelfde bomen en materialen als nu, maar op de echte plaatsen.
4. Opleveren:
   - screenshots naast de orthofoto en jouw foto's op 3–4 herkenbare punten;
   - metingen op SwiftShader;
   - een link voor de iPad-meting;
   - de omvang van de tegels;
   - een lijst van wat gemeten, afgeleid en geschat is.
5. Beslissen:
   - Is het herkenbaar en snel genoeg? → G1b (assets) en G2 (hele route).
   - Is het herkenbaar maar te traag? → eerst de render-optimalisatie of de keuze voor een native app.
   - Is het niet herkenbaar? → nagaan welke laag het verschil maakt.

Bewust **niet** in G1: nieuwe assets, KTX2, CSP-wijziging, opslag, automatische verwerking.
