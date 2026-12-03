# DriveCore Sentinel – projektoldal

Statikus weboldal a vizsgaremekhez: interaktív térkép, a telephelyek részletei,
„egy csomag útja” lépésenként, a NetOps és a Sentinel bemutatása, a követelmények táblázata
és a teljes dokumentáció PDF-ben. Nincs build-lépés, nincs külső függőség (a betűtípusok is
a repóban vannak), így GitHub Pages-en változtatás nélkül fut.

```
index.html
assets/style.css      kinézet
assets/app.js         térkép, telephelyek, csomagút, napló-visszajátszás
assets/img/           képernyőképek (NetOps, Sentinel, Packet Tracer)
assets/docs/          a dokumentáció PDF-ben
assets/fonts/         Archivo és JetBrains Mono (SIL Open Font License)
demo/                 a NetOps vezérlőpult statikus demója (az oldalba ágyazva is fut)
demo/demo-shim.js     a szerver helyett válaszol: rögzített adatok + böngészőben számolt hibaszimuláció
demo/data/            a valódi NetOps-futásból rögzített válaszok, a configok ZIP-je és a felderített YAML
.nojekyll             a GitHub Pages ne dolgozza fel Jekyll-lel
```

Helyben kipróbálni: `python -m http.server` ebben a mappában, majd http://localhost:8000

## A beágyazott demó

A `demo/` mappában a NetOps vezérlőpult **változatlan** kódja fut (`app.js`, `style.css`, `icons.js`),
de a Flask-szerver helyett a `demo-shim.js` válaszol a kérésekre. A válaszok egy valódi futásból
származnak (terv, fájlos minta, szimulált labor felderítése, VLAN 70 telepítése, Sentinel-támadás),
a kábelkihúzást, az eszköz kikapcsolását és a HSRP-átállást pedig a böngésző számolja.
Ami a demóban nem működik (valódi SSH, fájlfeltöltés, tetszőleges VLAN tervezése), arra érthető
üzenet jelenik meg.

A Sentinel-támadás a demóban a `203.0.113.66` címről érkezik: ez dokumentációs célra fenntartott
tartomány (a felvételkor a támadás a saját gépről, 127.0.0.1-ről indult).

## Feltöltés GitHubra és GitHub Pages

1. Hozz létre egy új, **publikus** repót (pl. `drivecore-sentinel`), és töltsd fel ennek a
   mappának a **tartalmát** a gyökérbe (az `index.html` a repó gyökerében legyen).
   ```
   git init
   git add .
   git commit -m "Projektoldal"
   git branch -M main
   git remote add origin https://github.com/FELHASZNALO/drivecore-sentinel.git
   git push -u origin main
   ```
2. A repóban: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   Branch: `main`, mappa: `/ (root)` → Save.
3. Egy-két perc múlva elérhető: `https://FELHASZNALO.github.io/drivecore-sentinel/`
   A lábléc „Forráskód a GitHubon” linkje ilyenkor magától a repóra mutat. Saját domainnél
   írd be a repó címét az `assets/app.js` elején a `REPO_URL` változóba.

Tipp: ha a repó neve `FELHASZNALO.github.io`, az oldal közvetlenül a
`https://FELHASZNALO.github.io` címen jelenik meg.

## Saját domain

**Sorrend számít:** előbb a GitHubon add meg a domaint (Settings → Pages → Custom domain → Save),
csak utána állítsd be a DNS-t. Fordítva valaki más „elfoglalhatja” a domaint a GitHubon.

### DNS-rekordok

| Típus | Név (host) | Érték |
|-------|-----------|-------|
| A     | `@` (üres) | 185.199.108.153 |
| A     | `@` | 185.199.109.153 |
| A     | `@` | 185.199.110.153 |
| A     | `@` | 185.199.111.153 |
| AAAA  | `@` | 2606:50c0:8000::153 |
| AAAA  | `@` | 2606:50c0:8001::153 |
| AAAA  | `@` | 2606:50c0:8002::153 |
| AAAA  | `@` | 2606:50c0:8003::153 |
| CNAME | `www` | `FELHASZNALO.github.io` |

Az AAAA-rekordok nem kötelezők, de egy dual-stack projekthez illik az IPv6 is. 🙂
Ha a domain és a `www` is be van állítva, a GitHub automatikusan átirányít egyikről a másikra.
Ha csak aldomaint használsz (pl. `drivecore.sajatdomain.hu`), elég egyetlen CNAME-rekord a
`FELHASZNALO.github.io`-ra.

Ellenőrzés: `nslookup drivecore.example` (Windows) vagy `dig drivecore.example +short`.
Ha a GitHub zöld pipát mutat, kapcsold be: **Enforce HTTPS** (a tanúsítvány kiállítása
néhány perctől pár óráig tarthat).

### Melyik szolgáltató?

- **Porkbun** – a legegyszerűbb: a domain DNS-beállításainál a *Quick DNS Config* részen van
  egy **GitHub** gomb, amely egy kattintással felveszi a fenti rekordokat.
- **Cloudflare** – ingyenes DNS (domain is vehető náluk önköltségi áron). A rekordoknál
  a proxyt kapcsold **DNS only** (szürke felhő) állásba, különben a GitHub nem tud
  tanúsítványt kiállítani.
- **.hu domain** – bármelyik magyar regisztrátornál működik a fenti rekordokkal, de drágább,
  és szigorúbbak a regisztrációs feltételek.
- **Ingyen, domain nélkül** – a `FELHASZNALO.github.io` cím vagy egy `.is-a.dev` aldomain
  (a GitHubon egy pull requesttel lehet igényelni).
