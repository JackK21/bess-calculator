# Scenariusz Prezentacji na Event — PowerKeeper Analyst
**Format:** Prezentacja + Live Demo (12–15 min) · **Odbiorcy:** Instalatorzy OZE, projektanci C&I, firmy EPC, inwestorzy B2B  
**Cel wystąpienia:** Pokazać, że **PowerKeeper Analyst** to rzetelne, zgodne z prawem polskim narzędzie inżynierskie (a nie „marketingowy kalkulator z ROI 1 rok”), które przyspiesza dobór magazynów PowerKeeper i buduje zaufanie inwestorów oraz banków.

---

## 1. Główna Narracja (Hook — 30 sekund na otwarcie)

> **Jak zacząć (do powiedzenia ze sceny):**
> *„Większość kalkulatorów magazynów energii w Polsce ma jedną wspólną cechę: niezależnie od tego, co w nie wpiszecie, zawsze wychodzi zwrot w 1,5 roku. A potem projekt trafia do dyrektora finansowego albo do banku — i sprzedaż upada, bo liczby się nie bronią.*
> *Dlatego zbudowaliśmy **PowerKeeper Analyst** — darmowe, przenośne narzędzie dla naszych projektantów i instalatorów, które liczy dokładnie tak, jak rozlicza polski OSD, URE i bank. Bez lukrowania, na realnych danych 15-minutowych klienta.”*

---

## 2. Struktura Slajdów (7 Slajdów + Live Demo)

### Slajd 1 — Tytuł i Obietnica Wartości
- **Nagłówek:** *PowerKeeper Analyst — Od pliku CSV z OSD do bankowalnego audytu BESS w 5 minut*
- **3 punkty na slajdzie:**
  - Działa na prawdziwych danych **15-minutowych** (PGE, Tauron, Enea, Energa, SCADA).
  - 100% zgodności z polskim prawem (**Dz.U. 2026 poz. 1182 §53** oraz **Opłata Mocowa URE art. 70a**).
  - Wersja **Online (Netlify)** oraz **Offline (1 plik HTML)** — działa u klienta bez internetu.

### Slajd 2 — Dlaczego większość kalkulatorów zawodzi w C&I? (Kontrast)
| Typowy kalkulator „marketingowy” | **PowerKeeper Analyst** |
|---|---|
| Przypisuje oszczędności z PV do magazynu energii | Osobny bilans: **Bez inwestycji / Samo PV / PV + BESS** |
| Zakłada, że klient płaci 10× kary OSD przez 10 lat | Porównuje z **racjonalną alternatywą** (podniesieniem mocy umownej) |
| Liczy kary starym wzorem `10 × max` | Stosuje **§53 Dz.U. 2026/1182** (`SSVn × suma 10 największych godzinowych przekroczeń`) |
| Myli `kWh` z `kW` w plikach 15-min z portali OSD (błąd 4×!) | **Auto-detekcja `kW` vs `kWh (×4)`** + kontrola z fakturą (`MWh/rok`) |
| Ignoruje straty i potrzeby własne | Realne sprawności **AC-AC (~88,4%)**, **BMS/HVAC**, koszt utraconego eksportu PV |

> **Co powiedzieć:** *„Jeśli klient płaci dziś 150 tys. zł kar za przekroczenie mocy, to jego CFO nie porówna magazynu do 150 tys. zł kar — tylko do kosztu podniesienia mocy umownej za 16 tys. zł rocznie. Nasz kalkulator liczy oba warianty, dzięki czemu od razu rozmawiacie językiem zarządu.”*

### Slajd 3 — Architektura Sprzętowa PowerKeeper (Bez zgadywania)
- **Topologia DC-Coupled:** PV i bateria pracują na wspólnej szynie DC falownika hybrydowego Sungrow (**SH50CX / SH80CX / SH100CX / SH110CX / SH125CX**).
- **Wspólny limit przyłącza AC:** silnik pilnuje, że `PV_AC + rozładowanie BESS ≤ moc falownika` — brak sztucznego „pompowania” mocy na przyłączu (lub przełącznik **AC-Coupled** przy rozbudowie istniejącej instalacji PV).
- **Modułowość 12,5 kWh LFP:** minimalna wieża = **4 moduły (50 kWh)**, skalowanie do **100 / 150 / 200+ kWh** (kaskady do 1 MWh).
- **Zasilanie awaryjne (EPS / ATS < 10 ms):** ochrona linii technologicznych i serwerowni przed zanikami zasilania.

### Slajd 4 — Polskie Prawo 2026/2027 Wbudowane w Silnik
- **Kary OSD (§53 Dz.U. 2026 poz. 1182, w mocy od 05.09.2026):**
  - Licznik z rejestracją 15-min: `SSVn × Σ(10 największych przekroczeń godzinowych w miesiącu)`.
  - Narzut **+10%** na składnik stały przy obniżeniu mocy umownej w trakcie roku (§54 ust. 2).
