/** Physics files of the mod -> plain numbers -> values for the game's tables */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, digits = 2) => Number(v.toFixed(digits));
const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};
const within = (v, lo, hi) => (v !== undefined && v >= lo && v <= hi ? v : undefined);
/** Power (KM) from torque (Nm) */
const horsepower = (nm, rpm) => (nm * rpm) / 7023.5;

const peak = (curve) => curve.reduce((best, p) => (p[1] > best[1] ? p : best), [0, 0]);

/** First number of texts like "160 bhp", "1,160 kg", "1.160kg", "250+ km/h" */
function firstNumber(text) {
  const m = /\d[\d.,\s]*/.exec(String(text ?? ''));
  if (!m) return undefined;
  const s = m[0].trim().replace(/[\s]/g, '').replace(/[.,](?=\d{3}(\D|$))/g, '');
  return num(s);
}

function fromUi(ui) {
  const specs = ui?.specs && typeof ui.specs === 'object' ? ui.specs : {};
  const curve = (list) => (Array.isArray(list) ? list.filter(Array.isArray).map(([x, y]) => [num(x), num(y)]).filter(([x, y]) => x >= 0 && y >= 0) : []);
  const kmh = firstNumber(specs.topspeed);
  return {
    hp: within(firstNumber(specs.bhp), 10, 3000),
    mass: within(firstNumber(specs.weight), 300, 6000),
    topKmh: within(/mph/i.test(String(specs.topspeed)) && kmh ? kmh * 1.609 : kmh, 60, 500),
    torque: curve(ui?.torqueCurve),
  };
}

/** Full-throttle torque with the turbos of engine.ini, [[rpm, Nm]] */
function torqueCurve(mod, engine, uiHp) {
  const base = mod.lut(engine.get('HEADER')?.get('POWER_CURVE')).filter(([rpm, nm]) => rpm >= 0 && rpm < 25000 && nm >= 0);
  const turbos = [...engine].filter(([s]) => /^TURBO_\d+$/.test(s)).map(([, k]) => ({
    max: Math.min(num(k.get('MAX_BOOST')) ?? 0, num(k.get('WASTEGATE')) || Infinity),
    ref: num(k.get('REFERENCE_RPM')) || 3000,
    gamma: num(k.get('GAMMA')) || 1,
  })).filter((t) => t.max > 0 && t.max < 10);
  if (!base.length || !turbos.length) return { curve: base, turbos: turbos.length, boost: 0 };
  const boosted = base.map(([rpm, nm]) => [rpm, nm * (1 + turbos.reduce((s, t) => s + t.max * Math.min(1, (rpm / t.ref) ** t.gamma), 0))]);
  // Assetto Corsa multiplies the curve by 1 + boost. Some mods have it in the curve already: the power on the card tells
  const off = (c) => Math.abs(Math.max(...c.map(([rpm, nm]) => horsepower(nm, rpm))) - uiHp);
  const curve = uiHp && off(base) < off(boosted) ? base : boosted;
  return { curve, turbos: turbos.length, boost: round(turbos.reduce((s, t) => s + t.max, 0)) };
}

