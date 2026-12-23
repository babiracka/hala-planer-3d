/**
 * What every mesh of the mod is: paint, window, tyre, lamp... The answer decides the material name in the GLB,
 * and the game goes by those names (GlbCarModel.tsx, wheelRig.ts, carDamageParts.ts, carLights.ts).
 */

/**
 * Category (as written in the overrides file) -> material name in the GLB. The names are fixed on purpose:
 * the game looks for pieces of words, so an original name like "door_trim" would pass for a rim.
 */
export const CATEGORIES = {
  lakier: 'carpaint',
  szyba: 'window_glass',
  opona: 'tire_rubber',
  felga: 'rim_alloy',
  tarcza: 'brake_disk',
  zacisk: 'caliper',
  zawieszenie: 'zaveseni', // the game keeps this word still while the wheel turns (FIXED_WHEEL_PART_RE)
  lampa_biala: 'lamp_white',
  lampa_czerwona: 'lamp_red',
  lampa_pomaranczowa: 'lamp_orange',
  klosz_przod: 'glass_headlight',
  klosz_tyl: 'glass_taillight',
  lusterko: 'mirror_face',
  kierownica: 'interior_steer',
  wnetrze: 'interior',
  inne: 'part',
  pomin: null,
};

/** "EXT_RearLights01" -> "ext rear lights" */
const words = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^\p{L}]+/gu, ' ').toLowerCase().trim();

const WHEEL_NODE = /^WHEEL_(LF|RF|LR|RR)$/i;
const SUSPENSION_NODE = /^(SUSP|HUB|AXLE)_?(LF|RF|LR|RR|F|R)?\b/i;
const COCKPIT_NODE = /^COCKPIT/i;
const STEER_NODE = /^STEER(ING)?_?(HR|LR|WHEEL)?$/i;

const TIRE = /\b(tyres?|tires?|gomm[ae]|pneu\w*|reifen|opon[ay]?|tread|side ?wall|rubber|slicks?)\b/;
const DISC = /\b(dis[ck]s?|brake ?dis[ck]s?|rotors?|disco|dischi)\b/;
const CALIPER = /\b(calip\w*|pinz[ae]|zacisk\w*)\b/;
const GLASS = /\b(glass(es)?|vetr[io]|windows?|wind ?(screen|shield)s?|vitres?|szyb\w*)\b/;
const NOT_GLASS = /\b(frames?|trims?|seals?|surrounds?|rubber|bezels?|borders?|wipers?|switch\w*)\b/;
const MIRROR = /\b(mirrors?|specchi\w*|retrovisor\w*|lusterk\w*)\b/;
const PAINT = /\b(car ?paint\w*|body ?paint\w*|paint(ed)?|carrozzeria|vernice|livery|lack|lakier|karosserie|carrosserie)\b/;
/** A texture that holds nothing but the colour of the body */
const PAINT_TEXTURE = /\b((primary|main|body|car|base|ext) ?colou?r|(car|body) ?paint|carpaint)\b/;
const LAMP = /\b(head ?lights?|tail ?lights?|lights?|lamps?|leds?|bulbs?|far[io]|fanal[ei]|brake ?lights?|stop ?lights?|blinkers?|indicators?|turn ?signals?|fog ?lights?|reverse ?lights?)\b/;
const NOT_LAMP = /\blight ?(gr[ae]y|blue|brown|red|green|beige|tan|metal|alloy|plastic|leather|chrome)\b/;
const LAMP_ORANGE = /\b(blinkers?|indicators?|turn|signals?|frecc[ei]\w*|orange|amber)\b/;
const LAMP_WHITE = /\b(reverse|retro|white|plate|targa)\b/;
const INTERIOR = /\b(int|interior|interni|inside|cockpit|cabin|seats?|sedil[ei]|dash\w*|carpets?|leather|alcantara|gauges?|belts?|pedals?|roll ?(bar|cage))\b/;
const GAUGE = /\b(gauges?|clusters?|displays?|instruments?|dials?|quadro)\b/;

/** Alternative versions of a part, shown by Assetto Corsa only at times: taken along they would lie on top of the real one */
const ALTERNATE = [
  [/\bblur(red)?\b/, 'rozmyta felga (wersja do szybkiej jazdy)'],
  [/\b(damaged?|crack(ed)?|broken|dmg)\b/, 'uszkodzona szyba lub część'],
  [/\b(cinture|belts?|seatbelts?) on\b/, 'pasy zapięte na kierowcy'],
  [/\bdummy\b/, 'element pomocniczy'],
  [/\b(collider|ambient shadow|shadow plane)\b/, 'element pomocniczy'],
];

