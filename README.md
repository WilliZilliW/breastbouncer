# Heiluntasimulaattori (breastbouncer)

Selainsovellus, jolla voi arvioida, kuinka paljon rinnat liikkuvat eri liikuntamuodoissa ja eri tukitasoilla.
Käyttökohteita ovat sopivan liivituen valinta ja implanttikoon vaikutuksen arviointi ennen leikkausta.
Tämä on konseptin todistus (proof of concept). Sovellus on tehty puhelimelle, ja sen voi asentaa
kotinäytölle (PWA). Asennettuna se toimii myös ilman verkkoyhteyttä, kun tunnistusmalli on kerran ladattu.

## Ominaisuudet

- **Kuva:** valitse kuva tai ota se puhelimen kameralla. Kuva käsitellään vain selaimessa, eikä sitä lähetetä minnekään.
- **Automaattinen tunnistus:** MediaPipe Pose (WebAssembly, ajetaan laitteella) paikantaa olkapäät ja lantion.
  Niiden avulla arvioidaan rintojen paikka ja mittakaava, ja rinnan alareuna tarkennetaan kirkkausprofiilin varjosta.
  Kuppikoosta saadaan karkea arvio.
- **Käsisäätö:** Muokkaa-tilassa ellipsejä voi siirtää (keskipiste) ja niiden leveyttä ja korkeutta voi muuttaa kahvoista. Symmetrinen muokkaus on valinnainen.
  Lisäksi voi säätää alanauhan, kuppikoon, implantin tilavuuden, kudoksen kiinteyden ja liivien tuen.
- **Heiluttaminen:**
  - puhelimella ravistamalla (DeviceMotion; iOS kysyy luvan, ja ominaisuus vaatii HTTPS:n)
  - vetämällä hiirellä tai sormella kuvan poikki ja päästämällä irti (kuva pysyy paikallaan, vain rinnat liikkuvat)
  - simuloidulla kävelyllä, juoksulla tai hyppelyllä.
- **Analyysi:** pysty- ja sivuliike (huipusta huippuun) jokaisella tukitasolla, suositus tuesta sekä taulukko siitä, miten implantin koko vaikuttaa liikkeeseen.

## Malli

Kumpikin rinta on epälineaarinen jousi-vaimennin kolmessa suunnassa: pysty, sivu ja eteen-taakse (`src/physics.js`).
Massa lasketaan tilavuudesta (EU-koko ja sisarkokoperiaate, lisäksi mahdollinen implantti), mikä vastaa noin 115 g kuppikokoa kohden.
Liivien tuki kasvattaa jäykkyyttä ja vaimennusta ja rajoittaa liikealaa. Oletuksena simuloidaan liikettä ilman liivejä.

Parametrit on sovitettu julkaistuihin mittauksiin ohjelmalla `tools/calibrate.mjs` (`node tools/calibrate.mjs`):

| Tavoite (D-kuppi, ilman liivejä, cm huipusta huippuun) | Pysty | Sivu | Eteen-taakse |
|---|---|---|---|
| Kävely (kokonaisliike noin 4,2 cm) | 2,0 | 1,2 | 1,0 |
| Juoksu (kokonaisliike noin 15 cm, pystysuuntaista noin 50 %) | 7,5 | 4,5 | 3,5 |
| Hyppely (pystyliike moninkertainen sivuliikkeeseen verrattuna) | 10 | 2,0 | 3,5 |

Lisäksi kupin koon vaikutus (A→F juostessa noin +70 %, kävellessä noin +30 %) ja tukitasot juoksussa
(kevyt noin −20 %, arkiliivit noin −35 %, urheiluliivit noin −63 %, kun 98 liivin vertailussa vaihteluväli oli 36–74 %).

Sovituksen tulos D-kupilla juoksussa ilman liivejä: pysty 7,7, sivu 4,5 ja eteen-taakse 3,6 cm.
Tiedossa olevat rajoitukset:
- Kupin koon vaikutus jää mallissa pienemmäksi kuin tutkimusten ennuste (A→F noin +40 %).
- Hölskyntä (rinnan alaosan oma, hitaampi värähtely) on mukana, mutta sitä ei ole kalibroitu mittauksiin. Se vaikuttaa vain kuvaan, ei senttimetrilukemiin.
- Implanttimalli on karkea (pelkkä lisämassa).
- Luokitusrajat (3 ja 6 cm) ovat sovelluksen omia, eivät tutkimuksista.

Lähteet:
[Scurr ym. 2009](https://pubmed.ncbi.nlm.nih.gov/20095453/),
[Scurr ym. 2010](https://www.tandfonline.com/doi/full/10.1080/02640414.2010.497542),
[Scurr ym. 2011](https://www.tandfonline.com/doi/abs/10.1080/02640414.2010.521944),
[urheiluliivien vertailu](https://pubmed.ncbi.nlm.nih.gov/32981459/),
[Chen ym. 2025](https://journals.sagepub.com/doi/10.1177/15589250251352192),
[rinnan massa ja kuppikoko](https://pure.port.ac.uk/ws/portalfiles/portal/4554447/Do_women_with_smaller_breasts_perform_better_in_long_distance_running.pdf).

Renderöinti (`src/render.js`) tehdään WebGL:llä. Rinnan alue siirtyy pehmeällä painofunktiolla.
Eteen-taakse-liike näkyy kuvassa perspektiivin aiheuttamana koon muutoksena, ja kuvan päällä on liikerata edestä ja sivulta katsottuna.

## Ajaminen

Sovellus on staattinen, eikä sitä tarvitse kääntää:

```
python3 -m http.server 8000
# avaa http://localhost:8000
```

Puhelimen liiketunnistin, kamera ja asennus vaativat HTTPS:n. Mikä tahansa staattinen HTTPS-palvelu käy
(GitHub Pages, Netlify, Cloudflare Pages tai Vercel). Kokeilua varten käy myös HTTPS-tunneli,
esimerkiksi `cloudflared tunnel --url http://localhost:8000`.

Asennus: iPhonessa Safari → Jaa → *Lisää Koti-valikkoon*. Androidissa Chrome → ⋮ → *Asenna sovellus*.

## Tiedostot

| Tiedosto | Sisältö |
|---|---|
| `index.html`, `styles.css` | Käyttöliittymä |
| `src/app.js` | Tila, syötteet, pääsilmukka ja analyysi |
| `src/physics.js` | Liikemalli, tukitasot, aktiviteetit ja tilavuusarvio |
| `src/detect.js` | Automaattinen tunnistus |
| `src/render.js` | WebGL-vääristys |
| `src/demo.js` | Esimerkkikuva |
| `lab.html`, `src/lab.js`, `src/softbody.js` | Kokeellinen pehmeäkappalemalli (XPBD-tetraedriverkko) ja sen testisivu |
| `tools/calibrate.mjs` | Mallin parametrien sovitus tutkimustuloksiin |
| `manifest.webmanifest`, `sw.js`, `icons/` | Asennettavuus ja offline-käyttö |
