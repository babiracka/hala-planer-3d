/**
 * Drivable cars out of single Assetto Corsa mods: public/models/mods/<kind>.glb and src/data/modCars.ts, from which
 * the game's per-car tables take their values together with the 2real pack (src/data/packCar.ts).
 *
 *   node scripts/assetto/mod-cars.mjs <folder with the unpacked mods> [kind ...]
 *
 * With kinds given it converts only those. Most of these mods keep their driving data packed, so the figures below are
 * the makers', rounded. TABLE_ONLY=1 only writes the table again from what is in out/. Kinds are stored in saves and rooms: never rename one.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { convert } from './convert.mjs';

/** `fix` = corrections for the converter (README.md), `lights` replaces what it measured, `drawn` = the lamps are only painted on the body, `mirror` = box around the left door mirror, `dials` = [x, y, z, lean, radius] of the instruments, `noCabin` = the model has no cabin of its own */
const CARS = {
  nissan_laurel_c33: {
    folder: 'wdts_nissan_laurel_c33', name: 'Nissan Laurel C33 Drift', short: 'Laurel C33', hp: 360, kg: 1340, drive: 'RWD', kmh: 250, gears: 5, engine: 'i6t', rpm: 7500, tyre: [235, 40, 17], color: '#e9e9e6',
    fix: { materials: { body: 'lakier', rol_cage: 'wnetrze' } },
    lights: { reverse: undefined },
  },
  subaru_impreza_gg: {
    folder: 'subaru_impreza_wrx_2002', name: 'Subaru Impreza WRX kombi (GG)', short: 'Impreza GG', hp: 227, kg: 1403, drive: 'AWD', kmh: 230, gears: 5, engine: 'b4t', rpm: 7000, tyre: [205, 55, 16], color: '#1f3f8f',
    fix: { materials: { Material: 'lakier', Material_Udder: 'lakier' } },
    lights: { head: [[0.465, 0.775, 0.5, 0.778, 1.741, 2.058]] },
  },
  honda_prelude_88: {
    folder: 'honda_prelude_88', name: 'Honda Prelude 2.0Si 4WS 1988', short: 'Prelude', hp: 135, kg: 1209, drive: 'FWD', kmh: 200, gears: 5, engine: 'i4', rpm: 6800, tyre: [195, 60, 14], color: '#a3161c',
    fix: { materials: { 'Material #1486': 'lakier' }, nodes: { 'HeadlightDoorL*': 'inne', 'ext_headlightwell*': 'inne' } },
    lights: { stop: undefined },
  },
  toyota_sera: {
    folder: 'a3dr_toyota_sera', name: 'Toyota Sera', short: 'Sera', hp: 105, kg: 930, drive: 'FWD', kmh: 180, gears: 5, engine: 'i4', rpm: 7200, tyre: [185, 60, 14], color: '#1f7f86',
    fix: { materials: { 'INT_*Light': 'wnetrze', INT_Door_Lights: 'wnetrze' } },
    lights: { head: [[0.347, 0.836, 0.5, 0.704, 1.5, 1.851]] },
  },
  peugeot_106_rallye: {
    folder: 'dj_peugeot_106_rallye_s2_1996', name: 'Peugeot 106 Rallye S2', short: '106 Rallye', hp: 104, kg: 868, drive: 'FWD', kmh: 195, gears: 5, engine: 'i4', rpm: 7000, tyre: [175, 60, 14], color: '#e9e9e6',
    // The bonnet is filed under the damaged parts
    fix: { materials: { BODY: 'lakier', CRYSTALS: 'szyba' }, nodes: { ext_body_001: 'lakier', EXT_OBJ_001: 'inne' } },
    lights: { head: [[0.36, 0.796, 0.492, 0.679, 1.3, 1.8]] },
  },
  bmw_e46_sedan: {
    folder: 'oneweek_bmw_e46_sedan', name: 'BMW 325i Sedan (E46)', short: 'E46 sedan', hp: 192, kg: 1463, drive: 'RWD', kmh: 240, gears: 5, engine: 'i6', rpm: 6500, tyre: [205, 50, 17], color: '#8d949c',
    drawn: true, fix: { materials: { Material: 'lakier' } }, lights: { tail: [[0.5, 0.87, 0.7, 0.92, -2.3, -1.88]] },
  },
  corvette_c6: {
    folder: 'corvette_c6_coupe', name: 'Chevrolet Corvette C6', short: 'Corvette C6', hp: 437, kg: 1451, drive: 'RWD', kmh: 306, gears: 6, engine: 'v8', rpm: 6600, tyre: [245, 40, 18], color: '#e0b81c',
    fix: {
      materials: { c6body: 'lakier', c6detail: 'inne', c6tlights0a: 'lampa_czerwona' },
      nodes: { 'c6-window-*': 'szyba', 'c6-headlight-*': 'lampa_biala', 'c6-mufflers-a': 'inne', 'c6-engine': 'inne', 'c6-susp-*': 'zawieszenie' },
    },
  },
  ferrari_512tr: {
    folder: 'a3dr_ferrari_512tr', name: 'Ferrari 512 TR', short: '512 TR', hp: 428, kg: 1517, drive: 'RWD', kmh: 314, gears: 5, engine: 'v12', rpm: 7200, tyre: [235, 40, 18], color: '#b3120f', frontWeight: 0.41,
    fix: { materials: { int_leather_light: 'wnetrze' } },
    lights: { tail: [[0.14, 0.9, 0.53, 0.625, -2.13, -1.95]] },
  },
  lamborghini_diablo_vt: {
    folder: 'a3dr_lambo_diablo_vt', name: 'Lamborghini Diablo VT', short: 'Diablo VT', hp: 492, kg: 1625, drive: 'AWD', kmh: 325, gears: 5, engine: 'v12', rpm: 7500, tyre: [235, 40, 17], color: '#5a2652', frontWeight: 0.41,
    fix: {
      materials: { EXT_TailsGlass_RED: 'klosz_tyl', EXT_TailsGlass_ORANGE: 'lampa_pomaranczowa', EXT_TailsRed: 'lampa_czerwona', EXT_Hedlights_GLOW: 'pomin' },
      nodes: { LIGHT_BRK_glow: 'pomin', LIGHT_AUX_glow: 'pomin' },
    },
    lights: { tail: [[0.176, 0.72, 0.68, 0.87, -2.2, -2]], stop: [[-0.23, 0.23, 1.02, 1.08, -0.65, -0.5]] },
    // Smaller than measured: the hood over the instruments hides the top
    dials: { speed: [0.4, 0.721, 0.9, 0, 0.036], rpm: [0.3, 0.721, 0.9, 0, 0.036] },
  },
  porsche_911_singer: {
    folder: 'bo_singer', name: 'Porsche 911 4.0 Singer', short: '911 Singer', hp: 390, kg: 1254, drive: 'RWD', kmh: 290, gears: 6, engine: 'b6', rpm: 8000, tyre: [225, 45, 17], color: '#d9742b', frontWeight: 0.39,
    fix: { materials: { metal_ext_ao: 'inne' }, nodes: { mirror_left: 'lusterko', mirror_right: 'lusterko', mirror_center: 'lusterko' } },
    lights: { tail: [[0.1, 0.76, 0.38, 0.56, -2.1, -1.7]] },
    // No wider than the wings, so the converter does not see it
    mirror: [0.67, 0.79, 0.823, 0.95, 0.2, 0.38],
  },
  mazda_mx5_rf: {
    folder: 'ks_mazda_mx5_rf', name: 'Mazda MX-5 RF (ND)', short: 'MX-5 RF', hp: 184, kg: 1090, drive: 'RWD', kmh: 220, gears: 6, engine: 'i4', rpm: 7500, tyre: [205, 45, 17], color: '#8f1a24',
    lights: { head: [[0.395, 0.76, 0.52, 0.654, 1.3, 1.81]], tail: [[0.36, 0.7, 0.65, 0.81, -1.84, -1.3]] },
  },
  mazda_rx8_r3: {
    folder: 'paris_mazda_rx8_r3', name: 'Mazda RX-8 R3', short: 'RX-8 R3', hp: 231, kg: 1350, drive: 'RWD', kmh: 235, gears: 6, engine: 'r2', rpm: 9000, tyre: [225, 40, 19], color: '#1f4fa3',
    // The bonnet has a material of its own
    fix: { materials: { body: 'lakier', body_2: 'lakier' } },
  },
  mazda3_bp: {
    folder: 'blz_mazda3_bp', name: 'Mazda 3 2.5 Turbo AWD (BP)', short: 'Mazda 3 BP', hp: 250, kg: 1534, drive: 'AWD', kmh: 230, gears: 6, engine: 'i4t', rpm: 6300, tyre: [215, 45, 18], color: '#6f7378',
    lights: { head: [[0.49, 0.871, 0.605, 0.78, 1.4, 2.07]], tail: [[0.3, 0.765, 0.85, 1.01, -2.12, -1.6]] },
  },
  mazdaspeed3_bl: {
    folder: 'blz_mazdaspeed3_bl', name: 'Mazda 3 MPS 2010 (BL)', short: 'Mazda 3 MPS', hp: 260, kg: 1385, drive: 'FWD', kmh: 250, gears: 6, engine: 'i4t', rpm: 6700, tyre: [225, 40, 18], color: '#b3161c',
    lights: { head: [[0.434, 0.83, 0.59, 0.81, 1.2, 2.07]], tail: [[0.35, 0.82, 0.75, 0.975, -2.18, -1.62]], reverse: undefined },
  },
  mazda_rx7_fc_infini: {
    folder: 'rx7_fc3s_infini-III_tuned', name: 'Mazda RX-7 FC Infini III', short: 'RX-7 FC Infini', hp: 340, kg: 1200, drive: 'RWD', kmh: 250, gears: 5, engine: 'r2t', rpm: 8000, tyre: [235, 45, 17], color: '#e9e9e6',
    lights: { tail: [[0.299, 0.77, 0.55, 0.74, -2.1, -1.7]], reverse: [[0.3, 0.37, 0.6, 0.73, -2.06, -1.94]] },
    // Every bolt of the rims is modelled: without them there are triangles left for the body and the cabin
    fix: { materials: { work_bolts: 'pomin', work_bolts_color: 'pomin', wipers: 'pomin', undercarriage: 'zawieszenie' } },
  },
  peugeot_206_gti: {
    folder: 'rd_peugeot_206_gti', name: 'Peugeot 206 GTI', short: '206 GTI', hp: 136, kg: 1050, drive: 'FWD', kmh: 210, gears: 5, engine: 'i4', rpm: 7000, tyre: [185, 55, 15], color: '#b3161c',
    lights: { head: [[0.368, 0.692, 0.558, 0.732, 1.488, 1.842]] },
  },
  bmw_m140i: {
    folder: 'tgn_bmw_m140i_2019', name: 'BMW M140i (F20) 2019', short: 'M140i', hp: 340, kg: 1475, drive: 'RWD', kmh: 250, gears: 8, engine: 'i6t', rpm: 7000, tyre: [225, 40, 18], color: '#1f4fa3',
    lights: { head: [[0.398, 0.842, 0.528, 0.742, 1.508, 2.112]], tail: [[0.338, 0.812, 0.708, 0.952, -2.052, -1.678]] },
  },
  honda_nsx_r: {
    folder: 'some1_honda_nsx_r_1992', name: 'Honda NSX-R 1992', short: 'NSX-R', hp: 280, kg: 1230, drive: 'RWD', kmh: 270, gears: 5, engine: 'v6', rpm: 8000, tyre: [205, 50, 16], color: '#f2f2ee', frontWeight: 0.42,
  },
  bmw_318i_cabrio: {
    folder: 'MRNDES_bmw_318I_convertible_1996', name: 'BMW 318i Cabrio (E36) 1996', short: '318i Cabrio', hp: 115, kg: 1310, drive: 'RWD', kmh: 194, gears: 5, engine: 'i4', rpm: 6500, tyre: [205, 60, 15], color: '#5a1f2b',
    lights: { head: [[0.298, 0.782, 0.478, 0.632, 1.818, 2.142]] },
  },
  audi_r8_gt: {
    folder: 'nohesi_audi_r8_gt', name: 'Audi R8 GT No Hesi', short: 'R8 GT', hp: 969, kg: 1500, drive: 'RWD', kmh: 330, gears: 7, engine: 'v10', rpm: 8700, tyre: [245, 30, 20], color: '#6f7378', frontWeight: 0.42,
    fix: { materials: { EXT_Glass_Red: 'klosz_tyl', EXT_Chrome_TL: 'lampa_czerwona' } },
    lights: { tail: [[0.338, 0.862, 0.668, 0.812, -2.142, -1.858]] },
  },
  bmw_m3_g80: {
    folder: 'bmw_m3_g80_2025', name: 'BMW M3 Competition (G80) 2025', short: 'M3 G80', hp: 530, kg: 1780, drive: 'AWD', kmh: 280, gears: 8, engine: 'i6t', rpm: 7200, tyre: [275, 35, 19], color: '#1b1c1f',
    lights: { head: [[0.388, 0.902, 0.558, 0.772, 1.658, 2.292]], tail: [[0.278, 0.802, 0.738, 0.922, -2.282, -1.878]] },
  },
  bmw_m3_e36: {
    folder: 'hsrc_bmw_m3_e36_roxy', name: 'BMW M3 (E36) Roxy', short: 'M3 E36', hp: 355, kg: 1349, drive: 'RWD', kmh: 283, gears: 6, engine: 'i6', rpm: 7600, tyre: [235, 40, 17], color: '#d9b21c',
    fix: {
      materials: { 'EXT_HDL_*': 'klosz_przod' },
      nodes: { EXT_TL_GLS_NM: 'klosz_tyl', EXT_TL_GLS_NM_Side: 'klosz_tyl' },
    },
    lights: { head: [[0.348, 0.752, 0.488, 0.632, 1.738, 2.072]] },
  },
  bmw_m3_e46: {
    folder: 'bmw_e46_m3_2006_kiev', name: 'BMW M3 (E46) 2006', short: 'M3 E46', hp: 421, kg: 1448, drive: 'RWD', kmh: 287, gears: 6, engine: 'i6', rpm: 8000, tyre: [225, 45, 18], color: '#8d949c',
    lights: { head: [[0.348, 0.792, 0.448, 0.622, 1.828, 2.142]] },
  },
  bmw_m3_e92: {
    folder: 'bmw_m3_e92_redd_tuned', name: 'BMW M3 (E92) z kompresorem', short: 'M3 E92', hp: 730, kg: 1620, drive: 'RWD', kmh: 320, gears: 6, engine: 'v8', rpm: 8400, tyre: [245, 35, 19], color: '#e9e9e6',
  },
  bmw_m4_f82: {
    folder: 'bmw_m4_f82_competition_redd_spec', name: 'BMW M4 (F82) Redd Spec', short: 'M4 F82', hp: 700, kg: 1590, drive: 'RWD', kmh: 320, gears: 7, engine: 'i6t', rpm: 7500, tyre: [255, 35, 19], color: '#d9b21c',
  },
  bmw_m5_e60: {
    folder: 'faz_m5_e60', name: 'BMW M5 (E60)', short: 'M5 E60', hp: 507, kg: 1830, drive: 'RWD', kmh: 305, gears: 7, engine: 'v10', rpm: 8250, tyre: [255, 40, 19], color: '#2b3c5e',
    lights: { head: [[0.338, 0.842, 0.508, 0.782, 1.848, 2.332]], tail: [[0.408, 0.792, 0.708, 0.962, -2.312, -1.878]] },
  },
  datsun_510_wagon: {
    folder: 'nz_datsun_bluebird', name: 'Datsun 510 kombi do ćwiartki', short: 'Datsun 510', hp: 1500, kg: 960, drive: 'RWD', kmh: 350, gears: 7, engine: 'i6t', rpm: 8900, tyre: [145, 75, 16], color: '#d9742b',
    fix: { materials: { interior__spec_: 'wnetrze', 'Material #1973*': 'wnetrze', 'Material #1974*': 'wnetrze', 'Material #1976*': 'wnetrze', 'AUTOMETER*': 'wnetrze' }, nodes: { STEER_HR: 'kierownica' } },
    lights: { head: [[0.348, 0.682, 0.398, 0.642, 1.898, 2.012]], tail: [[0.178, 0.732, 0.458, 0.712, -2.082, -1.998]], reverse: undefined },
  },
  vw_golf_4_tdi: {
    folder: 'vw_golf_alex_technik_stock', name: 'VW Golf IV 1.9 TDI', short: 'Golf IV TDI', hp: 90, kg: 1200, drive: 'FWD', kmh: 180, gears: 5, engine: 'i4d', rpm: 4900, tyre: [195, 65, 15], color: '#6f7378',
    lights: { head: [[0.488, 0.702, 0.518, 0.692, 1.748, 1.852]], tail: [[0.498, 0.742, 0.708, 0.882, -1.922, -1.738]] },
  },
  honda_civic_eg: {
    folder: 'eg6_spoon_pushin_p_tuned', name: 'Honda Civic EG turbo', short: 'Civic EG', hp: 420, kg: 1075, drive: 'FWD', kmh: 260, gears: 6, engine: 'i4t', rpm: 9000, tyre: [245, 40, 15], color: '#e0b81c',
    lights: { head: [[0.358, 0.802, 0.458, 0.602, 1.558, 1.922]] },
  },
  honda_civic_ek9: {
    folder: 'j8_honda_civic_ek9_type_r_98', name: 'Honda Civic Type R (EK9)', short: 'Civic EK9', hp: 185, kg: 1070, drive: 'FWD', kmh: 235, gears: 5, engine: 'i4', rpm: 8600, tyre: [195, 55, 15], color: '#f2f2ee',
  },
  subaru_impreza_sti: {
    folder: 'ke_subaru_impreza_wrx_25bat', name: 'Subaru Impreza WRX STI 2004', short: 'Impreza STI', hp: 651, kg: 1408, drive: 'AWD', kmh: 280, gears: 6, engine: 'b4t', rpm: 8000, tyre: [235, 45, 17], color: '#1f3f8f',
    fix: { materials: { body: 'lakier' } },
  },
  lada_riva: {
    folder: 'lada_riva_catalyst', name: 'Łada Riva 1.5E', short: 'Łada Riva', hp: 75, kg: 1035, drive: 'RWD', kmh: 150, gears: 5, engine: 'i4', rpm: 6200, tyre: [175, 70, 13], color: '#b9b08a',
    fix: {
      materials: { 'Material #1652': 'inne', Material__265: 'pomin', 'Material #1195': 'pomin', 'Material #1196': 'pomin', 'Material #1421': 'pomin' },
      nodes: { Object005: 'lakier' },
    },
    lights: { head: [[0.338, 0.592, 0.548, 0.712, 1.808, 1.902]] },
  },
  autozam_az1: {
    folder: 'autozam_az1_1992', name: 'Mazda Autozam AZ-1', short: 'Autozam AZ-1', hp: 64, kg: 720, drive: 'RWD', kmh: 140, gears: 5, engine: 'i3t', rpm: 9000, tyre: [155, 65, 13], color: '#a3161c', frontWeight: 0.44,
    fix: {
      materials: { 'Material #25gfdf': 'lakier', 'Material #50h': 'inne', 'Material #14244': 'klosz_tyl', 'Material #28NN': 'klosz_przod', 'Material #25DS': 'lampa_biala' },
    },
    lights: { head: [[0.288, 0.522, 0.288, 0.562, 1.418, 1.622]] },
  },
  mazda_roadster_rs: {
    folder: 'j8_mazda_mx5_rs_98', name: 'Mazda Roadster RS 1998', short: 'Roadster RS', hp: 145, kg: 1030, drive: 'RWD', kmh: 210, gears: 6, engine: 'i4', rpm: 7500, tyre: [195, 50, 15], color: '#1f4fa3',
    fix: { materials: { ext_body: 'lakier', black: 'inne' } },
  },
  mercedes_amg_gtr: {
    folder: 'mercedes_benzz_amg_gtr_2017', name: 'Mercedes-AMG GT R', short: 'AMG GT R', hp: 585, kg: 1555, drive: 'RWD', kmh: 318, gears: 7, engine: 'v8t', rpm: 7000, tyre: [275, 35, 19], color: '#4c7a1f',
    lights: { tail: [[0.328, 0.862, 0.688, 0.822, -2.202, -1.668]], stop: [[-0.202, 0.202, 0.838, 0.912, -2.122, -2.048]] },
  },
  mercedes_cls63: {
    folder: 'pxh_2', name: 'Mercedes CLS 63 AMG 2016', short: 'CLS 63', hp: 618, kg: 1940, drive: 'AWD', kmh: 300, gears: 7, engine: 'v8t', rpm: 6800, tyre: [255, 35, 19], color: '#1b1c1f',
    fix: {
      materials: { gAS: 'pomin', 'engine_*': 'pomin', s63c217_undercarriage: 'zawieszenie', back_phares: 'klosz_tyl', 'HEYYYY_PLPL_*': 'pomin' },
    },
    lights: { head: [[0.528, 0.852, 0.518, 0.772, 1.818, 2.252]], tail: [[0.298, 0.812, 0.728, 0.892, -2.332, -1.828]] },
  },
  mg_tf: {
    folder: 'mg_tf_115', name: 'MG TF 115', short: 'MG TF', hp: 116, kg: 1095, drive: 'RWD', kmh: 190, gears: 5, engine: 'i4', rpm: 7000, tyre: [185, 55, 15], color: '#a3161c', frontWeight: 0.45,
    fix: { materials: { car: 'lakier', tf_paint: 'lakier' } },
    lights: { head: [[0.348, 0.682, 0.498, 0.662, 1.528, 1.892]] },
  },
  nissan_180sx: {
    folder: 's1rpent_nissan_180sx_typex_97', name: 'Nissan 180SX Type X', short: '180SX', hp: 424, kg: 1240, drive: 'RWD', kmh: 250, gears: 6, engine: 'i4t', rpm: 8000, tyre: [235, 40, 18], color: '#e9e9e6',
    fix: {
      materials: {
        susp: 'pomin', 'sw_201*': 'pomin', 'Material #120*': 'pomin', 'int_mxb*': 'pomin', INT_GLASS_RADIO: 'pomin', 'bagajmetal*': 'pomin', ura: 'pomin', Brix: 'pomin',
        EXT_NWORD: 'pomin', 'i6_*': 'pomin', 'ENGIN*': 'pomin', EXT_MIRROR: 'lusterko',
      },
      nodes: { EXT_TL_RED: 'lampa_czerwona', 'EXT_TL_BRAKE*': 'lampa_czerwona', EXT_TL_SIGNAL: 'lampa_pomaranczowa', EXT_TL_REVERSE: 'lampa_biala', EXT_SHITGLASSFUCK_TAILS: 'klosz_tyl' },
    },
    lights: { head: [[0.228, 0.612, 0.308, 0.662, 1.888, 2.222]], tail: [[0.278, 0.772, 0.658, 0.852, -2.152, -1.968]], stop: [[-0.132, 0.132, 0.888, 0.942, -2.122, -2.078]], reverse: [[0.158, 0.292, 0.758, 0.832, -2.142, -2.108]] },
  },
  nissan_sentra_b12: {
    folder: 'nissan_sentra_b12_gxe', name: 'Nissan Sentra Coupe (B12) 1990', short: 'Sentra B12', hp: 90, kg: 980, drive: 'FWD', kmh: 170, gears: 5, engine: 'i4', rpm: 6200, tyre: [175, 70, 13], color: '#8f1a24',
  },
  nissan_silvia_s14: {
    folder: 'ddm_nissan_silvia_s14k', name: "Nissan Silvia K's Aero (S14)", short: 'Silvia S14', hp: 220, kg: 1220, drive: 'RWD', kmh: 239, gears: 5, engine: 'i4t', rpm: 7500, tyre: [205, 55, 16], color: '#2b2e33',
    fix: {
      materials: { body: 'lakier', undercar: 'zawieszenie', hlen: 'klosz_przod', ref1: 'lampa_biala', emtl: 'klosz_tyl', ref2: 'klosz_tyl', ref5: 'lampa_czerwona' },
      nodes: { ref_revr: 'lampa_biala', ref_brake: 'lampa_czerwona', ref_itl: 'lampa_pomaranczowa', ref_itr: 'lampa_pomaranczowa' },
    },
    lights: { head: [[0.268, 0.782, 0.528, 0.662, 1.898, 2.182]] },
  },
  nissan_skyline_r32: {
    folder: 'hsrc_ecf_nissan_gtr_r32_raijin', name: 'Nissan Skyline GT-R (R32) Raijin', short: 'Skyline R32', hp: 431, kg: 1463, drive: 'AWD', kmh: 285, gears: 5, engine: 'i6t', rpm: 8000, tyre: [245, 40, 18], color: '#6f7378',
  },
  honda_civic_fn2: {
    folder: 'honda_civic_fn2_Type_R_2009', name: 'Honda Civic Type R (FN2)', short: 'Civic FN2', hp: 201, kg: 1270, drive: 'FWD', kmh: 235, gears: 6, engine: 'i4', rpm: 8200, tyre: [225, 40, 18], color: '#b3161c',
    fix: { materials: { 'Material #22565': 'lakier', FN2S_Body_Paint: 'lakier', FN2S_OEM_WingHood_Paint: 'lakier' } },
    lights: { head: [[0.318, 0.862, 0.538, 0.732, 1.448, 2.042]], tail: [[0.408, 0.822, 0.868, 0.992, -2.012, -1.528]] },
  },
  hyundai_ioniq_6n: {
    folder: 'hyundai_ioniq6n', name: 'Hyundai Ioniq 6 N', short: 'Ioniq 6 N', hp: 641, kg: 2185, drive: 'AWD', kmh: 257, gears: 6, engine: 'ev', rpm: 21000, tyre: [275, 35, 20], color: '#8fb8d8',
    lights: { tail: [[0.458, 0.902, 0.698, 0.892, -2.322, -1.758]] },
  },
  mitsubishi_evo_x: {
    folder: 'no_evo10_gsr_lhd', name: 'Mitsubishi Lancer Evolution X GSR', short: 'Evo X', hp: 295, kg: 1560, drive: 'AWD', kmh: 250, gears: 5, engine: 'i4t', rpm: 7600, tyre: [245, 40, 18], color: '#b3161c',
    fix: { materials: { EXT_body: 'lakier', PUREBLACK_color_001: 'inne' } },
    lights: { head: [[0.418, 0.842, 0.608, 0.802, 1.738, 2.162]], tail: [[0.398, 0.722, 0.908, 0.992, -2.142, -1.958]], stop: [[-0.112, 0.112, 1.028, 1.082, -2.202, -2.148]] },
  },
  porsche_911_gt3rs_991: {
    folder: 'hhrc_porsche_991.2_rs_w', name: 'Porsche 911 GT3 RS (991.2)', short: 'GT3 RS 991', hp: 582, kg: 1413, drive: 'RWD', kmh: 309, gears: 7, engine: 'b6', rpm: 9000, tyre: [265, 35, 20], color: '#4c9a2a', frontWeight: 0.4,
    fix: {
      nodes: { 'Geo_EXT_Window_*': 'szyba', GEO_EXT_Windows: 'szyba', '*gopro*': 'pomin' },
    },
    lights: { head: [[0.538, 0.932, 0.588, 0.862, 1.428, 1.902]], tail: [[0.418, 0.842, 0.688, 0.812, -2.162, -1.688]], stop: [[-0.412, 0.412, 0.938, 1.002, -1.782, -1.708]] },
  },
  porsche_911_rs30: {
    folder: 'jvs_porsche_911_carrera_30', name: 'Porsche 911 Carrera RS 3.0', short: '911 RS 3.0', hp: 230, kg: 900, drive: 'RWD', kmh: 245, gears: 5, engine: 'b6', rpm: 7200, tyre: [215, 60, 15], color: '#e9e9e6', frontWeight: 0.4,
    fix: { materials: { C30_Parabrisas_Interior: 'pomin' } },
    lights: { head: [[0.518, 0.752, 0.468, 0.742, 1.718, 2.102]], tail: [[0.398, 0.722, 0.378, 0.582, -2.012, -1.638]], stop: undefined },
  },
  renault_clio_williams: {
    folder: 'ACFC_clio_williams', name: 'Renault Clio Williams Turbo', short: 'Clio Williams', hp: 221, kg: 990, drive: 'FWD', kmh: 243, gears: 6, engine: 'i4t', rpm: 6600, tyre: [195, 50, 15], color: '#24346b',
    lights: { head: [[0.378, 0.642, 0.538, 0.702, 1.538, 1.702]] },
  },
  shelby_gt350r: {
    folder: 'hhrc_shelby_gt350r_track', name: 'Ford Shelby GT350R 1000R', short: 'GT350R', hp: 634, kg: 1680, drive: 'RWD', kmh: 290, gears: 6, engine: 'v8', rpm: 8250, tyre: [305, 30, 19], color: '#e9e9e6',
    fix: {
      materials: { EXT_TAILIGHT_GLASS: 'lampa_czerwona', '*gopro*': 'pomin' }, nodes: { '*gopro*': 'pomin', go_led02_006: 'pomin' },
    },
    lights: { head: [[0.518, 0.892, 0.538, 0.712, 1.718, 2.192]], tail: [[0.438, 0.772, 0.648, 0.842, -2.312, -2.048]] },
  },
  suzuki_cappuccino: {
    folder: 'ryab_suzuki_cappuccino_bf', name: 'Suzuki Cappuccino BF', short: 'Cappuccino', hp: 123, kg: 705, drive: 'RWD', kmh: 180, gears: 5, engine: 'i3t', rpm: 9300, tyre: [165, 65, 14], color: '#e0b81c',
    lights: { tail: [[0.278, 0.602, 0.548, 0.732, -1.612, -1.448]] },
  },
  toyota_corolla_ae82: {
    folder: 'toyota_ae82_twincam', name: 'Toyota Corolla Twin Cam 16 (AE82)', short: 'Corolla AE82', hp: 115, kg: 975, drive: 'FWD', kmh: 195, gears: 5, engine: 'i4', rpm: 7600, tyre: [185, 60, 14], color: '#b3161c',
  },
  toyota_rav4: {
    folder: 'rav4_prime_2021', name: 'Toyota RAV4 Prime 2021', short: 'RAV4 Prime', hp: 302, kg: 1950, drive: 'AWD', kmh: 188, gears: 6, engine: 'i4', rpm: 6300, tyre: [235, 55, 19], color: '#a3161c',
    lights: { head: [[0.418, 0.852, 0.758, 0.982, 1.648, 2.212]], tail: [[0.338, 0.842, 0.988, 1.172, -2.232, -1.908]] },
  },
  vw_golf_8_clubsport: {
    folder: 'vw_golf_gti_2025', name: 'VW Golf 8 GTI Clubsport 2025', short: 'Golf 8 Clubsport', hp: 479, kg: 1386, drive: 'FWD', kmh: 270, gears: 7, engine: 'i4t', rpm: 7000, tyre: [235, 35, 19], color: '#e9e9e6',
    fix: { materials: { ext_body: 'lakier', red_glass: 'klosz_tyl', red_zad_far_ao: 'lampa_czerwona', red_zad_far_ao2: 'lampa_czerwona', 'SVGMat*': 'pomin' } },
  },
  volvo_245: {
    folder: 'Volvo_245_GL', name: 'Volvo 245 GL Turbo', short: 'Volvo 245', hp: 212, kg: 1300, drive: 'RWD', kmh: 200, gears: 5, engine: 'i4t', rpm: 6800, tyre: [195, 65, 15], color: '#8f1a24',
    fix: { nodes: { 'polymsh_extracted3_SUB*': 'wnetrze' } },
    lights: { head: [[0.298, 0.782, 0.558, 0.772, 2.058, 2.282]], reverse: undefined },
  },
  lexus_lfa: {
    folder: 'lexus_lfa', name: 'Lexus LFA', short: 'LFA', hp: 552, kg: 1570, drive: 'RWD', kmh: 325, gears: 6, engine: 'v10', rpm: 9500, tyre: [265, 35, 20], color: '#f2f2ee',
    fix: { nodes: { lex_lfa_10_cockpit_hooda_body_: 'lakier' } },
    lights: { tail: [[0.408, 0.862, 0.748, 0.912, -2.142, -1.548]] },
  },
  nissan_skyline_r34: {
    folder: 'nissan_gtr_r34_nismo_z_tune_egcu_spec', name: 'Nissan Skyline GT-R Z-Tune (R34)', short: 'Skyline R34', hp: 622, kg: 1495, drive: 'AWD', kmh: 310, gears: 6, engine: 'i6t', rpm: 8500, tyre: [265, 35, 18], color: '#24346b',
    lights: { head: [[0.368, 0.782, 0.538, 0.702, 1.878, 2.192]], tail: [[0.388, 0.752, 0.718, 0.912, -2.192, -2.098]] },
  },
  saab_93_aero: {
    folder: 'saab_93_aero', name: 'Saab 9-3 Aero', short: '9-3 Aero', hp: 205, kg: 1340, drive: 'FWD', kmh: 230, gears: 5, engine: 'i4t', rpm: 6500, tyre: [195, 60, 15], color: '#8e1a1f',
    fix: { materials: { body: 'lakier', black: 'inne' } },
    lights: { head: [[0.268, 0.802, 0.508, 0.672, 1.708, 2.202]], tail: [[0.458, 0.742, 0.698, 0.892, -2.192, -1.938]] },
  },
  datsun_240k: {
    // Made from a GLB: glb-to-mod.mjs
    folder: 'datsun_240k_gt', name: 'Datsun 240K GT 1972', short: '240K GT', hp: 130, kg: 1145, drive: 'RWD', kmh: 185, gears: 5, engine: 'i6', rpm: 6500, tyre: [195, 70, 14], color: '#6b4a1e', scale: 1.085, noCabin: true,
    fix: {
      materials: {
        paint: 'lakier', tire: 'opona', alloy: 'felga', glass: 'szyba', red_glass: 'klosz_tyl', orange_glass: 'lampa_pomaranczowa', headlights: 'lampa_biala', black_paint: 'inne', black_matte: 'inne',
      },
      nodes: { 'Cylinder.0*_black_paint_0': 'felga' },
    },
  },
};
const r3 = (v) => Math.round(v * 1000) / 1000;

