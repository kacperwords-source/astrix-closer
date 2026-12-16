// Tryb rozliczenia przez Useme: czyste funkcje bez DOM i sieci.
// W przeglądarce zwykły <script> (globalThis.USEME), w testach node ładowany przez vm.
(function (root) {
  "use strict";
  const RATE = 23; // robocza stawka VAT dla krajowej usługi; kwoty porównujesz z Useme przed zatwierdzeniem

  // Kwoty w groszach. Wyliczana strona zaokrąglana do pełnego grosza (od połowy w górę), VAT = brutto - netto.
  // Podstawa jest zawsze jawna: bez niej nic nie liczymy.
  function vat(amount, basis, rate = RATE) {
    if (!Number.isInteger(amount) || amount <= 0) return null;
    if (basis === "netto") { const gross = Math.round(amount * (100 + rate) / 100); return { net: amount, vat: gross - amount, gross, basis, rate }; }
    if (basis === "brutto") { const net = Math.round(amount * 100 / (100 + rate)); return { net, vat: amount - net, gross: amount, basis, rate }; }
    return null;
  }

  function money(c) {
    const neg = c < 0; c = Math.abs(c);
    const zl = Math.floor(c / 100), gr = c % 100;
    return (neg ? "-" : "") + zl.toLocaleString("pl-PL") + (gr ? "," + String(gr).padStart(2, "0") : "") + " zł";
  }

  // Odwołania do własnej umowy. Znany zwrot zamieniamy, reszty nie usuwamy po cichu: idzie do sprawdzenia.
  const KNOWN = [
    [/zgodnie z listą komponentów w Załączniku nr 1/gi, "zgodnie z poniższą listą uzgodnionych komponentów"],
    [/\s*\(Załącznik nr 1\)/gi, ""],
  ];
  const SUSPECT = /§|Załącznik|\bumow[aąeyi]\w*/i;
  function cleanRefs(text) {
    let t = String(text || "");
    for (const [re, to] of KNOWN) t = t.replace(re, to);
    return { text: t, suspect: SUSPECT.test(t) };
  }

  // Sprzeczności między zaznaczonym zakresem a komponentami. Każda wymaga rozstrzygnięcia przed finalizacją.
  function collisions(scope, comp) {
    const on = (list, id) => list.some(x => x.id === id && x.on);
    const out = [];
    if (on(scope, "s3") && !on(comp, "K3")) out.push("W zakresie jest tabela rozmiarów i rekomendacja kroju, ale komponent K3 nie jest zaznaczony.");
    if (!on(scope, "s3") && on(comp, "K3")) out.push("Komponent K3 (tabela rozmiarów) jest zaznaczony, ale pozycja zakresu o rozmiarówce jest odznaczona.");
    if (on(scope, "s4") && !on(comp, "K4") && !on(comp, "K13")) out.push("W zakresie jest sekcja opinii, ale nie zaznaczono komponentu K4 ani K13.");
    if (!on(scope, "s4") && (on(comp, "K4") || on(comp, "K13"))) out.push("Komponent opinii (K4 albo K13) jest zaznaczony, ale pozycja zakresu o opiniach jest odznaczona.");
    if (on(scope, "s2") && !comp.some(x => x.on)) out.push("Zakres obejmuje komponenty CRO, ale żaden komponent nie jest zaznaczony.");
    return out;
  }

  // Ustalenie z sekcji „Do potwierdzenia” jest rozstrzygnięte, gdy ma status, treść, źródło i datę,
  // albo gdy przy zleceniu zapisano indywidualny wyjątek.
  function resolved(row, exception) {
    if (String(exception || "").trim()) return true;
    if (!row || !["ok", "na"].includes(row.st)) return false;
    return !!(String(row.txt || "").trim() && String(row.src || "").trim() && row.date);
  }

  const bullets = a => a.map(x => "• " + x).join("\n");
  // Tytuł i opis zlecenia do Useme. Brakujące wartości przychodzą jako znaczniki ⟦…⟧ z formularza.
  function describe(o) {
    const flags = [];
    const fix = a => a.map(x => { const r = cleanRefs(x); if (r.suspect) flags.push(r.text); return r.text; });
    const scope = fix(o.scope), comp = o.comp ? fix(o.comp) : null;
    const title = "Przeprojektowanie i wdrożenie karty produktu - " + o.shop;
    const parts = [
      "Przedmiot zlecenia",
      `Przeprojektowanie i wdrożenie karty produktu w sklepie internetowym ${o.site}, działającym na platformie ${o.plat}.`,
      `Rezultatem zlecenia będzie indywidualnie zaprojektowana i wdrożona karta produktu wraz z uzgodnionymi elementami optymalizacji sprzedaży.\nKarty produktów objęte wdrożeniem: ${o.cards}.`,
      "Zakres prac\n" + bullets(scope),
    ];
    if (comp) parts.push("Uzgodnione komponenty\n" + bullets(comp));
    parts.push(
      "Poza zakresem zlecenia\n" + bullets(fix(o.out)),
      `Wynagrodzenie i płatność\nCena: ${o.price}. Płatność w całości za pośrednictwem Useme przed rozpoczęciem realizacji.`,
      `Termin realizacji\n${o.days} dni roboczych od zawarcia umowy, zabezpieczenia płatności przez Useme oraz otrzymania niezbędnych dostępów do sklepu, licząc od spełnienia ostatniego z tych warunków.`,
      "Gwarancje\n" + [o.guar, `Informacja o postępach prac co ${o.status} godzin.`, `${o.fix} dni poprawek od publikacji, w ramach uzgodnionego zakresu.`].filter(Boolean).join("\n"),
      "Dostępy\nZamawiający zapewnia wykonawcy dostęp do sklepu w zakresie niezbędnym do realizacji zlecenia, bez przekazywania własnych haseł.",
      "Prawa autorskie\n" + o.license,
    );
    return { title, body: parts.join("\n\n"), flags };
  }

  const LICENSE_DRAFT = "Licencja niewyłączna na korzystanie z wdrożenia i jego modyfikowanie, bez dodatkowych opłat abonamentowych, na uzgodnionych warunkach zgodnych z regulaminem Useme. Wykonawca zachowuje prawa do własnej biblioteki komponentów wielokrotnego użytku. Elementy osób trzecich podlegają właściwym dla nich licencjom.";

  root.USEME = { RATE, vat, money, cleanRefs, collisions, resolved, describe, LICENSE_DRAFT };
})(globalThis);
