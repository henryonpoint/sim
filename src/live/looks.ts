/**
 * What people can look like: plain data and the choices there are. Nothing here knows how it is drawn,
 * so the town can be simulated, and a person saved, without it.
 */
export type Kind = 'her' | 'his';
export type Print = 'plain' | 'stripes' | 'pins' | 'checks' | 'plaid' | 'dots' | 'flowers' | 'denim' | 'knit' | 'tie-dye' | 'camo' | 'heart' | 'star' | 'block';
export type Dye = 'skin' | 'hair' | 'tips' | 'brows' | 'eyes' | 'lips' | 'top' | 'top2' | 'bottom' | 'bottom2' | 'shoes' | 'shoes2' | 'glasses' | 'hat' | 'hat2';
export type Shape = 'eyes' | 'eyeSet' | 'eyeTilt' | 'brow' | 'nose' | 'mouth' | 'jaw' | 'chin' | 'cheeks';

export interface Look {
  kind: Kind;
  face: string;
  /** How the face differs from the one it began as, each from -1 to 1. */
  shape?: Partial<Record<Shape, number>>;
  fringe: string | null;
  back: string;
  top: string;
  /** Left out of the picture while `top` is a dress. */
  bottom: string;
  shoes: string;
  socks?: boolean;
  glasses?: string | null;
  hat?: string | null;
  earrings?: string | null;
  colors: Partial<Record<Dye, string>>;
  prints?: { top?: Print; bottom?: Print };
  /** 1 is average height. */
  tall?: number;
  /** From slight (-1) to sturdy (1). */
  build?: number;
}

export interface Choice { id: string; name: string; only?: Kind; /** Which half of the wardrobe a top belongs to. */ dress?: boolean }
const list = (text: string, more: Partial<Choice> = {}): Choice[] => text.split(',').map((x) => { const [id, name] = x.trim().split(':') as [string, string]; return { id, name, ...more }; });
export const FACES: Record<Kind, Choice[]> = {
  her: list('gentle:Gentle, bright:Bright, calm:Calm, lively:Lively, sweet:Sweet, cool:Cool'),
  his: list('easy:Easygoing, keen:Keen, kind:Kind, dreamy:Dreamy'),
};
export const FRINGES = list('none:Off the face, curtain:Curtain bangs, longCurtain:Long curtain bangs, side:Side-swept, sideLeft:Swept the other way, wispy:Wispy bangs, soft:Soft bangs, blunt:French fringe, combed:Side part, quiff:Quiff, slick:Slicked back, crop:Textured crop');
export const BACKS = list('crew:Crew cut, classic:Classic short, buzz:Buzz cut, pixie:Pixie, frenchBob:French bob, bob:Bob, wavyBob:Wavy bob, lob:Shoulder length, tucked:Tucked behind the ears, flow:Medium, long:Long and straight, layers:Long layers, waves:Beach waves, halfUp:Half up, ponytail:Ponytail, lowPony:Low ponytail, bun:Low bun, topKnot:Top knot, braid:Braid, curls:Short curls, curlyBob:Curly bob, afro:Afro, boxBraids:Box braids, locs:Locs');
export const TOPS: Choice[] = [
  ...list('tee:T-shirt, longSleeve:Long sleeve, raglan:Baseball tee, tank:Tank top, sweater:Sweatshirt, hoodie:Hoodie, zipHoodie:Zip hoodie, cardigan:Open cardigan, jacket:Bomber jacket, polo:Polo shirt, vest:Sweater vest, turtleneck:Turtleneck'),
  ...list('cropTee:Cropped tee, crop:Cropped sweatshirt, cropTank:Cropped tank, blouse:Cropped blouse', { only: 'her' }),
  ...list('dress:Dress, sundress:Sundress, maxi:Maxi dress, teeDress:T-shirt dress', { only: 'her', dress: true }),
];
export const BOTTOMS: Choice[] = [
  ...list('jeans:Straight pants, sweatpants:Sweatpants, cropped:Cropped pants, shorts:Shorts, leggings:Leggings'),
  ...list('bikeShorts:Bike shorts, skirt:Straight skirt, pleats:Pleated skirt, flare:Skater skirt, midi:Midi skirt', { only: 'her' }),
];
export const SHOES = list('sneakers:Sneakers, highTops:High tops, boots:Boots, loafers:Loafers');
export const GLASSES = list('none:None, roundGlasses:Round, squareGlasses:Square, boldGlasses:Bold, sunglasses:Sunglasses, roundShades:Round shades');
export const HATS = list('none:None, beanie:Beanie, cap:Cap, capBack:Cap backwards, bucket:Bucket hat, headphones:Headphones');
export const EARRINGS = list('none:None, studs:Studs, hoops:Hoops');
export const PRINTS = list('plain:Plain, stripes:Stripes, pins:Pinstripes, checks:Checks, plaid:Plaid, dots:Dots, flowers:Flowers, denim:Denim, knit:Knit, tie-dye:Tie-dye, camo:Camo, heart:Heart, star:Star, block:Two-tone');
export const SHAPES: { id: Shape; name: string; low: string; high: string }[] = [
  { id: 'eyes', name: 'Eye size', low: 'Smaller', high: 'Bigger' }, { id: 'eyeSet', name: 'Eye spacing', low: 'Closer', high: 'Wider' }, { id: 'eyeTilt', name: 'Eye tilt', low: 'Down', high: 'Up' },
  { id: 'brow', name: 'Eyebrows', low: 'Lower', high: 'Higher' }, { id: 'nose', name: 'Nose', low: 'Smaller', high: 'Bigger' }, { id: 'mouth', name: 'Mouth', low: 'Narrower', high: 'Wider' },
  { id: 'cheeks', name: 'Cheeks', low: 'Slimmer', high: 'Fuller' }, { id: 'jaw', name: 'Jaw', low: 'Softer', high: 'Stronger' }, { id: 'chin', name: 'Chin', low: 'Shorter', high: 'Longer' },
];

