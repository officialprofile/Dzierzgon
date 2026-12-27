# Dzierzgoń

Eksploracja gminy Dzierzgoń w przeglądarce, na modelu terenu z lotniczego skaningu laserowego.

```sh
npm ci
npm run dev        # podgląd
npm run build      # statyczna strona w dist/
npm test
pipeline/run.sh    # odbudowa danych w public/data (Python z GDAL, numpy, scipy i numba)
```

Surowe dane (ok. 9 GB) trafiają do `$DZIERZGON_RAW` (domyślnie `raw/`).

## Sterowanie

Trzy tryby: bielik (w powietrzu), turysta (na ziemi, w wodzie i pod nią) oraz wolna kamera, którą można też zanurzyć w jeziorze. `F` przełącza je po kolei.

| Klawisz | Działanie |
| --- | --- |
| przeciągnięcie myszą | rozglądanie się |
| `W S A D`, strzałki | ruch |
| `Shift` | szybciej |
| `1` `2` `3`, kółko | odległość kamery |
| `Spacja` | skok (turysta), w górę (bielik, wolna kamera) |
| `Q` `E` | w dół i w górę (bielik, wolna kamera, nurkujący turysta); pływający turysta nurkuje klawiszem `Q` |
| `G` | głaskanie zwierzęcia, które stoi obok turysty |
| `C` | turysta siada na ziemi, bielik ląduje; ponownie `C` lub ruch: wstanie, start |
| `M`, kliknięcie mapy | powiększenie mapy; na dużej kliknięcie przenosi w wybrane miejsce, `×` lub `Esc` ją zmniejsza |
| kółko nad mapą | przybliżenie mapy; dużą można przesuwać |
| dwa kliknięcia | opis miejsca, pola, zwierzęcia lub rośliny |
| `Z` | zen: sam widok, bez paneli; `Esc` przywraca panele (tylko z klawiatury) |

Miesiąc zmienia pola: rzepak kwitnie w maju, zboża dojrzewają w lipcu, w sierpniu zostaje ściernisko, kukurydza stoi do października. „Teraz w Dzierzgoniu” ustawia obecny miesiąc, godzinę i pogodę. Kropla obok wypuszcza wodę ze wszystkich jezior i rzek, a drugie kliknięcie ją przywraca.

## Dane

| Co | Źródło | Stan |
| --- | --- | --- |
| Teren i wysokości drzew | GUGiK, numeryczny model terenu i pokrycia terenu, siatka 1 m, błąd wysokości 0,15 m | 2022, na obrzeżach 2019 |
| Dachy, kominy, krawędzie jezdni, chodniki, place | GUGiK, punkty skaningu laserowego (na dachu około 8 na metr kwadratowy) | 2022 |
| Barwy ziemi, dachów i łąk, chodniki i place, kierunek rzędów na polach | GUGiK, ortofotomapa; w gminie piksel 25 cm, także w podczerwieni | 2025 |
| Budynki, drogi, wody, lasy, wiatraki, linie energetyczne, liczba mieszkańców, granica gminy | GUGiK, BDOT10k i PRG | 2026 |
| Szopy, garaże i nowe domy, których nie ma w BDOT10k | GUGiK, ewidencja gruntów i budynków (EGiB) | 2026 |
| Uprawy na polach | ARiMR, deklaracje rolników | 2026 |
| Gatunki i wiek drzew w lasach państwowych | Bank Danych o Lasach | 2026 |
| Nazwy, zabytki, pomosty, numery domów | © autorzy OpenStreetMap (ODbL) | 2026 |
| Widok poza obszarem | Copernicus DEM GLO-30, ESA WorldCover (CC BY 4.0) | 2021 |
| Opisy | Wikipedia (CC BY-SA 4.0) | 2026 |
| Zdjęcia | Wikimedia Commons, wczytywane stamtąd; autor i licencja są przy każdym zdjęciu | |
| Pogoda | Open-Meteo (CC BY 4.0) | na żywo |

Głosy zwierząt, kroki i szum wody: nagrania z Freesound, iNaturalist, xeno-canto i Wikimedia Commons; autorzy i licencje w [public/voices/autorzy.txt](public/voices/autorzy.txt). Pozostałe dźwięki są syntezowane.

## Co jest przybliżone

- Każde drzewo stoi tam, gdzie widział je skaner, i ma zmierzoną wysokość. Drzewa ścięte po 2022 roku nadal więc stoją, a posadzonych później nie ma.
- Gatunek drzewa jest znany w lasach państwowych i dla pomników przyrody. Poza nimi wynika z rodzaju miejsca: na mokradłach olsza i wierzba, przy drogach głównie lipa, klon i jesion.
- Bryła budynku, dach, lukarny i kominy są dopasowane do punktów skaningu z 2022 roku (88% punktów ma w aplikacji swój dach; połowa z nich leży najwyżej 0,06 m od niego, trzy czwarte najwyżej 0,13 m). Nowsze budynki mają wysokość wyliczoną z liczby kondygnacji. Okna, drzwi i barwy ścian są wymyślone.
- Szopy, których nie ma w żadnym rejestrze, pochodzą z samego skaningu. Rozebrane po 2022 roku mogą więc nadal stać.
- Chodniki, parkingi i podwórza rozpoznaje program: po tym, jak podłoże odbija laser i czy jest zielone na zdjęciu. Nawierzchnia większych placów pochodzi z BDOT10k, poza nimi podział na asfalt, kostkę i żwir jest przybliżony. Gołą ziemię pod drzewami i w ogrodach program czasem bierze za utwardzoną.
- Pień, który według pomiaru wypadał na jezdni, stoi na jej skraju.
- Deklaracja mówi, co rośnie na polu w 2026 roku. Pola bez deklaracji wyglądają jak pszenica, a karta miejsca nazywa je gruntem ornym.
- Przebieg linii energetycznych pochodzi z BDOT10k. Słupy między załamaniami linii stoją tam, gdzie skaner widział wysoki przedmiot, a bez takiego śladu w typowych odstępach.
- Głębokości jezior nie są zmierzone; dno opada wraz z odległością od brzegu, najwyżej do 6 m.
- Koryta rzek i rowów są wcięte w model terenu tak, żeby woda płynęła w dół.
- Pomosty mostów leżą na wysokości zmierzonej w skaningu z 2022 roku. Most, którego skaner nie wyróżnił albo który zbudowano później, leży na wysokości drogi, a kładka na wysokości niższego brzegu.
- Progi, mury i kładka na dwóch jazach Dzierzgoni mają wymiary ze skaningu z 2022 roku. Słupy kładki i ilość spadającej wody są wymyślone.
- Zarys plaży nad Jeziorem Kuksy jest odczytany ze zdjęcia z 2025 roku, zrobionego w trakcie budowy; wysokość terenu pochodzi tam jeszcze z 2022 roku.
- Na 9 km² przy wschodnim skraju, poza granicą gminy, nie ma pomiaru laserowego: teren pochodzi tam ze zdjęć lotniczych, a wysokość lasu jest oszacowana.
