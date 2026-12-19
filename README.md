# Heiluntasimulaattori (breastbouncer)

Selainsovellus, jolla voi arvioida, kuinka paljon rinnat liikkuvat eri liikuntamuodoissa ja eri tukitasoilla.
Käyttökohteita ovat sopivan liivituen valinta ja implanttikoon vaikutuksen arviointi ennen leikkausta.
Tämä on konseptin todistus (proof of concept).

## Ominaisuudet

- **Kuva:** valitse kuva tai ota se puhelimen kameralla. Kuva käsitellään vain selaimessa, eikä sitä lähetetä minnekään.
- **Automaattinen tunnistus:** MediaPipe Pose (WebAssembly, ajetaan laitteella) paikantaa olkapäät ja lantion.
  Niiden avulla arvioidaan rintojen paikka ja mittakaava, ja rinnan alareuna tarkennetaan kirkkausprofiilin varjosta.
  Kuppikoosta saadaan karkea arvio.
- **Käsisäätö:** Muokkaa-tilassa ellipsejä voi siirtää (keskipiste) ja niiden leveyttä ja korkeutta voi muuttaa kahvoista. Symmetrinen muokkaus on valinnainen.
  Lisäksi voi säätää alanauhan, kuppikoon, implantin tilavuuden, kudoksen kiinteyden ja liivien tuen.
- **Heiluttaminen:**
  - puhelimella ravistamalla (DeviceMotion; iOS kysyy luvan, ja ominaisuus vaatii HTTPS:n)
  - raahaamalla kuvaa hiirellä tai sormella ja päästämällä irti
  - simuloidulla kävelyllä, juoksulla tai hyppelyllä.
- **Analyysi:** pysty- ja sivuliike (huipusta huippuun) jokaisella tukitasolla, suositus tuesta sekä taulukko siitä, miten implantin koko vaikuttaa liikkeeseen.

## Malli

Kumpikin rinta on epälineaarinen 2D-jousi-vaimennin (`src/physics.js`). Massa lasketaan tilavuudesta
(EU-koko ja sisarkokoperiaate, lisäksi mahdollinen implantti). Liivien tuki kasvattaa jäykkyyttä ja vaimennusta
ja rajoittaa liikealaa. Parametrit on viritetty karkeasti vastaamaan juoksututkimusten suuruusluokkia.
Tulokset ovat suuntaa antavia, eikä malli ole lääkinnällinen laite.

Renderöinti (`src/render.js`) tehdään WebGL:llä. Rinnan alue siirtyy pehmeällä painofunktiolla.
Yläosa on kiinni rintakehässä, joten se liikkuu vähemmän kuin alaosa.

## Ajaminen

Sovellus on staattinen, eikä sitä tarvitse kääntää:

```
python3 -m http.server 8000
# avaa http://localhost:8000
```

Puhelimen liiketunnistin vaatii HTTPS:n. Helpoin tapa on GitHub Pages (Settings → Pages → branch)
tai esimerkiksi `npx serve` yhdessä HTTPS-tunnelin kanssa.

## Tiedostot

| Tiedosto | Sisältö |
|---|---|
| `index.html`, `styles.css` | Käyttöliittymä |
| `src/app.js` | Tila, syötteet, pääsilmukka ja analyysi |
| `src/physics.js` | Liikemalli, tukitasot, aktiviteetit ja tilavuusarvio |
| `src/detect.js` | Automaattinen tunnistus |
| `src/render.js` | WebGL-vääristys |
| `src/demo.js` | Esimerkkikuva |
