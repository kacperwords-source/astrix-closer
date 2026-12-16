# Astrix Closer

Generator pakietu dokumentów zamknięcia klienta dla Astrix Web: maile na każdym etapie, umowa o dzieło z Załącznikiem nr 1, dokument zaliczkowy, protokół odbioru, rachunek końcowy, opcjonalny protokół przekazania i warianty CTA.

Działa jako jeden plik `index.html` w dwóch trybach:
- **GitHub Pages (obecnie)**: wszystko lokalnie w przeglądarce (localStorage), nic nie trafia do repozytorium.
- **Cloudflare (Etap C)**: ta sama strona plus Worker z logowaniem Cloudflare Access, wspólną historią telefonu i komputera (baza D1), numeracją AW/RRRRMMDD/NN bez duplikatów i szkicami odpowiedzi w Gmailu z PDF-ami: apka szuka rozmowy z klientem w kilku skrzynkach Workspace i tworzy szkic w tym samym wątku, nigdy nie wysyła sama. Konta i uruchomienie krok po kroku: [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md). Kod: `worker/`, baza: `migrations/`, testy: `npm test`.

Dane firmy po NIP pobiera przycisk przy polu NIP z Wykazu podatników VAT Ministerstwa Finansów (bez klucza, w obu trybach).

Stan: wzór roboczy. Dopóki w ustawieniach nie jest zaznaczone zatwierdzenie przez prawnika i księgową, każdy dokument ma znak „WZÓR ROBOCZY, NIE DO WYSYŁKI”.

Zapis danych: klucz `astrix_closer_v2`. Przy pierwszym uruchomieniu dane z `astrix_closer_v1` są kopiowane, stary zapis zostaje nietknięty.

PDF-y powstają w przeglądarce, bez okna drukowania i bez wysyłania danych na serwer: biblioteka [pdfmake 0.3.16](https://github.com/bpampuch/pdfmake) (licencja MIT, `vendor/pdfmake-LICENSE.txt`) i font Tinos (SIL Open Font License, `vendor/fonts/OFL.txt`). Biblioteka wczytuje się dopiero przy pierwszym PDF-ie. Przycisk „Drukuj” zostaje jako zapas.

Pakiet startowy: mail startowy, umowa z Załącznikiem nr 1 i dokument zaliczkowy z tych samych danych. Po zmianie danych pakiet jest oznaczany jako nieaktualny. Na telefonie przycisk „Udostępnij” przekazuje PDF-y i treść do Gmaila albo Poczty, wysyłkę zawsze robi się ręcznie. Poza trybem testowym pakiet wymaga zatwierdzonego wzoru i braku błędów w kontroli.

Dane firmy ze strony sklepu (tylko wersja na Cloudflare): przycisk „Pobierz dane firmy ze strony” pod adresem sklepu. Serwer pobiera stronę główną, kontakt, regulamin, politykę prywatności i stronę o firmie, przeglądarka szuka na nich NIP, REGON, KRS i nazwy sprzedawcy, a serwer sprawdza je w Białej liście VAT i KRS. Pola formularza wypełniają tylko dane z rejestrów i dopiero po zatwierdzeniu; adres ze strony (np. do zwrotów) nigdy nie trafia do umowy, a sprzeczności między źródłami są pokazane. CEIDG nie jest podłączony (wymaga klucza API), dla jednoosobowych firm spoza Białej listy apka odsyła do wyszukiwarki CEIDG. Kod: `worker/company.js`.

Model rozliczenia per zlecenie (sekcja 3): **Useme** (domyślny dla nowych zleceń) albo **bezpośrednie** (dotychczasowe umowa, zaliczka, rachunki, protokoły). Zlecenie zapisane przed tą zmianą bez pola trybu zostaje bezpośrednie. W Useme: cena z jawną podstawą netto albo brutto (VAT 23% roboczo, liczony w groszach), zgoda klienta z datą i źródłem, osobne etapy przebiegu, maile w wariancie Useme, maile pomocnicze (brakujące dane, propozycja rozliczenia), zakładka „Opis do Useme” (tytuł i opis do skopiowania) i pakiet startowy bez PDF-ów. Własna umowa, zaliczka, protokół odbioru, rachunek końcowy i protokół przekazania są w Useme ukryte, a serwer odrzuca szkic z załącznikami dla zlecenia w trybie Useme. Wspólne ustalenia z Useme (sekcja 0, „Do potwierdzenia”) mają status, treść, źródło i datę; przy zleceniu można zapisać wyjątek. Nierozstrzygnięte nie blokują podglądu, testów ani maili pomocniczych, tylko wersję finalną (poza trybem testowym). Gwarancje, terminy i lista wyłączeń z sekcji 0 to wartości domyślne: zlecenie zapisuje własną kopię. Czyste funkcje: `useme.js`, testy: `test/useme.test.mjs`. Nic nie tworzy się w Useme automatycznie.
