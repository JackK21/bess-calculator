# Raport Analizy i Propozycji Zmian — PowerKeeper Analyst
**Data:** 2026-12-15 · **Wersja analizowana:** lokalna `PowerKeeper-Analyst` (po poprawkach jednostek kW/kWh) · **Status:** propozycja — nic nie zostało zmienione w kodzie

> [!IMPORTANT]
> **Wniosek główny:** Architektura jest dobra (czysty podział na 5 modułów, bilans energii domyka się co do 0,0000 kW). Natomiast **wynik finansowy jest systematycznie zawyżony** i **formuła kary OSD jest niezgodna z rozporządzeniem obowiązującym od 05.09.2026**. Zwroty 1–2 lata w 6 z 7 profili wzorcowych nie są wiarygodne. Przed dalszą dystrybucją do instalatorów należy wdrożyć poprawki P0.

---

## 1. Źródła analizy

| Ścieżka | Zakres | Raport szczegółowy |
|---|---|---|
| Audyt kodu | 33 ustalenia z numerami linii, sondy obliczeniowe | [powerkeeper_engine_audit.md](file:///C:/Users/jacek/.gemini/antigravity/brain/bcd56a98-257c-467a-8171-7731e1a2417c/powerkeeper_engine_audit.md) |
| Przepisy PL | Teksty pierwotne: Dz.U. 2026/1182, Dz.U. 2025/610, Dz.U. 2025/1066 | [pl_cni_bess_regulatory_report.md](file:///C:/Users/jacek/.gemini/antigravity/brain/368eea02-666d-47b6-a284-326ad0d948a3/pl_cni_bess_regulatory_report.md) |
| Trendy rynkowe | NREL REopt/SAM, HOMER, Gridcog, Lazard, BNEF, Sungrow, TU Wien | [bess_market_trends_report.md](file:///C:/Users/jacek/.gemini/antigravity/brain/ecae24f6-73bb-4115-a088-40eb0ff92481/bess_market_trends_report.md) |

Kluczowe ustalenia krytyczne zweryfikowałem osobiście w kodzie ([bessDispatchEngine.js#L151](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/bessDispatchEngine.js#L151), [#L206-L208](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/bessDispatchEngine.js#L206-L208), [tariffOsdEngine.js#L35-L38](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/tariffOsdEngine.js#L35-L38)).

---

## 2. Ocena architektury

| Obszar | Ocena | Uwagi |
|---|---|---|
| Podział modułów (Parser → PV → Config → Dispatch → Taryfy → Finanse) | ✅ Dobra | Czyste funkcje, łatwe do testowania |
| Bilans energii | ✅ Poprawny | Błąd maks. 0,0000 kW na 35 040 krokach; SoC wejście = wyjście |
| Sprawność | ✅ Liczona raz na kierunek | PV→bat→odbiór 0,951; sieć→bat→odbiór 0,921 |
| Koszyki opłaty mocowej K1–K4 i stawka 0,2194 PLN/kWh | ✅ Zgodne z art. 70a i URE 58/2025 | Ale sposób liczenia ΔS — niezgodny (P0-5) |
| Testy automatyczne | ❌ Brak | Tylko skrypt smoke-test (sprawdza NaN) |
| Spójność UI ↔ silnik | ❌ Rozbieżna | Zakładka prognozy ma własny model finansowy (6% vs 3,5% eskalacji itd.) |
| Wydajność | ⚠️ | 10 pełnych symulacji (~1 s) przy każdej zmianie suwaka, w wątku UI |
| Optymalizacja doboru | ❌ Brak | Macierz tylko wylicza 9 presetów, nic nie rekomenduje |

---

## 3. Zmiany obowiązkowe — P0 (błędy wpływające na wynik lub zgodność z prawem)

### P0-1. Korzyść z PV przypisana magazynowi (KRYTYCZNE)
- **Gdzie:** [bessDispatchEngine.js#L206-L208](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/bessDispatchEngine.js#L206-L208), [index.js#L360-L361](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/index.js#L360-L361)
- **Problem:** kara „przed” liczona od poboru brutto **bez PV** (`maxKwOrig`), kara „po” od poboru po PV + BESS. Zmienna `maxKwPvOnly` jest liczona, ale nieużywana.
- **Wpływ (profil 1 Wtryskarki, 100 kWh / 80 kW):**

| Scenariusz | Uniknięta kara/rok | Zwrot BESS |
|---|---|---|
| Sam BESS (bez PV) | 8 217 PLN | 3,7 lat |
| BESS + PV 100 kWp (obecny raport) | 143 778 PLN | 1,0 rok |
| Samo PV | 3 309 PLN | — |

- **Zmiana:** oszczędności „BESS-only” liczyć względem scenariusza **„samo PV”** (`maxKwPvOnly`); `maxKwOrig` tylko dla wyniku łącznego PV+BESS. W raporcie pokazać 3 kolumny: Bez inwestycji / Samo PV / PV + BESS.
- **Uzasadnienie:** standard atrybucji w narzędziach typu REopt/Gridcog — każda technologia oceniana względem scenariusza bez niej. [Źródło: raport trendów, sekcja 1]

### P0-2. Formuła kary OSD niezgodna z nowym rozporządzeniem
- **Gdzie:** [tariffOsdEngine.js#L35-L38](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/tariffOsdEngine.js#L35-L38), [powerkeeper_specs.md#L35-L36](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/references/powerkeeper_specs.md#L35-L36)
- **Stan prawny:** rozporządzenie z 29.11.2022 (Dz.U. 2022/2505) **uchylone 05.09.2026**. Obowiązuje **Dz.U. 2026 poz. 1182, §53**:
  - Licznik z rejestracją 15-min/godzinową: $$\text{Opłata} = \text{SSVn} \times \sum_{10\ \text{największych}} \Delta P_{\text{godz}}$$
  - Licznik bez rejestracji: $\text{SSVn} \times 10 \times \Delta P_{\max}$ (obecna formuła aplikacji)
  - Przekroczenie wyznaczane dla każdej godziny ze średnich 15-minutowych; naliczane za każdy miesiąc.
  - [Źródło: https://api.sejm.gov.pl/eli/acts/DU/2026/1182/text.pdf, §53 ust. 2–4]
- **Wpływ:** obecna formuła (10 × max) ≥ suma 10 największych → **zawyża** karę „przed”, szczególnie w miesiącach z mniej niż 10 przekroczeniami lub z jednym pikiem.
- **Zmiana:** zbierać 10 największych godzinowych przekroczeń w miesiącu (godzina = maks. średnia 15-min w danej godzinie minus Pumowna); przełącznik **„Typ licznika: z rejestracją profilu / bez rejestracji”** (domyślnie: z rejestracją). Zaktualizować `powerkeeper_specs.md`, Help i raport PDF.

### P0-3. Błędny scenariusz bazowy („klient płaci karę w nieskończoność”)
- **Gdzie:** [index.js#L386-L393](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/index.js#L386-L393)
- **Problem:** racjonalny klient zamiast płacić kary podniósłby moc umowną. Profil 1: ~52 kW × 25,4 PLN × 12 ≈ **15,9 tys. PLN/rok** zamiast 143,8 tys. PLN „uniknionych kar”.
- **Zmiana:** dla obu scenariuszy (bez BESS i z BESS) znaleźć **optymalną moc umowną** minimalizującą `Pumowna × SSVn × 12 + kary(Pumowna)`. Korzyść z peak shavingu = różnica kosztów. Uwzględnić **+10% składnika stałego** przy obniżeniu mocy umownej za zgodą OSD (§54 ust. 2 Dz.U. 2026/1182).
- **Dodatkowo:** obecna logika „oszczędności na mocy umownej” ([index.js#L390-L393](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/index.js#L390-L393)) przypisuje BESS zapas mocy istniejący wcześniej → do usunięcia na rzecz powyższej optymalizacji.

### P0-4. Brak wspólnego limitu mocy falownika hybrydowego
- **Gdzie:** [bessDispatchEngine.js#L112-L118](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/bessDispatchEngine.js#L112-L118), [pvPlantEngine.js#L116](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/pvPlantEngine.js#L116)
- **Problem:** PV (do 0,92 × kWp) i rozładowanie baterii (do mocy falownika) sumują się niezależnie. PV 100 kWp + SH80CX daje 172 kW AC — sprzeczne z [powerkeeper_specs.md#L6](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/references/powerkeeper_specs.md#L6) („łączna moc AC sztywno ograniczona mocą inwertera”).
- **Zmiana:** `rozładowanie ≤ moc_falownika − PV_AC` gdy PV podłączone do hybrydy; opcja „PV na osobnym falowniku (AC-coupled)” dla istniejących instalacji.

### P0-5. Opłata mocowa: ΔS liczone niezgodnie z ustawą
- **Gdzie:** [index.js#L312-L320](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/index.js#L312-L320), [tariffOsdEngine.js#L45-L104](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/tariffOsdEngine.js#L45-L104)
- **Stan prawny (art. 70a ustawy o rynku mocy, t.j. Dz.U. 2025 poz. 610):**
  - ΔS wyznaczane **dla każdej doby** (00:00–23:59), nie raz dla całego okresu.
  - Godziny pozaszczytowe = pozostałe godziny **dni roboczych Pn–Pt z wyłączeniem świąt** (weekendy nie wchodzą do średniej).
  - Szczyt 07:00–22:00 w dni robocze bez świąt; weekendy i święta bez opłaty.
  - [Źródło: https://api.sejm.gov.pl/eli/acts/DU/2025/610/text.pdf, art. 70a ust. 1–5]
- **Obecnie:** jedno ΔS dla całego zbioru, średnia pozaszczytowa zawiera weekendy, brak kalendarza świąt.
- **Zmiana:** klasyfikacja K1–K4 per dzień roboczy, opłata dzienna = A × kWh szczytowe × stawka; polski kalendarz świąt (wspólny moduł); od 2027 stawki **kwartalne** jako tabela parametrów (wartości 2027 do potwierdzenia w BIP URE przed wpisaniem).
- **Szansa produktowa:** ładowanie nocne w dni robocze podnosi średnią pozaszczytową → obniża ΔS → realna dźwignia K1/K2. Warto dodać opcjonalną strategię dispatchu „cel: ΔS < 5%”.

### P0-6. Usługi sieciowe nieosiągalne dla tej skali
- **Gdzie:** [tariffOsdEngine.js#L169-L204](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/tariffOsdEngine.js#L169-L204)
- **Obecnie:** DSR + Rynek Mocy (współczynnik 0,85, 180 PLN/kW) + FCR sumowane na tych samych kW, na dodatek do peak shavingu.
- **Stan prawny:**
  - Rynek Mocy: jednostka ≥ 2 MW (agregacja 2–50 MW, każda ≤ 10 MW), zdolność dostawy ≥ 4 h; **współczynnik korekcyjny dla magazynów 2030 = 13,39%** (bez podziału na czas trwania). [Źródło: Dz.U. 2025 poz. 1066 §10 pkt 9; ustawa o rynku mocy art. 16, 19]
  - DSR w PL to w praktyce produkt Rynku Mocy → DSR + RM na tych samych MW = podwójne liczenie.
  - FCR wymaga ciągłej dostępności symetrycznej → konflikt z peak shavingiem.
- **Zmiana:** domyślnie wyłączone; bramka kwalifikacji (moc/energia, E/P ≥ 4 h, tylko przez agregatora); usługi wzajemnie wykluczające się lub z jawną rezerwacją kW/kWh w dispatchu; współczynnik 13,39% (2030) jako parametr; prowizja agregatora; bez eskalacji przychodów.

### P0-7. Annualizacja danych
- **Gdzie:** [index.js#L343-L344](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/index.js#L343-L344)
- **Problem:** 330–365 dni → brak skalowania (−7% przy 340 dniach); > 365 dni → sumowanie zamiast uśredniania (plik 2-letni = podwójne „roczne” zużycie i oszczędności); kary skalowane ×12/liczba miesięcy niezależnie od energii.
- **Zmiana:** zawsze skala 365/dni; dla > 365 dni średnia roczna; ostrzeżenie < 330 dni; kary liczone tylko z obserwowanych miesięcy kalendarzowych.

### P0-8. Limit ładowania przekraczany i ukryte straty
- **Gdzie:** [bessDispatchEngine.js#L151](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/bessDispatchEngine.js#L151), [index.js#L410-L411](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/index.js#L410-L411)
- **Problem:** `Math.max(chargeLimitKw, 0,85 × Pc)` → ładowanie 90 kW przy limicie 80 kW. `Math.max(0, …)` ukrywa straty sprawności; przy wyłączonym arbitrażu koszt doładowania z sieci znika z wyniku.
- **Zmiana:** `Math.min(...)`; różnica kosztu energii ze znakiem, zawsze wliczana.

### P0-9. Tryb „dane klienta” podwójnie liczy PV
- **Gdzie:** [pvPlantEngine.js#L224-L229](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/src/engine/pvPlantEngine.js#L224-L229)
- **Problem:** gdy eksport = 0 w danym kroku, dodawane jest PV analityczne — a pobór OSD jest już pomniejszony o autokonsumpcję PV.
- **Zmiana:** w trybie `client_actual` pobór traktować jako netto; brak fallbacku per krok (fallback tylko gdy plik w ogóle nie ma kolumny eksportu, z ostrzeżeniem).

---

## 4. Zmiany zalecane — P1 (realizm i wiarygodność)

| ID | Zmiana | Uzasadnienie | Źródło |
|---|---|---|---|
| P1-1 | **Korekta za idealną wiedzę o przyszłości:** margines bezpieczeństwa progu peak shavingu (np. cel = Pumowna × 0,95) + wskaźnik „realizm sterowania” | Teza TU Wien (2026): sterowanie regułowe uzyskało −92%, optymalizacja na naiwnych prognozach −56% oszczędności vs perfect foresight; przegląd literatury: −9,8 do −17,4% | Raport trendów, sekcja 1 |
| P1-2 | **Kontrola ciągów pików:** czy bateria zdąży się doładować między kolejnymi pikami tego samego dnia; raport „energia ponad progiem na zdarzenie” (P95) | Bez PV profil 1 spada do 10% SoC o 19:00 każdego dnia — dobór oparty na pojedynczym piku jest zbyt optymistyczny | Audyt F-01, raport trendów sekcja 2 |
| P1-3 | **Doładowanie 3B tylko poza oknem 7–22 dni roboczych** lub w tanich godzinach | Obecnie ładuje w szczycie opłaty mocowej i drogiej strefie | Audyt F-12 |
| P1-4 | **Dispatch świadomy cen** (ładowanie < p25, rozładowanie > p75 netto po stratach); arbitraż nie w weekendy dla B22/B23 | Ceny `priceKwhNight/Peak` są w dispatchu nieużywane | Audyt F-14 |
| P1-5 | **Strefy taryfowe B22/B23 zgodne z taryfami OSD** (B22 = 2 strefy, B23 = 3 strefy, sezon lato/zima, święta) jako tabela per OSD | Obecnie B22 ma 3 poziomy, B23 — 4 | Audyt F-15 |
| P1-6 | **Model finansowy:** usunąć minimalny zwrot 1,0 roku; dodać IRR, zdyskontowany okres zwrotu, CIT 19% + amortyzacja, wartość rezydualna, wymiana PCS/augmentacja; stopa dyskontowa jako parametr | Nagłówek kodu deklaruje IRR, którego nie ma; zwrot „1 rok” maskuje nierealne wyniki | Audyt F-10; REopt: wymiana falownika/baterii w roku 10 |
| P1-7 | **Realne sprawności i potrzeby własne:** RTE AC-AC ~0,88–0,90 (z HVAC/BMS) zamiast 0,921; potrzeby własne w kWh/dobę | REopt domyślnie 0,96 × 0,975 × 0,96 ≈ 0,899; NREL ~85%; Sungrow PowerStack 200CS: 90% (dane producenta) | Raport trendów, sekcja 4 |
| P1-8 | **Degradacja wg gwarancji:** krzywa SoH, limit cykli/przepustowości; oszczędności z peak shavingu przeliczane przy zdegradowanej pojemności (nie liniowe 1,8%) | Gwarancja ST255CS: 5 lat std., rozszerzalna do 10–15 lat, do 8 760 cykli, 65–70% retencji (dokumenty dystrybutora) | Raport trendów, sekcja 3 |
| P1-9 | **Wycena eksportu PV:** ≤ 50 kW net-billing (RCE, ceny ujemne → 0), > 50 kW sprzedaż rynkowa | Eksport wyceniany na 0 PLN → zaniżone PV, zawyżony BESS | Raport przepisów, sekcja 5 |
| P1-10 | **Jedno źródło prawdy dla finansów:** usunąć osobny model z zakładki prognozy (App.jsx 808–858) lub zasilać go z silnika; usunąć domyślne 15 000 PLN „uniknięte przestoje” | Rozbieżne założenia między widokami podważają zaufanie | Audyt F-19 |
| P1-11 | **Kontrola wiarygodności jednostki:** gdy szczyt pliku ≈ 1/4 mocy umownej → ostrzeżenie „prawdopodobnie kWh”; źródło `metadata_hint` oznaczać jako niepewne | Domknięcie poprawki kW/kWh z dzisiejszej sesji | Audyt F-23 |

---

## 5. Zmiany rozwojowe — P2 (architektura, UX, raporty)

| ID | Zmiana | Uzasadnienie |
|---|---|---|
| P2-1 | **Testy automatyczne (Vitest):** niezmiennik bilansu energii, formuła §53, koszyki ΔS per dzień, annualizacja, jednostki | Każda z poprawek P0 wymaga testu regresji |
| P2-2 | **Optymalizator doboru:** rekomendacja „najmniejszy CAPEX przy karze = 0” oraz „maks. NPV”; NPV/IRR w każdym wierszu macierzy | Obecnie macierz tylko wylicza presety |
| P2-3 | **Wydajność:** tryb „lite” bez danych wykresu dla macierzy, Web Worker, debounce suwaków | 10 symulacji ~1 s przy każdej zmianie |
| P2-4 | **Raport bankowy:** arkusz założeń, P50/P90 oszczędności, analiza wrażliwości (tornado: stawka SSVn, ceny, RTE, degradacja), krzywa degradacji | Standard raportów profesjonalnych narzędzi |
| P2-5 | **Tabela parametrów prawnych z datą obowiązywania** (stawki opłaty mocowej kwartalne 2027, SSVn per OSD, zmiana rozporządzenia 05.09.2026) | Przepisy zmieniają się co rok |
| P2-6 | **Flagi zgodności:** > 50 kW → wpis do rejestru magazynów OSD, typ NC RfG (A < 200 kW, B < 10 MW), > 10 MW koncesja | Wartość dla instalatorów przy przygotowaniu dokumentacji |
| P2-7 | **Porządki:** usunąć „bonus DC 6,5%” z UI (już zawarty w sprawności), ujednolicić 3 zestawy cen domyślnych, kurs EUR w jednym miejscu, domyślny PPE = brak, poprawka parsera „1.234,56” | Drobne błędy osłabiające wiarygodność |

---

## 6. Korekty do bazy wiedzy produktowej

| Temat | Obecnie w aplikacji / specs | Ustalenie | Pewność |
|---|---|---|---|
| Produkt PowerKeeper | — | Istnieje (rodzina Keeper, komunikat Sungrow 18.11.2026; nowy PowerKeeper Lite); moduły **12,5 kWh**; 50–125 kW / 50–1000 kWh | Wysoka |
| Falowniki | SH50CX / SH80CX / SH125CX | Potwierdzone; ponadto **SH100CX, SH110CX** oraz nowe **SH30/40/50CX-P2** | Wysoka |
| „< 10 ms DSO Guard” | Czas reakcji peak shavingu | Sungrow publikuje < 10 ms jako **czas przełączenia ATS (backup on/off-grid)**, nie jako czas reakcji peak shavingu. Kara liczona jest ze średnich 15-min, więc czas reakcji w ms nie jest kluczowym argumentem | Wysoka |
| Formuła kary | ΔP_max × SSVn × 10 | Dz.U. 2026/1182 §53 (patrz P0-2) | Zweryfikowane |
| Sprawności 0,975 / 0,945 | Na kierunek | Brak w karcie katalogowej — do potwierdzenia u producenta | Niezweryfikowane |
| Stawki SSVn OSD 2026 (PGE 25,40 itd.) | Na sztywno w kodzie | Pierwotne taryfy niedostępne; dane wtórne niespójne → **parametr użytkownika** z adnotacją „wpisz z faktury” | Niezweryfikowane |

---

## 7. Plan wdrożenia (lokalnie, bez publikacji na Netlify do akceptacji)

```mermaid
flowchart LR
  E1["Etap 1: Testy + P0-2, P0-7, P0-8, P0-9"] --> E2["Etap 2: P0-1, P0-3, P0-4 (atrybucja i baseline)"]
  E2 --> E3["Etap 3: P0-5, P0-6 (opłata mocowa, usługi)"]
  E3 --> E4["Etap 4: P1 (realizm, finanse, taryfy)"]
  E4 --> E5["P2 wg priorytetów"]
```

| Etap | Zakres | Weryfikacja |
|---|---|---|
| 1 | Vitest + szybkie poprawki formuł (kara §53, annualizacja, `min` limitu ładowania, straty, tryb client_actual) | Testy jednostkowe + porównanie 7 profili przed/po |
| 2 | Atrybucja PV vs BESS, optymalna moc umowna, limit falownika | Profil 1: zwrot BESS-only ~3–4 lata zamiast 1,0 (oczekiwane) |
| 3 | ΔS per dzień + święta, usługi sieciowe z bramką kwalifikacji | Testy na kalendarzu 2026 |
| 4 | Margines peak shavingu, ciągi pików, ceny, finanse (IRR, CIT), RTE, degradacja | Analiza wrażliwości na 7 profilach |

> [!WARNING]
> **Po Etapie 2 wyniki wszystkich profili wzorcowych spadną** (zwroty wydłużą się). To jest efekt zamierzony — obecne wartości są zawyżone. Zalecam poinformować zaufanych instalatorów, którzy dostali wersję z Netlify, że trwa kalibracja.

---

## 8. Decyzje do podjęcia przez Ciebie

1. **Formuła kary:** domyślnie „licznik z rejestracją profilu” (§53 ust. 3 pkt 1 — suma 10 największych) z możliwością przełączenia na 10 × max? *(rekomendacja: tak)*
2. **Scenariusz bazowy:** czy wynik główny ma porównywać z optymalną mocą umowną bez BESS (rekomendacja), czy pokazywać oba warianty (z karami / z podniesioną mocą)?
3. **Usługi sieciowe:** ukryć dla systemów < 2 MW, czy zostawić jako opcję „przez agregatora” z ostrzeżeniem?
4. **Komunikat „< 10 ms”:** przeredagować na „przełączenie zasilania awaryjnego < 10 ms” zgodnie z publikacją Sungrow?
5. **Kolejność:** zaczynamy od Etapu 1?

---

## 9. Główne źródła
- Dz.U. 2026 poz. 1182 (rozporządzenie taryfowe, §32, §53, §54): https://api.sejm.gov.pl/eli/acts/DU/2026/1182/text.pdf
- Ustawa o rynku mocy, t.j. Dz.U. 2025 poz. 610 (art. 16, 19, 70a, 74): https://api.sejm.gov.pl/eli/acts/DU/2025/610/text.pdf
- Parametry aukcji 2030, Dz.U. 2025 poz. 1066 (współczynnik 13,39%): https://api.sejm.gov.pl/eli/acts/DU/2025/1066/text.pdf
- Stawka opłaty mocowej 2026 (URE Informacja 58/2025) — częściowo zweryfikowane, ure.gov.pl
- Trendy (REopt, SAM, HOMER, Gridcog, Lazard, BNEF, TU Wien, Sungrow) — pełna lista URL w [bess_market_trends_report.md](file:///C:/Users/jacek/.gemini/antigravity/brain/ecae24f6-73bb-4115-a088-40eb0ff92481/bess_market_trends_report.md)