/** Every mesh of the tree with its place in it. Hidden and alternative parts go to `skipped` with the reason */
export function collectMeshes(root, blurred) {
  const names = new Set();
  const scan = (n) => { names.add(n.name.toUpperCase()); n.children.forEach(scan); };
  scan(root);
  const meshes = [];
  const skipped = [];
  const walk = (node, path, reason) => {
    const upper = node.name.toUpperCase();
    const text = words(node.name);
    let why = reason;
    if (!why && !node.active) why = 'wyłączone w modelu';
    if (!why && blurred.has(upper)) why = ALTERNATE[0][1];
    if (!why) why = ALTERNATE.find(([re]) => re.test(text))?.[1];
    if (!why && upper === 'COCKPIT_LR' && names.has('COCKPIT_HR')) why = 'uproszczony kokpit (jest dokładny)';
    if (!why && upper === 'STEER_LR' && names.has('STEER_HR')) why = 'uproszczona kierownica (jest dokładna)';
    if (node.type !== 1) {
      if (!why && !node.visible) why = 'niewidoczne w modelu';
      if (!why && node.type === 3) why = 'siatka z kośćmi (animowana)';
      if (!why && node.lodIn > 0) why = 'wersja na dużą odległość';
      if (!why && !node.idx.length) why = 'pusta siatka';
      (why ? skipped : meshes).push({ node, path, why });
    }
    for (const child of node.children) walk(child, [...path, node], why);
  };
  walk(root, [], null);
  return { meshes, skipped };
}

/** Lamp nodes named by data/lights.ini: Map(node name in capitals -> 'brake' | 'light') */
export function lampNodes(lightsIni) {
  const out = new Map();
  for (const [section, keys] of lightsIni) {
    const name = keys.get('NAME')?.toUpperCase();
    if (!name) continue;
    if (/^BRAKE/.test(section)) out.set(name, 'brake');
    else if (/^LIGHT_/.test(section) && !out.has(name)) out.set(name, 'light');
  }
  return out;
}

/** Marks the paint by its colour texture: named after it, or different in every colour version of the car */
export function markPaint(materials, skinTextures) {
  for (const m of materials) {
    const detail = m.props.get('useDetail')?.value > 0 ? m.maps.get('txDetail') : undefined;
    m.paint = m.blend !== 1 && Boolean(detail) && (PAINT_TEXTURE.test(words(detail)) || skinTextures.has(detail.toLowerCase()));
  }
}

/**
 * Pop-up headlights: nodes that the mod's own lights animation turns by more than 5 degrees.
 * Marks their meshes and returns the hinge line, or null.
 */
export function markPopups(meshes, turns, orient) {
  let popup = null;
  for (const m of meshes) {
    const node = m.path.find((n) => turns.get(n.name.toUpperCase()) > 0.09);
    // The same animation may turn the light stalk by the steering wheel
    if (!node || m.path.some((n) => /^COCKPIT_/i.test(n.name))) continue;
    m.popup = true;
    const at = node.world.elements.slice(12, 15);
    popup ??= { node: node.name, angle: turns.get(node.name.toUpperCase()), at: orient(at) };
  }
  return popup;
}