function findMod(root, folder) {
  const hit = fs.readdirSync(root, { recursive: true, withFileTypes: true }).find((e) => e.isDirectory() && e.name === folder);
  if (!hit) throw new Error(`Nie ma folderu ${folder} w ${root}`);
  return path.join(hit.parentPath, hit.name);
}

function row({ model, propozycja: p }, car) {
  const { name, short, hp, gears, engine, rpm, tyre: [widthMm, profile, rimIn], color, frontWeight, lights } = car;
  const { width, length, height } = p.CATALOG;
  const { head, headParts, tail, stop, reverse } = p.CAR_LIGHTS;
  if (!model.kierownica && !car.noCabin) throw new Error('Nie znaleziono kierownicy: wskaż ją w "fix"');
  // Without a cabin of its own the car borrows the E46 cockpit, moved like in pack-cars.mjs
  const cockpit = car.noCabin ? [r3(Math.max(-0.02, Math.min(0.12, width / 2 - 0.87))), r3(height - 1.41), r3(model.kola[3].srodek[2] - 1.36)] : [0, 0, 0];
  return {
    name, short, width, length, height, color, hp, gears, engine, rpm,
    tyre: { widthMm, profile, rimIn }, turnRadius: p.CAR_TURN_RADIUS,
    drift: { ...p.CAR_DRIFT_SPECS, ...(frontWeight ? { frontWeight } : {}) },
    lights: { head, headParts, tail: tail ?? [], stop, reverse, ...lights },
    cockpit, mirror: car.mirror ?? model.lusterko, wheel: car.noCabin ? null : [...model.kierownica, r3(model.pochylenieKierownicy)], livery: false, dials: { ...model.zegary, ...car.dials },
    lampsOnBody: car.drawn, popup: p.GLB_CAR_CONFIGS.popup, exhaust: p.EXHAUST_TIPS ?? undefined, ...(car.exhaust ? { exhaust: car.exhaust } : {}),
  };
}

