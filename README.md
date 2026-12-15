# Astrix Closer

Generator pakietu dokumentów zamknięcia klienta dla Astrix Web: maile na każdym etapie, umowa o dzieło z Załącznikiem nr 1, dokument zaliczkowy, protokół odbioru, rachunek końcowy, opcjonalny protokół przekazania i warianty CTA.

Działa jako jeden statyczny plik `index.html` na GitHub Pages. Dane (PESEL, numer konta, adres, dane klientów) zapisują się tylko w przeglądarce (localStorage) i nigdy nie trafiają do repozytorium.

Stan: wzór roboczy. Dopóki w ustawieniach nie jest zaznaczone zatwierdzenie przez prawnika i księgową, każdy dokument ma znak „WZÓR ROBOCZY, NIE DO WYSYŁKI”.

Zapis danych: klucz `astrix_closer_v2`. Przy pierwszym uruchomieniu dane z `astrix_closer_v1` są kopiowane, stary zapis zostaje nietknięty.

PDF-y powstają w przeglądarce, bez okna drukowania i bez wysyłania danych na serwer: biblioteka [pdfmake 0.3.16](https://github.com/bpampuch/pdfmake) (licencja MIT, `vendor/pdfmake-LICENSE.txt`) i font Tinos (SIL Open Font License, `vendor/fonts/OFL.txt`). Biblioteka wczytuje się dopiero przy pierwszym PDF-ie. Przycisk „Drukuj” zostaje jako zapas.

Pakiet startowy: mail startowy, umowa z Załącznikiem nr 1 i dokument zaliczkowy z tych samych danych. Po zmianie danych pakiet jest oznaczany jako nieaktualny. Na telefonie przycisk „Udostępnij” przekazuje PDF-y i treść do Gmaila albo Poczty, wysyłkę zawsze robi się ręcznie. Poza trybem testowym pakiet wymaga zatwierdzonego wzoru i braku błędów w kontroli.