const wildcard = (s) => new RegExp(`^${s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');

/** { materials: { name: category }, nodes: { name: category } } -> lookup; `*` stands for any text */
export function readOverrides(raw) {
  const rules = (part) => Object.entries(raw?.[part] ?? {}).map(([name, category]) => {
    if (!Object.hasOwn(CATEGORIES, category)) {
      throw new Error(`Plik poprawek: nieznana kategoria "${category}". Dozwolone: ${Object.keys(CATEGORIES).join(', ')}.`);
    }
    return [wildcard(name), category, name];
  });
  const [materials, nodes] = [rules('materials'), rules('nodes')];
  const used = new Set();
  const hit = (list, name) => {
    const rule = list.find(([re]) => re.test(name));
    if (rule) used.add(rule[2]);
    return rule?.[1];
  };
  return {
    find: (mesh) => [mesh.node, ...[...mesh.path].reverse()].map((n) => hit(nodes, n.name)).find(Boolean) ?? hit(materials, mesh.material.name),
    /** Asked for by the name of its node: taken even when it would be left out */
    named: (mesh) => [mesh.node, ...mesh.path].some((n) => hit(nodes, n.name)),
    unused: () => [...materials, ...nodes].map((r) => r[2]).filter((n) => !used.has(n)),
  };
}

/** Category of one mesh. `z` = its middle along the car, + is the front */
function classify(mesh, lamps, z) {
  const { node, path, material } = mesh;
  const ancestors = path.map((n) => n.name);
  const own = `${words(node.name)} ${words(material.name)}`;
  const mat = words(material.name);
  const glassy = material.blend === 1 || /glass|windscreen/i.test(material.shader);

  if (ancestors.some((n) => WHEEL_NODE.test(n)) || WHEEL_NODE.test(node.name)) {
    if (TIRE.test(own)) return 'opona';
    if (CALIPER.test(own)) return 'zacisk';
    if (DISC.test(own)) return 'tarcza';
    return material.blend === 1 ? 'pomin' : 'felga';
  }
  if (CALIPER.test(own)) return 'zacisk';
  if (ancestors.some((n) => /^DISC_/i.test(n)) || DISC.test(own)) return 'tarcza';
  if (ancestors.some((n) => SUSPENSION_NODE.test(n))) return 'zawieszenie';

  const inside = ancestors.some((n) => COCKPIT_NODE.test(n));
  if ([...ancestors, node.name].some((n) => STEER_NODE.test(n))) return material.blend === 1 ? 'pomin' : 'kierownica';

  if (material.paint) return 'lakier';
  // Only glows: a layer over the lamp for when it is lit
  if (glassy && [material.props.get('ksDiffuse'), material.props.get('ksAmbient')].every((p) => p?.value === 0)) return 'przezroczyste';
  const lamp = [node.name, ...ancestors].map((n) => lamps.get(n.toUpperCase())).find(Boolean);
  if (!inside && (lamp || (LAMP.test(own) && !NOT_LAMP.test(own)))) {
    const rear = lamp === 'brake' || z < 0;
    if (glassy) return rear ? 'klosz_tyl' : 'klosz_przod';
    if (LAMP_ORANGE.test(own)) return 'lampa_pomaranczowa';
    if (LAMP_WHITE.test(own)) return 'lampa_biala';
    return rear ? 'lampa_czerwona' : 'lampa_biala';
  }
  if (GLASS.test(own) && !NOT_GLASS.test(own) && glassy) return inside || GAUGE.test(own) ? 'szyba_wewnatrz' : 'szyba';
  if (/windscreen|glass/i.test(material.shader)) return inside ? 'szyba_wewnatrz' : 'szyba';
  if (PAINT.test(mat)) return 'lakier';
  if (material.blend === 1) return 'przezroczyste';
  if (MIRROR.test(mat)) return 'lusterko';
  if (inside || INTERIOR.test(own)) return 'wnetrze';
  return 'inne';
}

const sum = (list, f) => list.reduce((s, v) => s + f(v), 0);

/**
 * Sets `mesh.category` everywhere. Meshes need `geometry` in car space with `area` and `center`.
 * Returns what was guessed (not read from names) and what was left out.
 */
export function classifyAll(meshes, { lamps, overrides, wheelOf }) {
  const guesses = [];
  const skipped = [];
  for (const m of meshes) {
    const forced = overrides.find(m);
    m.forced = Boolean(forced);
    m.category = forced ?? classify(m, lamps, m.geometry.center[2]);
  }
  const anyWindow = meshes.some((m) => m.category === 'szyba');
  for (const m of meshes) {
    if (m.category === 'szyba_wewnatrz') {
      // The same pane a second time, seen from inside, or the glass over the dials
      m.category = anyWindow ? 'pomin' : 'szyba';
      m.why = 'szyba widziana od środka lub szybka zegarów';
    } else if (m.category === 'przezroczyste') {
      m.category = 'pomin';
      m.why = 'półprzezroczyste (np. naklejka): w grze byłoby pełną płytą';
    } else if (m.category === 'pomin') m.why ??= m.forced ? 'plik poprawek' : 'półprzezroczysta część koła lub kierownicy';
  }

  // Tyres: without them no wheel turns in the game, so the outermost part of a wheel has to do
  if (!meshes.some((m) => m.category === 'opona')) {
    const wheels = meshes.filter((m) => m.category === 'felga' && !m.forced && wheelOf(m) >= 0);
    const reach = new Map();
    for (const m of wheels) reach.set(m.material, Math.max(reach.get(m.material) ?? 0, m.geometry.size[1]));
    const best = [...reach].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best) {
      for (const m of wheels) if (m.material === best) m.category = 'opona';
      guesses.push({ part: 'opony', material: best.name });
    }
  }
  // Paint: the biggest outside material, ahead of others when its shader has dirt and damage layers
  if (!meshes.some((m) => m.category === 'lakier')) {
    const area = new Map();
    for (const m of meshes) {
      if (m.category !== 'inne' || m.forced) continue;
      const weight = /damage|dirt/i.test(m.material.shader) ? 4 : 1;
      area.set(m.material, (area.get(m.material) ?? 0) + m.geometry.area * weight);
    }
    const best = [...area].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best) {
      for (const m of meshes) if (m.material === best && m.category === 'inne') m.category = 'lakier';
      guesses.push({ part: 'lakier', material: best.name });
    }
  }
  const kept = meshes.filter((m) => (m.category === 'pomin' ? (skipped.push(m), false) : true));
  const outside = kept.filter((m) => m.category === 'inne' || m.category === 'lakier');
  const paintShare = sum(outside.filter((m) => m.category === 'lakier'), (m) => m.geometry.area) / Math.max(1e-9, sum(outside, (m) => m.geometry.area));
  return { kept, skipped, guesses, paintShare };
}