/** Everything the mod says about itself, in real units; `source` tells where each number is from */
export function readDrive(mod, extra = {}) {
  const ui = fromUi(mod.ui);
  const [car, engine, drivetrain, suspension, tyres] = ['car.ini', 'engine.ini', 'drivetrain.ini', 'suspensions.ini', 'tyres.ini'].map(mod.ini);
  const source = {};
  const raw = {};
  const set = (key, ...options) => {
    for (const [value, from] of options) {
      if (value === undefined) continue;
      raw[key] = value;
      source[key] = from;
      return;
    }
  };
  const get = (ini, section, key) => num(ini.get(section)?.get(key));

  // TOTALMASS has the driver (75 kg) in it
  const total = within(get(car, 'BASIC', 'TOTALMASS'), 300, 6000);
  set('masaKg', [total && total - 75, 'data/car.ini'], [ui.mass, 'ui_car.json']);
  const { curve, turbos, boost } = torqueCurve(mod, engine, ui.hp);
  const torque = curve.length > 1 ? curve : ui.torque;
  const limiter = within(get(engine, 'ENGINE_DATA', 'LIMITER'), 1000, 25000);
  const inRange = torque.filter(([rpm]) => !limiter || rpm <= limiter);
  const torqueFrom = curve.length > 1 ? 'data/engine.ini i plik krzywej' : 'ui_car.json';
  if (inRange.length > 1) {
    set('krzywaMomentu', [inRange.map(([rpm, nm]) => [Math.round(rpm), Math.round(nm)]), torqueFrom]);
    const [rpmT, nm] = peak(inRange);
    set('momentNm', [Math.round(nm), torqueFrom]);
    set('momentPrzyObr', [Math.round(rpmT), torqueFrom]);
    const [rpmP, hp] = peak(inRange.map(([rpm, t]) => [rpm, horsepower(t, rpm)]));
    raw.mocNaKolachKM = Math.round(hp);
    set('mocPrzyObr', [Math.round(rpmP), torqueFrom]);
  }
  // The curve is what reaches the wheels, the card says what the engine makes
  set('mocKM', [ui.hp, 'ui_car.json'], [raw.mocNaKolachKM && Math.round(raw.mocNaKolachKM / 0.87), 'data/engine.ini (+15% strat napędu)']);
  set('predkoscMaxKmh', [ui.topKmh, 'ui_car.json']);
  set('obrotyLimit', [limiter, 'data/engine.ini'], [inRange.length > 1 ? inRange.at(-1)[0] : undefined, 'koniec krzywej momentu']);
  set('obrotyJalowe', [within(get(engine, 'ENGINE_DATA', 'MINIMUM'), 300, 3000), 'data/engine.ini']);
  if (turbos) {
    set('turbosprezarki', [turbos, 'data/engine.ini']);
    set('doladowanieBar', [boost, 'data/engine.ini']);
  }

  const drive = drivetrain.get('TRACTION')?.get('TYPE')?.toUpperCase() ?? '';
  set('naped', [['RWD', 'FWD', 'AWD'].find((t) => drive.startsWith(t)), 'data/drivetrain.ini']);
  const gearCount = within(get(drivetrain, 'GEARS', 'COUNT'), 1, 12);
  const gears = Array.from({ length: gearCount ?? 0 }, (_, i) => get(drivetrain, 'GEARS', `GEAR_${i + 1}`));
  if (gears.length && gears.every((g) => g > 0)) set('przelozenia', [gears, 'data/drivetrain.ini']);
  set('przekladnieGlowna', [get(drivetrain, 'GEARS', 'FINAL'), 'data/drivetrain.ini']);
  set('blokadaMoc', [get(drivetrain, 'DIFFERENTIAL', 'POWER'), 'data/drivetrain.ini']);

  set('rozstawOsiM', [within(get(suspension, 'BASIC', 'WHEELBASE'), 1.2, 5), 'data/suspensions.ini']);
  const lock = get(car, 'CONTROLS', 'STEER_LOCK');
  const ratio = get(car, 'CONTROLS', 'STEER_RATIO');
  set('skretKolStopnie', [within(lock && ratio ? round(Math.abs(lock / ratio), 1) : undefined, 10, 80), 'data/car.ini']);
  for (const [axle, section] of [['przod', 'FRONT'], ['tyl', 'REAR']]) {
    set(`rozstawKol_${axle}M`, [within(get(suspension, section, 'TRACK'), 0.8, 2.5), 'data/suspensions.ini']);
    set(`sprezynaNm_${axle}`, [within(get(suspension, section, 'SPRING_RATE'), 1000, 1e6), 'data/suspensions.ini']);
    const [bump, rebound] = ['DAMP_BUMP', 'DAMP_REBOUND'].map((k) => get(suspension, section, k));
    set(`tlumienie_${axle}`, [bump > 0 && rebound > 0 ? (bump + rebound) / 2 : undefined, 'data/suspensions.ini']);
    const [width, radius, rim] = ['WIDTH', 'RADIUS', 'RIM_RADIUS'].map((k) => get(tyres, section, k));
    if (within(width, 0.1, 0.5) && within(radius, 0.2, 0.6) && within(rim, 0.1, radius)) {
      set(`opona_${axle}`, [{ szerokoscM: width, promienM: radius, felgaM: rim }, 'data/tyres.ini']);
    }
  }
  const eye = mod.ini('car.ini').get('GRAPHICS')?.get('DRIVEREYES')?.split(',').map(num);
  if (eye?.length === 3 && eye.every((v) => Math.abs(v) < 5)) set('oczyKierowcy', [eye, 'data/car.ini']);
  for (const [key, value] of Object.entries(extra)) set(key, [raw[key], source[key]], [value, 'SPOZA MODA: plik poprawek']);
  return { raw, source };
}

