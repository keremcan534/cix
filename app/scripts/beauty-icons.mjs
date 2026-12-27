// The line icons of the Güzellik panel (components/beauty/studio.tsx), our own drawings: writes
// assets/icons/beauty/<item>.png (96 px, white on clear; the panel tints them). Run it after a change here:
//   node scripts/beauty-icons.mjs "<path to chrome>"
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const face = '<path d="M24 7c-9 0-14 6-14 15 0 10 6 19 14 19s14-9 14-19c0-9-5-15-14-15z"/>';
const smallFace = '<path d="M24 12c-6.500 0-10 4.500-10 11 0 7.500 4.500 14 10 14s10-6.500 10-14c0-6.500-3.500-11-10-11z"/>';
const eyes2 = '<path d="M17 21h3M28 21h3"/>';
const smile = '<path d="M19.500 31c2.500 2.600 6.500 2.600 9 0"/>';
const eye = '<path d="M7 25c4.500-7 10-10.500 17-10.500S36.500 18 41 25c-4.500 7-10 10.500-17 10.500S11.500 32 7 25z"/><circle cx="24" cy="25" r="5"/>';
const midEye = '<path d="M11 25c3.500-5.500 8-8 13-8s9.500 2.500 13 8c-3.500 5.500-8 8-13 8s-9.500-2.500-13-8z"/><circle cx="24" cy="25" r="3.800"/>';
const nose = '<path d="M26 8c-1 8-3 13-7 19-2.500 3.800-.5 7.500 3.500 7 1.500 2.500 5 2.500 6.500 0 3.500.5 5.500-2 4.500-5"/>';
const lips = '<path d="M8 25c5-5 9-8 12-8 2 0 3 1 4 1s2-1 4-1c3 0 7 3 12 8-5 6-10 9-16 9S13 31 8 25z"/><path d="M8 25c6 1 10 1.500 16 1.500S34 26 40 25"/>';
const spark = (x, y, r) => `<path d="M${x} ${y - r}c.5 ${r * 0.7} ${r * 0.3} ${r} ${r} ${r}c-${r * 0.7} 0-${r} .3-${r} ${r}c0-${r * 0.7}-.3-${r}-${r}-${r}c${r * 0.7} 0 ${r}-.3 ${r}-${r}z" fill="#fff"/>`;
const arrow = (x1, y1, x2, y2) => {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (d) => `${(x2 - 4.5 * Math.cos(a + d)).toFixed(1)} ${(y2 - 4.5 * Math.sin(a + d)).toFixed(1)}`;
  return `<path d="M${x1} ${y1}L${x2} ${y2}M${p(0.6)}L${x2} ${y2}L${p(-0.6)}"/>`;
};
const dots = (list, r = 1.4) => list.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="none"/>`).join('');

export const ICONS = {
  smooth: face + '<path d="M24 7v34"/>' + dots([[17, 18], [15.5, 25], [19, 30], [20, 23]]),
  whiten: face + eyes2 + smile + spark(38, 9, 5),
  glow: '<circle cx="24" cy="24" r="8"/><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.300 11.300l3.500 3.500M33.200 33.200l3.500 3.500M36.700 11.300l-3.500 3.500M14.800 33.200l-3.500 3.500"/>',
  bigEyes: midEye + arrow(13, 14, 7, 8) + arrow(35, 14, 41, 8) + arrow(13, 36, 7, 42) + arrow(35, 36, 41, 42),
  slimFace: face + arrow(3, 31, 10, 28) + arrow(45, 31, 38, 28),
  graceful: '<path d="M24 7c-9 0-13.500 6-13.500 14C10.500 31 18 37 24 42c6-5 13.500-11 13.500-21 0-8-4.500-14-13.500-14z"/>' + eyes2 + smile,
  smallFace: smallFace + '<path d="M24 5c-11.500 0-17 7.500-17 18 0 11.500 7 21 17 21s17-9.500 17-21C41 12.500 35.500 5 24 5z" stroke-dasharray="1 5"/>',
  narrowFace: '<path d="M24 6c-7 0-11 6-11 16 0 11 5 20 11 20s11-9 11-20c0-10-4-16-11-16z"/>' + arrow(3, 23, 10, 23) + arrow(45, 23, 38, 23),
  smallHead: smallFace + arrow(6, 6, 12, 12) + arrow(42, 6, 36, 12) + arrow(6, 42, 12, 36) + arrow(42, 42, 36, 36),
  roundEyes: '<circle cx="24" cy="24" r="13"/><circle cx="24" cy="24" r="5"/><path d="M24 4v3M24 41v3M8 12l2 1.500M40 12l-2 1.500M8 36l2-1.500M40 36l-2-1.500"/>',
  eyeDistance: '<path d="M3 24c2.500-4.500 5-6.500 8.500-6.500s6 2 8.500 6.500c-2.500 4.500-5 6.500-8.500 6.500S5.500 28.500 3 24zM28 24c2.500-4.500 5-6.500 8.500-6.500S42.500 19.500 45 24c-2.500 4.500-5 6.500-8.500 6.500S30.500 28.500 28 24z"/>' + dots([[11.5, 24], [36.5, 24]], 2.2) + arrow(20, 38, 12, 38) + arrow(28, 38, 36, 38),
  eyeLift: midEye + arrow(24, 14, 24, 6) + arrow(24, 36, 24, 43),
  eyeTilt: '<g transform="rotate(-14 24 25)">' + midEye + '</g>' + arrow(37, 16, 42, 9) + arrow(11, 34, 6, 41),
  innerCorner: midEye + dots([[4, 25], [8, 25], [6, 21.5], [6, 28.5]]),
  outerCorner: midEye + dots([[44, 25], [40, 25], [42, 21.5], [42, 28.5]]),
  brightEyes: eye + spark(38, 11, 6),
  darkCircles: '<path d="M8 20c4.500-6 9.500-9 16-9s11.500 3 16 9c-4.500 6-9.500 9-16 9S12.500 26 8 20z"/><circle cx="24" cy="20" r="4.500"/>' + dots([[12, 32], [18, 35.5], [24, 36.7], [30, 35.5], [36, 32]]),
  smileLines: '<path d="M20 12c-1 5-4 7-4 10 0 2 2 3 4 2.500M28 12c1 5 4 7 4 10 0 2-2 3-4 2.500"/><path d="M17.500 34c4 3.500 9 3.500 13 0"/><path d="M12 24c-2.500 3-3.500 6-3 10M36 24c2.500 3 3.500 6 3 10" stroke-dasharray="1 4.500"/>',
  teeth: '<path d="M14 9c-5 0-8 4-7 10 1 5 2 6 3 12 .7 4.500 1.500 9 4 9 3.500 0 2.500-12 7-12s3.500 12 7 12c2.500 0 3.300-4.500 4-9 .6-3.500 1.300-5.500 2-7.500"/><path d="M14 9c3 0 4.500 2 7 2 2 0 3.500-1.500 6-1.800"/>' + spark(37, 13, 7),
  chin: face + '<path d="M19 21h.1M29 21h.1"/>' + '<path d="M18 34c3.500 3 8.500 3 12 0"/>' + arrow(24, 26, 24, 32),
  jaw: '<path d="M10 14c0 10 1 14 5 19 3 4 5.500 7 9 7s6-3 9-7c4-5 5-9 5-19"/>' + arrow(5, 38, 12, 33) + arrow(43, 38, 36, 33),
  forehead: '<path d="M10 24c0-11 5-17 14-17s14 6 14 17"/><path d="M14 27c3-1.500 5-1.500 8 0M26 27c3-1.500 5-1.500 8 0"/><path d="M18 33h.1M30 33h.1"/>' + arrow(24, 20, 24, 12),
  cheekbones: face + '<path d="M13.500 25c2 1 4 3 5 5.500M34.500 25c-2 1-4 3-5 5.500"/>' + eyes2,
  cheeks: face + eyes2 + dots([[15.5, 28], [18.5, 30], [15.8, 32], [32.5, 28], [29.5, 30], [32.2, 32]]),
  noseSlim: nose + arrow(6, 31, 13, 31) + arrow(44, 31, 38.5, 31),
  noseLength: '<g transform="translate(-5 0)">' + nose + '</g>' + arrow(40, 21, 40, 9) + arrow(40, 27, 40, 39),
  noseLift: nose + arrow(12, 40, 12, 30) + dots([[18, 40], [24, 41], [30, 40]]),
  lips: lips + arrow(24, 12, 24, 5) + arrow(24, 38, 24, 45),
  midface: face + '<path d="M16 19h16M18 31h12"/>' + '<path d="M24 21.500v7" />' + '<path d="M22 23.500l2-2 2 2M22 26.500l2 2 2-2"/>',
  smile: '<path d="M10 21c3 9 8 13 14 13s11-4 14-13"/><path d="M10 21c5 3 9 4 14 4s9-1 14-4"/>' + arrow(7, 16, 4, 10) + arrow(41, 16, 44, 10),
  hairline: '<path d="M10 24c0 10 6 17 14 17s14-7 14-17"/><path d="M9 25c-1-11 5-18 15-18s16 7 15 18c-2-6-5-9-9-10-6 2-13 2-17 1-2 2-3 5-4 9z"/>' + '<path d="M18 28h.1M30 28h.1"/>',
  brightness: '<circle cx="24" cy="24" r="7.5"/><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M36.7 11.3l-3.5 3.5M14.8 33.2l-3.5 3.5"/>',
  contrast: '<circle cx="24" cy="24" r="16"/><path d="M24 8a16 16 0 0 1 0 32z" fill="#fff"/>',
  saturation: '<path d="M24 6c7 8 12 14 12 21a12 12 0 0 1-24 0c0-7 5-13 12-21z"/><path d="M24 39a12 12 0 0 0 12-12H12a12 12 0 0 0 12 12z" fill="#fff"/>',
  sharpness: '<path d="M24 8l17 31H7z"/><path d="M24 8v31"/>',
  clarity: '<path d="M5 37l12-18 7 10 5-7 14 15z"/><circle cx="33" cy="13" r="4"/>',
  denoise: '<rect x="8" y="8" width="32" height="32" rx="8"/>' + dots([[15, 15], [21, 15], [15, 21], [27, 15], [21, 21], [15, 27]], 1.8) + '<path d="M22 34l12-12M29 34l5-5"/>',
  tint: '<circle cx="24" cy="17" r="9"/><circle cx="16.500" cy="30" r="9"/><circle cx="31.500" cy="30" r="9"/>',
  temperature: '<path d="M20 27V11a4 4 0 0 1 8 0v16a8 8 0 1 1-8 0z"/><circle cx="24" cy="33.500" r="3" fill="#fff"/><path d="M24 30V17M34 12h5M34 18h3M34 24h5"/>',
  bgBlur: '<circle cx="24" cy="18" r="6"/><path d="M12 39c0-7 5-11 12-11s12 4 12 11"/>' + dots([[7, 8], [14, 6], [34, 6], [41, 8], [5, 16], [43, 16], [5, 25], [43, 25], [6, 33], [42, 33]], 1.6),
  none: '<circle cx="24" cy="24" r="15"/><path d="M13.500 13.500l21 21"/>',
  compare: '<rect x="7" y="9" width="34" height="30" rx="7"/><path d="M24 9h10a7 7 0 0 1 7 7v16a7 7 0 0 1-7 7H24z" fill="#fff"/>',
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const chrome = process.argv[2] ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const out = path.join(import.meta.dirname, '../assets/icons/beauty');
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beauty-icons-'));
  // One sheet in one run of Chrome, cut into icons by ffmpeg.
  const names = Object.keys(ICONS);
  const cols = 8;
  const rows = Math.ceil(names.length / cols);
  const cell = (n, i) => `<g transform="translate(${(i % cols) * 48} ${Math.floor(i / cols) * 48})">${ICONS[n]}</g>`;
  const html = `<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${cols * 96}" height="${rows * 96}" viewBox="0 0 ${cols * 48} ${rows * 48}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${names.map(cell).join('')}</svg></body>`;
  fs.writeFileSync(path.join(tmp, 'a.html'), html);
  const sheet = path.join(tmp, 'sheet.png');
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000', `--user-data-dir=${path.join(tmp, 'p')}`, `--window-size=${cols * 96},${rows * 96}`, `--screenshot=${sheet}`, pathToFileURL(path.join(tmp, 'a.html')).href], { stdio: 'ignore' });
  names.forEach((n, i) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', sheet, '-vf', `crop=96:96:${(i % cols) * 96}:${Math.floor(i / cols) * 96}`, '-frames:v', '1', '-compression_level', '9', path.join(out, `${n}.png`)]));
  console.log(`${names.length} icons, sheet: ${sheet}`);
}
