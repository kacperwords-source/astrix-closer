// Synchronizacja zleceń: konflikt wersji między urządzeniami. Udawana baza, nic nie wychodzi do sieci.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

function db() {
  const clients = new Map(), profile = { row: null };
  return {
    clients, profile,
    prepare(sql) {
      let a = [];
      const api = {
        bind(...x) { a = x; return api; },
        async first() {
          if (sql.startsWith("SELECT data, updated_at FROM clients WHERE id = ?1")) { const r = clients.get(a[0]); return r && !r.archived ? { data: r.data, updated_at: r.updated_at } : null; }
          if (sql.startsWith("SELECT data FROM clients WHERE id = ?1")) { const r = clients.get(a[0]); return r ? { data: r.data } : null; }
          if (sql.startsWith("SELECT data FROM profile")) return profile.row ? { data: profile.row.data } : null;
          if (sql.startsWith("SELECT data, updated_at FROM profile")) return profile.row;
          throw new Error("nieobsłużone: " + sql);
        },
        async run() {
          if (sql.startsWith("INSERT INTO clients")) { if (clients.has(a[0])) return { meta: { changes: 0 } }; clients.set(a[0], { brand: a[1], data: a[2], updated_at: a[3] }); return { meta: { changes: 1 } }; }
          if (sql.startsWith("INSERT INTO profile")) { if (profile.row) return { meta: { changes: 0 } }; profile.row = { data: a[0], updated_at: a[1] }; return { meta: { changes: 1 } }; }
          if (sql.startsWith("UPDATE profile SET data")) { if (!profile.row || profile.row.updated_at !== a[2]) return { meta: { changes: 0 } }; profile.row = { data: a[0], updated_at: a[1] }; return { meta: { changes: 1 } }; }
          if (sql.startsWith("UPDATE clients SET data")) { const r = clients.get(a[3]); if (!r || r.updated_at !== a[4] || r.archived) return { meta: { changes: 0 } }; Object.assign(r, { data: a[0], brand: a[1], updated_at: a[2] }); return { meta: { changes: 1 } }; }
          throw new Error("nieobsłużone: " + sql);
        },
      };
      return api;
    },
  };
}
const env = () => ({ DB: db(), DEV_EMAIL: "test@example.com", ASSETS: { fetch: () => new Response("strona") } });
const put = (e, id, base, data, app = 5) => worker.fetch(new Request("http://localhost:8787/api/clients/" + id,
  { method: "PUT", headers: { "x-astrix": "1", "content-type": "application/json" }, body: JSON.stringify({ app, base, brand: "Fikcja TEST", data }) }), e);

test("konflikt wersji: starsza wersja z drugiego urządzenia nie nadpisuje zapisu, serwer oddaje swoją do wyboru", async () => {
  const e = env(), id = "c_konflikttest0001";
  const v1 = { f: { dMode: "useme", dBasis: "netto", dTotal: "1600", kLicVar: "" } };
  const r1 = await put(e, id, 0, v1); assert.equal(r1.status, 200); const rev1 = (await r1.json()).updated_at;
  // telefon zapisuje zmianę na bazie rev1
  const v2 = { f: { ...v1.f, kLicVar: "std15" } };
  const r2 = await put(e, id, rev1, v2); assert.equal(r2.status, 200);
  // komputer z nieaktualną wersją (rev1) próbuje zapisać: 409, nic nie nadpisane
  const r3 = await put(e, id, rev1, { f: { ...v1.f, dBasis: "brutto" } });
  assert.equal(r3.status, 409);
  const body = await r3.json();
  assert.equal(body.error, "conflict");
  assert.deepEqual(body.server.data, v2, "serwer oddaje wersję z telefonu do wyboru");
  assert.deepEqual(JSON.parse(e.DB.clients.get(id).data), v2, "zapis z telefonu nietknięty, kwota nie przeliczona na inną podstawę");
  // nowy rekord z tym samym id też nie nadpisuje
  assert.equal((await put(e, id, 0, { f: {} })).status, 409);
});

const putP = (e, base, data, app = 5) => worker.fetch(new Request("http://localhost:8787/api/profile",
  { method: "PUT", headers: { "x-astrix": "1", "content-type": "application/json" }, body: JSON.stringify({ app, base, data }) }), e);

test("starsza wersja strony: zapis odrzucony (426), nowe pola zostają", async () => {
  const e = env(), id = "c_starawersja0001";
  const nowa = { f: { dMode: "useme", kLicVar: "", kGuarDay: "", cKind: "firma_pl", dShort: "x" }, chk: { u_access: "t" } };
  const rev = (await (await put(e, id, 0, nowa)).json()).updated_at;
  // karta sprzed aktualizacji nie wysyła wersji i nie zna nowych pól
  const r = await put(e, id, rev, { f: { dMode: "useme", dShort: "zmiana ze starej karty" }, chk: {} }, null);
  assert.equal(r.status, 426);
  assert.equal((await r.json()).error, "old_app");
  assert.deepEqual(JSON.parse(e.DB.clients.get(id).data), nowa);
  // profil tak samo
  const pr = (await (await putP(e, 0, { f: { sInvite: "a@astrix-test.pl", gGuarDay: "" } })).json()).updated_at;
  assert.equal((await putP(e, pr, { f: { wName: "x" } }, 2)).status, 426);
  // wersja 3: karty sprzed autocomplete="off" (przeglądarka mogła przesunąć w nich pola)
  assert.equal((await putP(e, pr, { f: { wName: "x" } }, 3)).status, 426);
  // wersja 4: karty sprzed pakietów (nie znają dPkg, kGuarMode, kGuarPct, eRounds, gGuarPct)
  assert.equal((await putP(e, pr, { f: { wName: "x" } }, 4)).status, 426);
  assert.equal((await put(e, id, rev, { f: { dMode: "useme" }, chk: {} }, 4)).status, 426);
  assert.deepEqual(JSON.parse(e.DB.profile.row.data), { f: { sInvite: "a@astrix-test.pl", gGuarDay: "" } });
});

test("pola nieznane zapisującej stronie zostają z serwera; znane są nadpisywane", async () => {
  const e = env(), id = "c_nieznanepola001";
  const rev = (await (await put(e, id, 0, { f: { a: "1", przyszlePole: "zostaje" }, chk: { u_x: "t" }, extra: { k: 1 } })).json()).updated_at;
  assert.equal((await put(e, id, rev, { f: { a: "2" }, chk: {} })).status, 200);
  assert.deepEqual(JSON.parse(e.DB.clients.get(id).data), { f: { a: "2", przyszlePole: "zostaje" }, chk: {}, extra: { k: 1 } });
  const pr = (await (await putP(e, 0, { f: { sInvite: "a@astrix-test.pl", wName: "A" } })).json()).updated_at;
  assert.equal((await putP(e, pr, { f: { wName: "B" } })).status, 200);
  assert.deepEqual(JSON.parse(e.DB.profile.row.data).f, { sInvite: "a@astrix-test.pl", wName: "B" });
});