- **Opłata Mocowa URE (art. 70a, stawka 2026: `0,2194 PLN/kWh`):**
  - Liczona **osobno dla każdego dnia roboczego** (07:00–22:00), z pełnym **polskim kalendarzem świąt** (w tym Wigilia 24.12) i bez rozwadniania weekendami.
  - Automatyczna kwalifikacja koszyków **K1 (-83%) / K2 (-50%) / K3 (-17%) / K4 (0%)**.
- **Usługi sieciowe bez iluzji:**
  - Bramka Rynku Mocy (**≥ 4 h pojemności**, **KWD 13,39%** dla aukcji 2030, prowizja agregatora dla `< 2 MW`), zakaz podwójnego liczenia DSR + Rynek Mocy, rezerwacja mocy i pasma SoC (35–65%) dla FCR.
- **Flagi zgodności dla instalatora:** automatyczna informacja o rejestrze magazynów OSD (`> 50 kW`) oraz kategorii **NC RfG** (A / B / C / D).

### Slajd 5 — LIVE DEMO (5–6 minut — serce prezentacji!)
*(Szczegółowy scenariusz klikania poniżej w Sekcji 3)*

### Slajd 6 — Co dostaje Klient i Instalator na wyjściu?
- **Dashboard Projektanta:** wykres liniowy 15-min, eksplorator dni, heatmapa 24×7, statystyki ciągów pików (czy bateria zdąży się doładować między pikami!).
- **Matryca Doboru Wież (12,5 kWh):** automatyczne porównanie wariantów 50–1000 kWh z oznaczeniem **najtańszego wariantu bez przekroczeń** oraz **maksymalnego NPV**.
- **Dashboard Inwestora (Bankability):** **ROI (bez sztucznej podłogi 1,0 roku), NPV, IRR, zdyskontowany okres zwrotu, LCOS (z kosztem ładowania), roczne cykle EFC i gwarancja**.
- **Raport PDF (A4) + 4-arkuszowy Excel (.xls):** gotowe do wysłania do zarządu i banku.
- **Zakładka Help & Podręcznik:** 7-rozdziałowa instrukcja dla instalatora + formularz feedbacku.

### Slajd 7 — Zaproszenie do Współpracy (CTA)
- **QR kod / Link:** `https://powerkeeper-analyst.netlify.app` *(po publikacji nowej wersji)*
- **Wezwanie do działania:**
  1. *„Weźcie 15-minutowy plik CSV od swojego kolejnego klienta C&I i wrzućcie go do PowerKeeper Analyst.”*
  2. *„Skorzystajcie z zakładki **Help → Feedback** — zbieramy uwagi od zaufanych instalatorów i projektantów, żeby dopracować narzędzie pod Wasze realne projekty.”*

---

## 3. Scenariusz Live Demo (Krok po Kroku — 5 minut)

> **Przygotowanie przed wejściem na scenę:**
> Otwórz `index.html` na pełnym ekranie, ustaw tryb **Ciemny** (lepiej wygląda na projektorze) lub **Jasny** (jeśli sala jest mocno nasłoneczniona). Miej pod ręką 1 przykładowy plik CSV w `kWh` (żeby pokazać detekcję `×4`).

| Krok | Co klikasz na ekranie | Co mówisz (kluczowy przekaz) |
|---|---|---|
| **1. Profil & Jednostki (45 s)** | Kliknij profil **„Przetwórnia & Suszarnia (TAURON)”** lub przeciągnij plik CSV. Wskaż blok **„Jednostka pliku OSD (CSV)”** po lewej. | *„Wrzucamy roczny raport 15-minutowy od OSD. Najczęstsza pułapka w Polsce: portale typu eLicznik eksportują `kWh` co kwadrans, a nie `kW`. Narzędzie samo rozpoznaje jednostkę, przelicza `×4` na moc i od razu wyświetla **Pik kW** oraz **MWh/rok** do szybkiego sprawdzenia z fakturą klienta.”* |
| **2. Wykres Liniowy & Peak Shaving (60 s)** | Pokaż główny wykres liniowy (czerwona linia mocy umownej, krzywa przed vs po PowerKeeper). Zmień na chwilę **Typ licznika (§53)** i **Sprzężenie PV (DC vs AC)**. | *„Widzimy dokładnie, jak magazyn z 5% marginesem bezpieczeństwa ścina szczyty ponad moc umowną. Silnik pilnuje też wspólnego limitu falownika hybrydowego — nie pozwala na nierealne sumowanie mocy PV i baterii.”* |
| **3. Matryca Doboru 12,5 kWh (60 s)** | Przejdź na zakładkę **„Dobór Modułów (12,5 kWh)”**. Wskaż rekomendowany wariant. | *„Jednym rzutem oka porównujemy wszystkie konfiguracje wieżowe PowerKeeper od 50 kWh do skali megawatowej. System od razu wskazuje wariant z najwyższym **NPV** oraz najtańszy wariant kasujący przekroczenia — z uwzględnieniem cykli **EFC** i liczby zdarzeń wyczerpania baterii.”* |
| **4. Dashboard Inwestora — Uczciwe ROI (60 s)** | Przejdź na **„Dashboard Inwestora (ROI)”** (np. Suszarnia: **~4,5 roku**, Hub EV: **~6,3 roku**). | *„Zobaczcie — tu nie ma magicznego ROI 1 rok. Mamy realny zwrot **4,5 roku** dla Suszarni i **6,3 roku** dla bazy EV, policzony względem optymalnej mocy umownej, ze sprawnością AC-AC ~88%, potrzebami własnymi i pełnym **NPV / IRR / LCOS**. Z takim raportem możecie wejść do dyrektora finansowego.”* |
| **5. Raport PDF / Excel + Help (45 s)** | Kliknij **„Drukuj Raport / PDF”**, pokaż podgląd, potem kliknij zakładkę **„Help & Podręcznik”**. | *„Jednym kliknięciem generujemy raport PDF i 4-arkuszowego Excela dla banku. A w zakładce **Help** macie pełny podręcznik inżynierski oraz formularz — dajcie nam znać, jakich taryf lub funkcji potrzebujecie w swoich projektach.”* |