const EXTRA = {
  masaKg: [300, 6000], mocKM: [10, 3000], predkoscMaxKmh: [60, 500], obrotyLimit: [1000, 25000], obrotyJalowe: [300, 3000],
  przekladnieGlowna: [1, 10], rozstawOsiM: [1.2, 5], skretKolStopnie: [10, 80],
};

/** `dane` of the overrides file: figures the mod does not tell, for example from the maker. Used only where the mod has none */
export function checkExtra(dane = {}) {
  for (const [key, v] of Object.entries(dane)) {
    const ok = Object.hasOwn(EXTRA, key) ? typeof v === 'number' && v >= EXTRA[key][0] && v <= EXTRA[key][1]
      : key === 'naped' ? ['RWD', 'FWD', 'AWD'].includes(v)
        : key === 'przelozenia' ? Array.isArray(v) && v.length > 0 && v.length <= 12 && v.every((g) => typeof g === 'number' && g > 0 && g < 20)
          : ['opona_przod', 'opona_tyl'].includes(key) && ['szerokoscM', 'promienM', 'felgaM'].every((k) => v?.[k] > 0.05 && v[k] < 1);
    if (!ok) throw new Error(`Plik poprawek, "dane": zła nazwa lub wartość "${key}". Dozwolone: ${[...Object.keys(EXTRA), 'naped', 'przelozenia', 'opona_przod', 'opona_tyl'].join(', ')}.`);
  }
  return dane;
}

const LAYOUTS = [
  [/\b(wankel|rotary|13b|rotor)/i, 'rotary', 2], [/\b(boxer|flat)[\s-]*(6|six)/i, 'boxer6', 6], [/\bboxer|\bflat[\s-]*(4|four)\b/i, 'boxer4', 4],
  [/\bV[\s-]?(8|10|12)\b/i, 'v8', 8], [/\bV[\s-]?6\b/i, 'v6', 6], [/\b(inline|straight|i|l|r)[\s-]?(6|six)\b/i, 'inline6', 6],
];

/** Catalogue size of a tyre from its measures */
function tyreSize({ szerokoscM: width, promienM: radius, felgaM: rim }) {
  const rimIn = clamp(Math.round((rim * 2) / 0.0254), 12, 20);
  const widthMm = clamp(Math.round((width * 1000 - 5) / 10) * 10 + 5, 125, 305);
  return { widthMm, profile: clamp(Math.round((((radius - rimIn * 0.0127) * 1000) / widthMm) * 20) * 5, 25, 85), rimIn };
}

const ROLLING_DRAG = 0.05; // concrete, src/utils/surfaces.ts
const TORQUE_AT_REF = 0.47; // src/utils/driftPhysics.ts

/**
 * Values for the game. The driving model is an arcade one, so real figures cannot go in as they are:
 * power per tonne is placed on a line drawn through the cars already in CAR_DRIFT_SPECS.
 * `measured` = from the model: wheelbase, tyre.
 */
