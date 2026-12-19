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
| `manifest.webmanifest`, `sw.js`, `icons/` | Asennettavuus ja offline-käyttö |