export const SKINS = ['#f5d3be', '#f0c7ab', '#e9b996', '#e0ab86', '#cb9069', '#ad7350', '#8d5a3d', '#6c422d', '#4e2f22'];
export const HAIRS = ['#1d1b22', '#33252a', '#523528', '#7a4c31', '#a56e42', '#c99a5c', '#e9cd93', '#f3e9d6', '#8f3a2a', '#c8603a', '#b9bcc6', '#e59ab4', '#a98bd0', '#6b87c9', '#5fb2ad'];
export const EYES = ['#7b4a2a', '#4a3226', '#a8742c', '#4d8a4a', '#2f8f86', '#3f7fc4', '#6fa3d8', '#7a6bc2', '#7c8794'];
export const LIPS = ['#d98a80', '#cf6f70', '#c0525c', '#a8434c', '#8f4a44', '#e39a9a'];
export const CLOTHS = ['#ffffff', '#f3eadb', '#d9cdb8', '#b99a74', '#8a6a4c', '#5d4638', '#a9adb5', '#6d727d', '#3d424d', '#23252d', '#c4483f', '#e27b58', '#f0b45a', '#f4d675', '#a9bd7a', '#5f8a5c', '#33594c', '#7cc0b8', '#8fbfe0', '#4f86c6', '#2f4a80', '#b9a3dc', '#7a5aa8', '#f3b9c6', '#dd7396', '#8d3350'];
export const SWATCHES: Record<Dye, string[]> = { skin: SKINS, hair: HAIRS, tips: HAIRS, brows: HAIRS, eyes: EYES, lips: LIPS, top: CLOTHS, top2: CLOTHS, bottom: CLOTHS, bottom2: CLOTHS, shoes: CLOTHS, shoes2: CLOTHS, glasses: CLOTHS, hat: CLOTHS, hat2: CLOTHS };

export const isDress = (top: string): boolean => TOPS.some((x) => x.id === top && x.dress);
const has = (choices: readonly Choice[], id: unknown, kind: Kind): id is string => choices.some((c) => c.id === id && (!c.only || c.only === kind));
/** The choices open to a body. */
export const open = (choices: readonly Choice[], kind: Kind): Choice[] => choices.filter((c) => !c.only || c.only === kind);