export function toGame({ raw }, ui, measured) {
  const mass = raw.masaKg ?? 1300;
  const hp = raw.mocKM ?? 150;
  const perTonne = (hp / mass) * 1000;
  const wheelbase = raw.rozstawOsiM ?? measured.wheelbase ?? 2.6;
  const drivetrain = raw.naped ?? 'RWD';
  const engineAccel = clamp(2.9 + 0.04 * perTonne, 4.5, 16);
  const maxSpeedOutside = clamp(11.5 + 0.049 * perTonne, 13, 28);
  // Without a figure: where the engine's power meets the drag of an average body (CdA 0.68)
  const topMs = (raw.predkoscMaxKmh ?? Math.cbrt((hp * 735.5 * 0.85) / (0.5 * 1.2 * 0.68)) * 3.6) / 3.6;
  const aeroDrag = clamp(((engineAccel * TORQUE_AT_REF * maxSpeedOutside) / topMs - ROLLING_DRAG) / topMs ** 2, 0.00005, 0.001);

  // Bounce frequency of a quarter of the car on its spring (wheel rate)
  const axles = ['przod', 'tyl'].map((a) => ({ k: raw[`sprezynaNm_${a}`], d: raw[`tlumienie_${a}`] })).filter((a) => a.k);
  const corner = mass / 4;
  const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
  const suspFreqHz = axles.length ? clamp(mean(axles.map((a) => Math.sqrt(a.k / corner) / (2 * Math.PI))), 1.05, 2.8) : 2;
  const damped = axles.filter((a) => a.d);
  const suspZeta = damped.length ? clamp(mean(damped.map((a) => a.d / (2 * Math.sqrt(a.k * corner)))), 0.24, 0.6) : 0.42;
  const rollFactor = 0.0135 * (1.05 / suspFreqHz) ** 1.15;

  const angle = ((raw.skretKolStopnie ?? 32) * Math.PI) / 180;
  const stiff = clamp(5.5 - (mass - 1200) * 0.0009, 4.3, 5.9);
  const limiter = Math.round(raw.obrotyLimit ?? 6700);
  const text = `${ui?.name ?? ''} ${typeof ui?.description === 'string' ? ui.description : ''} ${Array.isArray(ui?.tags) ? ui.tags.join(' ') : ''}`;
  const layout = LAYOUTS.find(([re]) => re.test(text));
  const tyre = raw.opona_przod ? tyreSize(raw.opona_przod) : measured.tyre && tyreSize(measured.tyre);

  return {
    engineGuessed: !layout,
    CAR_DRIFT_SPECS: {
      drivetrain,
      maxSpeedOutside: round(maxSpeedOutside, 1),
      aeroDrag: round(aeroDrag, 6),
      maxSpeedInside: 7.2,
      maxReverseSpeed: 4,
      engineAccel: round(engineAccel, 1),
      brakeDecel: 13,
      maxSteerNormal: 0.6,
      maxSteerDrift: drivetrain === 'FWD' ? 0.76 : 0.84,
      frontStiffness: round(stiff, 1),
      rearStiffness: round(stiff - 0.9, 1),
      // Same for all: the game scales grip and brakes by power, mass and height (tyreClass in driftPhysics.ts)
      frontGrip: 1.19,
      rearGrip: drivetrain === 'FWD' ? 1.3 : 1.23,
      throttleOversteer: { RWD: 0.54, AWD: 0.45, FWD: 0.16 }[drivetrain],
      inertiaFactor: round(clamp(0.78 + (mass - 1000) * 0.0004, 0.74, 1.45)),
      rollFactor: round(rollFactor, 4),
      pitchFactor: round(rollFactor * 0.76, 4),
      suspFreqHz: round(suspFreqHz),
      suspZeta: round(suspZeta),
      suspTravel: round(clamp(0.11 - (suspFreqHz - 1.05) * 0.05, 0.04, 0.11), 3),
    },
    ENGINE_SPECS: {
      layout: layout?.[1] ?? 'inline4',
      cylinders: layout?.[2] ?? 4,
      idleRpm: Math.round(raw.obrotyJalowe ?? 850),
      redlineRpm: limiter - 200,
      limiterRpm: limiter,
      gears: raw.przelozenia?.length ?? 5,
      turbo: raw.turbosprezarki ? clamp(round(0.4 + 0.4 * (raw.doladowanieBar ?? 0.5)), 0.4, 1) : 0,
    },
    STOCK_POWER_HP: Math.round(hp),
    STOCK_TIRES: tyre ?? { widthMm: 205, profile: 50, rimIn: 16 },
    CAR_TURN_RADIUS: round(clamp(wheelbase / Math.tan(clamp(angle, 0.3, 0.8)), 4.2, 6.2)),
  };
}