---

## 4. Gotowe Odpowiedzi na Trudne Pytania z Sali (Q&A)

| Pytanie z sali | Jak odpowiedzieć krótko i pewnie |
|---|---|
| **„Dlaczego u Was ROI wychodzi 4,5–7 lat, a u konkurencji 1,5–2 lata?”** | *„Bo nie oszukujemy na trzech rzeczach: nie przypisujemy oszczędności z fotowoltaiki magazynowi, nie zakładamy, że klient będzie płacił kary 10× przez 10 lat zamiast podnieść moc umowną, i uwzględniamy realne straty sprawności (~12%) oraz koszt utraconego eksportu PV. Klient woli realistyczne 5 lat, które się sprawdzi, niż obiecane 1,5 roku, które skończy się reklamacją.”* |
| **„Czy uwzględniacie nowe rozporządzenie taryfowe i opłatę mocową 2026?”** | *„Tak. Mamy zaimplementowany **§53 Dz.U. 2026 poz. 1182** (suma 10 największych godzinowych przekroczeń w miesiącu dla liczników z rejestracją, plus narzut +10% przy obniżeniu mocy umownej) oraz **art. 70a ustawy o rynku mocy** — współczynnik ΔS liczony osobno dla każdego dnia roboczego z polskim kalendarzem świąt (łącznie z Wigilią 24.12).”* |
| **„A co z przychodami z Rynku Mocy i FCR?”** | *„Można je włączyć, ale narzędzie nakłada realną bramkę prawa: Rynek Mocy wymaga pojemności ≥ 4 h i ma współczynnik korekcyjny 13,39% (aukcja 2030), poniżej 2 MW naliczamy prowizję agregatora, nie pozwalamy podwójnie liczyć DSR i Rynku Mocy, a przy FCR rezerwujemy moc falownika i pasmo SoC (35–65%), odejmując je od peak shavingu.”* |
| **„Czy klient musi wysyłać swoje dane do jakiejś chmury?”** | *„Nie. Cały silnik obliczeniowy działa w 100% lokalnie w przeglądarce — plik CSV klienta nigdy nie opuszcza jego komputera (RODO / tajemnica przedsiębiorstwa). Można wręcz uruchomić kalkulator z jednego pliku HTML zupełnie offline.”* |
| **„Czy można symulować rozbudowę istniejącej instalacji PV o magazyn?”** | *„Tak — mamy trzy tryby PV: nowa instalacja, rzeczywisty eksport z pliku klienta (bez podwójnego liczenia autokonsumpcji) oraz rozbudowa istniejącego PV. Do tego przełącznik **DC-Coupled** (wspólny falownik PowerKeeper) vs **AC-Coupled** (osobny istniejący falownik PV).”* |
| **„Na ile dokładna jest symulacja względem realnej pracy na obiekcie?”** | *„Każdy symulator ma pewną przewagę nad sterownikiem w czasie rzeczywistym, dlatego dodaliśmy **5% margines bezpieczeństwa** na progu peak shavingu oraz raportujemy zdarzenia wyczerpania baterii między kolejnymi pikami. To jest uczciwy wstępny audyt — przed zamówieniem zawsze robimy wizję lokalną i sprawdzamy warunki przyłączenia OSD.”* |

---

## 5. Checklist Techniczny Przed Eventem
- [ ] Zdecyduj, czy przed eventem publikujemy nową wersję (po Etapach 1–4) na **Netlify** (`https://powerkeeper-analyst.netlify.app`), żeby QR kod na slajdzie 7 prowadził już do skalibrowanej wersji.
- [ ] Zapisz lokalnie na pulpicie zapasowy plik `index.html` (na wypadek braku Wi-Fi na sali).
- [ ] Przygotuj 1 prawdziwy (zanonimizowany) plik CSV 15-min w `kWh` do pokazania na żywo detekcji `kWh → ×4 kW`.
- [ ] Sprawdź kontrast rzutnika (przełącznik `Jasny / Ciemny` w górnym pasku aplikacji).