async function main() {
  const [root, ...only] = process.argv.slice(2);
  if (!root) throw new Error('Użycie: node scripts/assetto/mod-cars.mjs <folder z rozpakowanymi modami> [auto ...]');
  const repo = path.join(import.meta.dirname, '../..');
  const out = path.join(import.meta.dirname, 'out');
  if (process.env.MOD_CAR) {
    const id = process.env.MOD_CAR;
    const car = CARS[id];
    const dane = { masaKg: car.kg, mocKM: car.hp, predkoscMaxKmh: car.kmh, obrotyLimit: car.rpm, naped: car.drive };
    const { data, warnings } = await convert(findMod(root, car.folder), out, { id, targetMb: 1.5, sharpCabin: true, drawn: car.drawn, scale: car.scale, overrides: { ...car.fix, dane } });
    fs.writeFileSync(path.join(out, `${id}-row.json`), JSON.stringify(row(data, car)));
    console.log(`${id}: ${Math.round(fs.statSync(path.join(out, `${id}.glb`)).size / 1024)} KB${warnings.map((w) => `\n   ! ${w}`).join('')}`);
    return;
  }
  const kinds = only.length ? only : Object.keys(CARS);
  const queue = process.env.TABLE_ONLY ? [] : [...kinds];
  const failed = [];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let kind = queue.shift(); kind; kind = queue.shift()) {
      const code = await new Promise((done) => spawn(process.execPath, [import.meta.filename, root], { env: { ...process.env, MOD_CAR: kind }, stdio: 'inherit', timeout: 300_000 }).on('exit', done));
      if (code !== 0) failed.push(kind);
    }
  }));
  if (failed.length) throw new Error(`Nie udało się: ${failed.join(', ')}`);
  const models = path.join(repo, 'public/models/mods');
  fs.mkdirSync(models, { recursive: true });
  for (const kind of kinds) fs.copyFileSync(path.join(out, `${kind}.glb`), path.join(models, `${kind}.glb`));
  // Cars not converted now keep the line they have
  const table = path.join(repo, 'src/data/modCars.ts');
  const before = new Map(fs.readFileSync(table, 'utf8').split('\n').flatMap((l) => { const m = /^ {2}(\w+): \{.*\},$/.exec(l); return m ? [[m[1], l]] : []; }));
  const rows = Object.keys(CARS).map((k) => (kinds.includes(k) || !before.has(k) ? `  ${k}: ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(out, `${k}-row.json`), 'utf8')))},` : before.get(k)));
  fs.writeFileSync(table, `/** Written by scripts/assetto/mod-cars.mjs together with public/models/mods: do not edit */
import type { PackCar } from './packCar';

const CARS = {
${rows.join('\n')}
} as const;

export type ModCarKind = keyof typeof CARS;
export const MOD_CARS: Readonly<Record<ModCarKind, PackCar>> = CARS as never;
export const MOD_CAR_KINDS = Object.keys(CARS) as ModCarKind[];
`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
