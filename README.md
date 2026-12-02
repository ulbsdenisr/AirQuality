# aer. — Calitatea aerului în România

Aplicație full-stack pentru explorarea valorilor demonstrative de calitate a aerului în toate cele 41 de județe și în București. Proiectul folosește React pentru interfață, un API REST Express și o bază relațională SQLite.

> Datele inițiale sunt generate local pentru demonstrație și nu reprezintă măsurători oficiale sau valori live.

## Cerințe

- Node.js 22.5 sau mai nou (`node:sqlite` este folosit direct din Node).
- npm.

## Pornire locală

Din directorul proiectului:

```powershell
npm install
npm run dev:all
```

- Interfață React/Vite: <http://localhost:5173>
- API REST: <http://localhost:3001/api>
- La prima pornire, serverul creează `data/air-quality.sqlite`, tabelele relaționale și date demonstrative pentru județe, stații și istoric.

Pentru versiunea de producție:

```powershell
npm run build
npm start
```

Serverul Express servește apoi interfața construită și API-ul la <http://localhost:3001>.

`npm run dev` pornește doar Vite; pentru aplicația completă folosește `npm run dev:all`.

## Arhitectură și model de date

```text
counties (1) ──── (N) stations (1) ──── (N) measurements
```

- `counties`: cod, nume și reședință; datele geografice inițiale sunt seeduite și pot fi citite prin API.
- `stations`: stații cu județ, denumire și localizare.
- `measurements`: poluant, valoare, unitate, oră, sursă și stația la care se referă.
- Chei externe cu ștergere în cascadă și index pentru istoricul măsurătorilor.
- Istoricul demo conține serii orare și poate fi vizualizat pe 24 de ore sau 7 zile.

Interfața citește județele, valorile curente, comparațiile naționale și seriile istorice prin HTTP. Meniul **Administrare** permite operații CRUD pentru stații și măsurători. Ștergerea unei stații șterge și măsurătorile sale asociate.

## API REST

| Metodă | Rută | Acțiune |
|---|---|---|
| GET | `/api/health` | Verificare server |
| GET | `/api/counties?pollutant=PM2.5` | Județe cu cea mai recentă valoare a poluantului |
| GET | `/api/stations` | Listă stații |
| GET | `/api/stations/:id` | Detalii stație |
| POST | `/api/stations` | Creează stație |
| PUT / PATCH | `/api/stations/:id` | Înlocuiește / modifică stație |
| DELETE | `/api/stations/:id` | Șterge stație și măsurătorile asociate |
| GET | `/api/measurements?limit=40` | Măsurători recente |
| GET | `/api/measurements/:id` | Detalii măsurătoare |
| POST | `/api/measurements` | Creează măsurătoare |
| PUT / PATCH | `/api/measurements/:id` | Înlocuiește / modifică măsurătoare |
| DELETE | `/api/measurements/:id` | Șterge măsurătoare |
| GET | `/api/trends?countyCode=B&pollutant=PM2.5&range=24h` | Istoric de 24h sau 7d |

Pentru `POST` / `PUT`, stațiile primesc `countyCode`, `name`, `location`. Măsurătorile primesc `stationId`, `pollutant`, `value` și `measuredAt` (dată ISO 8601). `PATCH` acceptă modificarea parțială.

## Validare

- Frontend: câmpuri obligatorii, limite de caractere, tip numeric și interval 0–1000, dată/oră validă.
- Backend: repetă validarea pentru județ și stație existente, poluanți acceptați, limite numerice, dată ISO validă și lungimi de text.
- SQLite impune chei externe, coduri unice și verificări pentru poluant și valoare.

## Organizarea codului

- `src/App.jsx` — componentele dashboardului și formularele CRUD.
- `src/api.js` — apelurile HTTP ale interfeței.
- `server/index.js` — rutele API și validarea server-side.
- `server/db.js` — schema SQLite și inițializarea datelor demo.
- `server/seed-data.js` — setul de județe și poluanți pentru prototip.

## Predare și rezervarea proiectului

Rezervă proiectul **„aer. — Monitorizarea calității aerului în județele României”** în foaia **„Înscrieri”** și verifică înainte că nu a fost ales de alt coleg. Rezervarea nu poate fi făcută automat din acest workspace.

Pentru a-l publica într-un repository GitHub pe care îl deții:

```powershell
git init
git add .
git commit -m "Build Romanian air quality monitoring app"
git branch -M main
git remote add origin https://github.com/<contul-tău>/<repository>.git
git push -u origin main
```

Fișierul local SQLite este ignorat de Git; schema și seed-ul sunt în cod și baza de date se regenerează la pornire. Nu încărca date personale sau secrete în repository.