/** A quarter dark, half dark: for brows from hair, for laces from shoes. */
const shade = (hex: string, k: number): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`;
const bright = (hex: string): number => [1, 3, 5].reduce((s, i, q) => s + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][q]!, 0) / 255;
/** Every color of someone, the ones never chosen included. */
export function dyes(look: Look): Record<Dye, string> {
  const c = look.colors, hair = c.hair ?? HAIRS[1]!, top = c.top ?? '#ffffff', bottom = c.bottom ?? '#3d424d', skin = c.skin ?? SKINS[1]!;
  return {
    skin, hair, tips: c.tips ?? hair, brows: c.brows ?? (bright(hair) > 0.6 ? shade(hair, 0.5) : bright(hair) > 0.35 ? shade(hair, 0.56) : shade(hair, look.kind === 'his' ? 0.62 : 0.8)), eyes: c.eyes ?? EYES[0]!, lips: c.lips ?? LIPS[0]!,
    top, top2: c.top2 ?? top, bottom, bottom2: c.bottom2 ?? shade(bottom, 0.7), shoes: c.shoes ?? '#ffffff', shoes2: c.shoes2 ?? '#ffffff',
    glasses: c.glasses ?? '#23252d', hat: c.hat ?? '#3d424d', hat2: c.hat2 ?? c.hat ?? '#3d424d',
  };
}

type Rnd = () => number;
const pick = <T>(a: readonly T[], rnd: Rnd): T => a[Math.min(a.length - 1, Math.floor(rnd() * a.length))]!;
/** Clothes that go together. */
export function outfit(kind: Kind, rnd: Rnd): Pick<Look, 'top' | 'bottom' | 'shoes' | 'prints'> & { colors: Look['colors'] } {
  const neutral = ['#ffffff', '#f3eadb', '#d9cdb8', '#a9adb5', '#3d424d', '#23252d', '#2f4a80'], lively = kind === 'his' ? ['#c4483f', '#b5623c', '#d79a3f', '#7f9458', '#4c7350', '#33594c', '#3f8a86', '#8fbfe0', '#4f86c6', '#2f4a80', '#6a3440'] : ['#c4483f', '#e27b58', '#f0b45a', '#a9bd7a', '#5f8a5c', '#33594c', '#7cc0b8', '#8fbfe0', '#4f86c6', '#b9a3dc', '#f3b9c6', '#dd7396', '#8d3350'];
  const top = pick(open(TOPS, kind), rnd), denim = rnd() < 0.55, calm = rnd() < 0.45;
  let bottom = pick(open(BOTTOMS, kind), rnd).id;
  // Sweatpants with a blouse, or leggings under a polo, look like a mistake.
  if (['polo', 'vest', 'blouse', 'turtleneck'].includes(top.id) && ['sweatpants', 'leggings', 'bikeShorts'].includes(bottom)) bottom = kind === 'her' ? pick(['jeans', 'skirt', 'midi', 'pleats'], rnd) : 'jeans';
  if (kind === 'his' && bottom === 'leggings') bottom = 'jeans';
  const a = pick(calm ? neutral : lively, rnd), b = pick(calm ? lively : neutral, rnd), low = denim ? pick(['#4f6fa0', '#34507e', '#8fb0d0', '#2c3448'], rnd) : pick(['#23252d', '#3d424d', '#d9cdb8', '#8a6a4c', '#f3eadb', '#5f6f58', '#2f4a80'], rnd);
  const over = ['zipHoodie', 'cardigan', 'jacket', 'vest', 'raglan'].includes(top.id);
  const print: Print = over ? 'plain' : pick<Print>(top.dress ? ['plain', 'plain', 'flowers', 'dots', 'stripes', 'plaid'] : kind === 'his' ? ['plain', 'plain', 'plain', 'plain', 'stripes', 'plaid', 'block', 'knit', 'camo', 'star'] : ['plain', 'plain', 'plain', 'stripes', 'heart', 'star', 'plaid', 'block', 'knit', 'dots', 'tie-dye'], rnd);
  const jeans = denim && ['jeans', 'cropped', 'shorts', 'skirt'].includes(bottom);
  return { top: top.id, bottom, shoes: pick(['sneakers', 'sneakers', 'highTops', 'boots', 'loafers'], rnd), prints: { top: print, bottom: jeans ? 'denim' : bottom === 'pleats' && rnd() < 0.5 ? 'plaid' : 'plain' },
    colors: { top: a, top2: a === b ? '#ffffff' : b, bottom: low, bottom2: jeans ? '#6b4a32' : undefined, shoes: pick(['#ffffff', '#ffffff', '#23252d', '#c4483f', '#8a6a4c', '#4f86c6', '#f3eadb'], rnd), shoes2: '#ffffff' } };
}
/** Somebody new. */
export function anyone(rnd: Rnd, kind: Kind = rnd() < 0.5 ? 'her' : 'his'): Look {
  const skin = pick(SKINS, rnd), deep = SKINS.indexOf(skin) > 4, wear = outfit(kind, rnd), at = (n: number) => Math.round((rnd() * 2 - 1) * n * 100) / 100;
  const textured = deep && rnd() < 0.7;
  const back = textured ? pick(kind === 'her' ? ['afro', 'curlyBob', 'boxBraids', 'curls', 'bun', 'locs', 'braid'] : ['curls', 'buzz', 'locs', 'afro', 'curls'], rnd) : pick(kind === 'her' ? ['long', 'layers', 'layers', 'waves', 'waves', 'lob', 'lob', 'frenchBob', 'bob', 'wavyBob', 'tucked', 'halfUp', 'ponytail', 'ponytail', 'lowPony', 'bun', 'topKnot', 'braid', 'pixie', 'curlyBob'] : ['crew', 'classic', 'classic', 'classic', 'flow', 'flow', 'flow', 'curls'], rnd);
  const smooth = !['afro', 'curls', 'boxBraids', 'locs', 'buzz', 'curlyBob'].includes(back);
  const fringe = !smooth || (rnd() < 0.2 && kind === 'her' && !['frenchBob', 'pixie'].includes(back)) ? null : pick(kind === 'her' ? back === 'pixie' ? ['side', 'sideLeft', 'crop'] : ['curtain', 'side', 'sideLeft', 'wispy', 'wispy', 'soft', 'soft', 'blunt', 'blunt'] : back === 'flow' ? ['soft', 'soft', 'crop', 'side'] : ['quiff', 'combed', 'crop', 'crop', 'soft', 'side', 'sideLeft'], rnd);
  const hair = pick(deep ? HAIRS.slice(0, 4) : rnd() < 0.04 ? HAIRS.slice(10) : rnd() < 0.86 ? [...HAIRS.slice(0, 6), ...HAIRS.slice(0, 4), ...(kind === 'her' ? HAIRS.slice(4, 7) : [])] : [HAIRS[8]!, HAIRS[9]!, HAIRS[7]!], rnd);
  return {
    kind, face: pick(FACES[kind], rnd).id, fringe, back, top: wear.top, bottom: wear.bottom, shoes: wear.shoes, prints: wear.prints, socks: rnd() < 0.7,
    shape: { eyes: at(0.5), jaw: at(0.7), chin: at(0.5), nose: at(0.6), mouth: at(0.5), cheeks: at(0.6), eyeTilt: at(0.6), brow: at(0.5) },
    glasses: rnd() < 0.2 ? pick(GLASSES.slice(1), rnd).id : null, hat: smooth && !['topKnot', 'ponytail', 'bun'].includes(back) && rnd() < 0.16 ? pick(HATS.slice(1), rnd).id : null, earrings: kind === 'her' && rnd() < 0.5 ? pick(EARRINGS.slice(1), rnd).id : null,
    colors: { skin, hair, eyes: pick(deep ? EYES.slice(0, 3) : EYES, rnd), lips: pick(kind === 'her' ? LIPS : LIPS.slice(0, 1), rnd), hat: pick(CLOTHS, rnd), ...wear.colors },
    tall: 0.96 + rnd() * 0.09, build: at(0.7),
  };
}
const seeded = (n: number): Rnd => { let s = (n * 7919 + 13) % 2147483647; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

/** The people one meets in town. Each is drawn once however often they are about, so this is also how many shapes there are. */
export const CAST: Look[] = Array.from({ length: 24 }, (_, i) => anyone(seeded(i + 3), i % 2 ? 'her' : 'his'));
/** Who the player is before they choose. */
export const FIRST: Look = {
  kind: 'her', face: 'gentle', fringe: 'soft', back: 'frenchBob', top: 'tank', bottom: 'shorts', shoes: 'sneakers', socks: true,
  colors: { skin: SKINS[1], hair: '#2b2226', eyes: '#8a4a2c', top: '#ffffff', bottom: '#2f4a80', bottom2: '#ffffff', shoes: '#ffffff', shoes2: '#ffffff' },
};

/** What was saved, made whole: older games kept a name here, and a hand can have been at it. */
export function sound(saved: unknown): Look {
  const x = saved as (Partial<Look> & { who?: string }) | null | undefined;
  if (!x || typeof x !== 'object') return FIRST;
  if (x.kind !== 'her' && x.kind !== 'his') { const old = ['max', 'june', 'theo', 'amara', 'leo', 'mei', 'omar', 'sofia', 'finn', 'zadie', 'kai', 'ruby', 'sam', 'nia', 'hugo', 'ivy', 'dev', 'lila', 'cole', 'wren', 'teo', 'bea', 'noa', 'pip'].indexOf(x.who ?? ''); return CAST[old] ?? FIRST; }
  const { kind } = x, base = CAST.find((c) => c.kind === kind)!, num = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
  const some = (choices: readonly Choice[], id: unknown) => (has(choices, id, kind) && id !== 'none' ? id : null);
  const colors = Object.fromEntries(Object.entries(x.colors ?? {}).filter(([k, v]) => k in SWATCHES && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))) as Look['colors'];
  const print = (p: unknown): Print => (PRINTS.some((q) => q.id === p) ? (p as Print) : 'plain');
  return {
    kind, face: has(FACES[kind], x.face, kind) ? x.face : FACES[kind][0]!.id, fringe: some(FRINGES, x.fringe), back: has(BACKS, x.back, kind) ? x.back : base.back,
    top: has(TOPS, x.top, kind) ? x.top : 'tee', bottom: has(BOTTOMS, x.bottom, kind) ? x.bottom : 'jeans', shoes: has(SHOES, x.shoes, kind) ? x.shoes : 'sneakers', socks: x.socks !== false,
    glasses: some(GLASSES, x.glasses), hat: some(HATS, x.hat), earrings: some(EARRINGS, x.earrings), colors, prints: { top: print(x.prints?.top), bottom: print(x.prints?.bottom) },
    shape: Object.fromEntries(SHAPES.map((s) => [s.id, num(x.shape?.[s.id], -1, 1, 0)])), tall: num(x.tall, 0.88, 1.12, 1), build: num(x.build, -1, 1, 0),
  };
}
/** The same person in the clothes of another kind of body, where those exist. */
export const become = (look: Look, kind: Kind): Look => sound({ ...look, kind, face: FACES[kind][0]!.id, top: has(TOPS, look.top, kind) ? look.top : 'tee', bottom: has(BOTTOMS, look.bottom, kind) ? look.bottom : 'jeans' });

export type Slot = 'face' | 'fringe' | 'back' | 'top' | 'bottom' | 'shoes' | 'glasses' | 'hat' | 'earrings';
const SLOTS: [Slot, (kind: Kind) => readonly Choice[]][] = [['face', (k) => FACES[k]], ['fringe', () => FRINGES], ['back', () => BACKS], ['top', () => TOPS], ['bottom', () => BOTTOMS], ['shoes', () => SHOES], ['glasses', () => GLASSES], ['hat', () => HATS], ['earrings', () => EARRINGS]];
export const choicesOf = (slot: Slot, kind: Kind): Choice[] => open(SLOTS.find(([s]) => s === slot)![1](kind), kind);
/** Every choice there is a small picture of, in the order they lie on `portraits.webp`. */
export const PICTURES: { kind: Kind; slot: Slot; id: string }[] = (['her', 'his'] as const).flatMap((kind) => SLOTS.flatMap(([slot]) => choicesOf(slot, kind).map(({ id }) => ({ kind, slot, id }))));
export const PICTURE_COLUMNS = 12;
/** Someone wearing just that, for its picture. */
export function pictured({ kind, slot, id }: { kind: Kind; slot: Slot; id: string }): Look {
  const her = kind === 'her', plain: Look = {
    kind, face: her ? 'gentle' : 'easy', fringe: null, back: her ? 'lowPony' : 'crew', top: 'tee', bottom: 'jeans', shoes: 'sneakers',
    colors: { skin: SKINS[2], hair: '#6a452f', eyes: EYES[0], top: '#8fb5cf', top2: '#f3eadb', bottom: '#46658f', shoes: '#c9635a', shoes2: '#ffffff', glasses: '#23252d', hat: '#5f8a5c', hat2: '#f3eadb' },
  };
  if (slot === 'face') return { ...plain, face: id, fringe: her ? 'curtain' : 'combed', back: her ? 'lob' : 'classic' };
  if (slot === 'fringe') return { ...plain, fringe: id === 'none' ? null : id, back: her ? 'lob' : 'classic' };
  if (slot === 'back') return { ...plain, back: id, fringe: ['classic', 'flow'].includes(id) && !her ? 'combed' : null };
  if (slot === 'hat') return { ...plain, hat: id === 'none' ? null : id, back: her ? 'lob' : 'classic' };
  return { ...plain, [slot]: id === 'none' ? null : id };
}
