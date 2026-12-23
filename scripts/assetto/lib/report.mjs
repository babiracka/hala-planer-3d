/** The report for a person, in Polish. All text from the mod goes through `clean` */
import { clean } from './mod.mjs';

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2).replace('.', ',')} MB`;
const count = (n) => Math.round(n).toLocaleString('pl-PL');
const show = (v) => (Array.isArray(v) ? (v.length > 12 ? `${v.length} punktów` : v.join(' / ')) : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} ${x}`).join(', ') : String(v));

const LABELS = {
  lakier: 'Lakier', szyba: 'Szyby', opona: 'Opony', felga: 'Felgi', tarcza: 'Tarcze hamulcowe', zacisk: 'Zaciski', kierownica: 'Kierownica',
  lampa_biala: 'Lampy białe', lampa_czerwona: 'Lampy czerwone', lampa_pomaranczowa: 'Kierunkowskazy', klosz_przod: 'Klosze z przodu', klosz_tyl: 'Klosze z tyłu',
  lusterko: 'Szkła lusterek', wnetrze: 'Wnętrze', zawieszenie: 'Zawieszenie',
};
/** Without these the car looks or works badly; the inner lists mean "any of" */
const NEEDED = [['lakier'], ['szyba'], ['opona'], ['felga'], ['kierownica'], ['klosz_przod', 'lampa_biala'], ['klosz_tyl', 'lampa_czerwona']];

/** Material names with their triangle counts, the biggest first */
function materials(meshes, limit) {
  const sums = new Map();
  for (const m of meshes) sums.set(m.material.name, (sums.get(m.material.name) ?? 0) + m.node.idx.length / 3);
  const all = [...sums].sort((a, b) => b[1] - a[1]);
  const text = all.slice(0, limit).map(([n, t]) => `${clean(n, 60)} (${count(t)})`);
  return text.join(', ') + (all.length > limit ? ` i ${all.length - limit} innych` : '');
}

export function writeReport({ mod, before, popup, data, drive, sorted, skipped, kept, parts, textures, warnings, thinned, glbSize, side, engineGuessed }) {
  const lines = [];
  const head = (t) => lines.push('', t, '-'.repeat(t.length));
  const ui = mod.ui ?? {};
  const has = (c) => kept.some((m) => m.category === c);
  const guessed = new Map(sorted.guesses.map((g) => [g.part, g.material]));

  lines.push(`RAPORT KONWERSJI: ${clean(ui.name) || clean(mod.folder)}`);
  lines.push(`Model: ${clean(mod.model.name)} (${mod.model.why})`);

  head('Do sprawdzenia');
  const missing = NEEDED.filter((any) => !any.some(has)).map((any) => any.map((c) => LABELS[c].toLowerCase()).join(' lub '));
  const todo = [...warnings];
  if (missing.length) todo.push(`Nie rozpoznano: ${missing.join('; ')}. Wskaż je w pliku poprawek (--poprawki).`);
  for (const [part, material] of guessed) todo.push(`Zgadywane, nie wynika z nazw: ${part} = "${clean(material, 60)}".`);
  if (!mod.hasData) todo.push(mod.hasAcd ? 'Dane jazdy są spakowane w data.acd. Narzędzie ich nie rozpakowuje: użyto ui_car.json i wartości domyślnych.' : 'Mod nie ma folderu data/: użyto ui_car.json i wartości domyślnych.');
  if (mod.uiBroken && !mod.ui) todo.push('Pliku ui/ui_car.json nie da się odczytać.');
  if (engineGuessed) todo.push('Układ silnika (np. R6, V8) nie wynika z opisu: wpisano R4.');
  lines.push(...(todo.length ? todo.map((t) => `- ${t}`) : ['- Nic, wszystko rozpoznane.']));

  head('Autor i licencja');
  lines.push(`Autor: ${clean(ui.author) || 'nie podano'}`, `Wersja: ${clean(ui.version) || 'nie podano'}`);
  if (ui.url) lines.push(`Adres: ${clean(ui.url)}`);
  if (typeof ui.license === 'string') lines.push(`Licencja: ${clean(ui.license)}`);
  for (const n of mod.notes) lines.push(`Z pliku ${n.name}:`, ...n.text.map((l) => `  | ${l}`));
  if (!mod.notes.length && !ui.license) lines.push('Brak pliku z licencją.');
  lines.push('Repozytorium gry jest publiczne: przed dodaniem auta potrzebna jest zgoda autora albo licencja, która na to pozwala.');

  head('Rozmiar');
  lines.push(`Przed: ${mb(mod.model.size)}, ${count(thinned.before)} trójkątów, ${before.textures} plików tekstur (${mb(before.bytes)})`);
  lines.push(`Po:    ${mb(glbSize)}, ${count(thinned.after)} trójkątów, ${parts.length} materiałów, ${new Set(parts.filter((p) => p.picture).map((p) => p.picture.key)).size} plików tekstur${side ? ` do ${side} px` : ''}`);
  if (thinned.error) lines.push(`Największe odchylenie kształtu: około ${(thinned.error * 1000).toFixed(1).replace('.', ',')} mm`);
  const w = data.model.wymiaryM;
  lines.push(`Wymiary: ${w.dlugosc} × ${w.szerokosc} × ${w.wysokosc} m (z lusterkami ${w.szerokoscZLusterkami} m), rozstaw osi ${data.model.rozstawOsiM ?? 'nieznany'} m`);

  head('Rozpoznane części (materiał w modzie i liczba trójkątów przed odchudzeniem)');
  for (const [category, label] of Object.entries(LABELS)) {
    const own = kept.filter((m) => m.category === category);
    lines.push(`${label}: ${own.length ? materials(own, 8) : 'brak'}`);
  }
  lines.push(`Podnoszone lampy: ${popup ? `${clean(popup.node, 60)}, zawias y ${popup.config.hinge.y} m, z ${popup.config.hinge.z} m, kąt ${Math.round((popup.angle * 180) / Math.PI)}° (z animations/lights.ksanim)` : 'brak'}`);
  const rest = kept.filter((m) => m.category === 'inne');
  if (rest.length) lines.push(`Nierozpoznane, zostają jako zwykłe części: ${materials(rest, 25)}`);

  head('Pominięte');
  const reasons = new Map();
  for (const m of skipped) reasons.set(m.why, [...(reasons.get(m.why) ?? []), m]);
  for (const [why, list] of reasons) lines.push(`${why}: ${[...new Set(list.map((m) => clean(m.node.name, 60)))].slice(0, 12).join(', ')}${list.length > 12 ? '...' : ''}`);
  for (const [name, why] of textures.problems) lines.push(`tekstura ${clean(name, 80)}: ${clean(why)}`);
  if (!reasons.size && !textures.problems.size) lines.push('Nic.');

  head('Dane jazdy z moda');
  for (const [key, value] of Object.entries(drive.raw)) lines.push(`${key}: ${show(value)}${drive.source[key] ? `  [${drive.source[key]}]` : ''}`);
  if (!Object.keys(drive.raw).length) lines.push('Brak, wszystkie wartości są domyślne.');
  lines.push('Wartości przeliczone na grę są w pliku JSON w polu "propozycja".');
  return `${lines.join('\n')}\n`;
}
