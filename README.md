# Astrix Closer

Generator pakietu dokumentów zamknięcia klienta dla Astrix Web: maile na każdym etapie, umowa o dzieło z Załącznikiem nr 1, dokument zaliczkowy, protokół odbioru, rachunek końcowy, opcjonalny protokół przekazania i warianty CTA.

Działa jako jeden statyczny plik `index.html` na GitHub Pages. Dane (PESEL, numer konta, adres, dane klientów) zapisują się tylko w przeglądarce (localStorage) i nigdy nie trafiają do repozytorium.

Stan: wzór roboczy. Dopóki w ustawieniach nie jest zaznaczone zatwierdzenie przez prawnika i księgową, każdy dokument ma znak „WZÓR ROBOCZY, NIE DO WYSYŁKI”.

Zapis danych: klucz `astrix_closer_v2`. Przy pierwszym uruchomieniu dane z `astrix_closer_v1` są kopiowane, stary zapis zostaje nietknięty.
