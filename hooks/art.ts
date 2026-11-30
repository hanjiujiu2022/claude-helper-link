// 小螃蟹动画（SVG 自带的 SMIL 动画，不用脚本）：头像、额度水池、上下文吃东西。
// 螃蟹画在 16×16 的格子里，再按需要放大。

const INK = '#2B2B2B'

export type Level = 'calm' | 'tight' | 'boil'

/** 用了多少 → 哪一档：低于 70% 蓝色玩水；70% 起冒泡变橙；90% 起沸腾变红 */
export const levelOf = (percent: number): Level => (percent >= 90 ? 'boil' : percent >= 70 ? 'tight' : 'calm')

export const LEVEL_COLOR: Record<Level, string> = {
  calm: '#4C8DF6',
  tight: '#E8A33B',
  boil: '#E5484D',
}

type Eyes = 'open' | 'closed' | 'dizzy'
type Mouth = 'none' | 'chomp' | 'open'

type CrabLook = {
  body: string
  cheek: string
  eyes?: Eyes
  mouth?: Mouth
  legs?: boolean // 腿划动
  claws?: boolean // 钳子一开一合
  sweat?: boolean
  speed?: number // 动作快慢，1 是正常
}

const anim = (attr: string, values: string, dur: number, extra = '') =>
  `<animate attributeName="${attr}" values="${values}" dur="${dur}s" repeatCount="indefinite"${extra}/>`

const move = (values: string, dur: number, extra = '') =>
  `<animateTransform attributeName="transform" type="translate" values="${values}" dur="${dur}s" repeatCount="indefinite"${extra}/>`

/** 一只 16×16 的像素小螃蟹（不含底盘），各部位带动画 */
export const crabGroup = (look: CrabLook): string => {
  const s = look.speed ?? 1
  const b = look.body
  const legsA = `<rect x="4" y="10" width="1" height="2" fill="${b}"/><rect x="9" y="10" width="1" height="2" fill="${b}"/>`
  const legsB = `<rect x="6" y="10" width="1" height="2" fill="${b}"/><rect x="11" y="10" width="1" height="2" fill="${b}"/>`
  const legs = look.legs
    ? `<g>${legsA}${move('0 0;0 -0.7;0 0', 0.5 / s)}</g><g>${legsB}${move('0 -0.7;0 0;0 -0.7', 0.5 / s)}</g>`
    : `${legsA}${legsB}`
  const clawL = `<rect x="1" y="6" width="2" height="2" fill="${b}"/><rect x="1" y="4.8" width="1" height="1.2" fill="${b}"/>`
  const clawR = `<rect x="13" y="6" width="2" height="2" fill="${b}"/><rect x="14" y="4.8" width="1" height="1.2" fill="${b}"/>`
  const claws = look.claws
    ? `<g>${clawL}${move('0 0;0 -0.8;0 0;0 0', 1.2 / s)}</g><g>${clawR}${move('0 0;0 0;0 -0.8;0 0', 1.2 / s)}</g>`
    : `${clawL}${clawR}`
  const body = `<rect x="3" y="5" width="10" height="5" fill="${b}"/>`
  const eyes =
    look.eyes === 'closed'
      ? `<rect x="4.6" y="7" width="1.8" height="0.5" fill="${INK}"/><rect x="9.6" y="7" width="1.8" height="0.5" fill="${INK}"/>`
      : look.eyes === 'dizzy'
        ? `<path d="M4.6 6.1 L6 7 L4.6 7.9 M11.4 6.1 L10 7 L11.4 7.9" stroke="${INK}" stroke-width="0.5" fill="none"/>`
        : `<rect x="5" y="6" width="1" height="2" fill="${INK}">${anim('height', '2;2;0.3;2', 3.6, ' keyTimes="0;0.9;0.95;1"')}${anim('y', '6;6;6.85;6', 3.6, ' keyTimes="0;0.9;0.95;1"')}</rect>` +
          `<rect x="10" y="6" width="1" height="2" fill="${INK}">${anim('height', '2;2;0.3;2', 3.6, ' keyTimes="0;0.9;0.95;1"')}${anim('y', '6;6;6.85;6', 3.6, ' keyTimes="0;0.9;0.95;1"')}</rect>`
  const mouth =
    look.mouth === 'chomp'
      ? `<rect x="7" y="8.4" width="2" height="0.5" fill="${INK}">${anim('height', '0.4;1.3;0.4', 0.45 / s)}${anim('y', '8.6;8.2;8.6', 0.45 / s)}</rect>`
      : look.mouth === 'open'
        ? `<rect x="7" y="8" width="2" height="1.6" fill="${INK}"/>`
        : ''
  const cheeks = `<rect x="4" y="8" width="1" height="1" fill="${look.cheek}"/><rect x="11" y="8" width="1" height="1" fill="${look.cheek}"/>`
  const sweat = look.sweat
    ? `<path d="M14.6 2.2 q0.9 1.3 0 1.9 q-0.9 -0.6 0 -1.9z" fill="#7EC8F2">${move('0 0;0 2.2', 1.4)}${anim('opacity', '1;0', 1.4)}</path>`
    : ''
  return `${legs}${claws}${body}${eyes}${mouth}${cheeks}${sweat}`
}

const svg = (viewBox: string, width: number, height: number, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}" shape-rendering="crispEdges">${inner}</svg>`

/** 动态头像：圆底 + 上下晃、眨眼、钳子开合、腿划的小螃蟹 */
export const avatarSvg = (body: string, disc: string, cheek: string): string =>
  svg(
    '0 0 16 16',
    64,
    64,
    `<circle cx="8" cy="8" r="8" fill="${disc}" shape-rendering="geometricPrecision"/>` +
      `<g>${crabGroup({ body, cheek, legs: true, claws: true })}${move('0 0.3;0 -0.4;0 0.3', 1.6)}</g>`,
  )

// 波浪：周期 40，左右平移一个周期就无缝循环
const wavePath = (surface: number, bottom: number) => {
  let d = `M-40 ${surface}`
  for (let x = -40; x < 320; x += 40) d += ` q10 -3 20 0 t20 0`
  return `${d} L320 ${bottom} L-40 ${bottom} Z`
}

// 固定的「随机」位置，画面每次都一样
const spots = (count: number, seed: number) =>
  Array.from({ length: count }, (_, i) => ((i * 97 + seed * 53) % 180) + 10)

/**
 * 额度水池：螃蟹游到的位置 = 用了多少。
 * 富裕：蓝螃蟹玩水溅水花；紧张：水冒泡、螃蟹变橙出汗；用光：水沸腾冒蒸汽、红色烤螃蟹。
 */
export const poolSvg = (percent: number): string => {
  const p = Math.max(0, Math.min(100, percent)) / 100
  const level = levelOf(percent)
  const color = LEVEL_COLOR[level]
  const surface = 26
  const crabX = 4 + p * (200 - 8 - 32)
  const crabY = 8
  const look: CrabLook =
    level === 'calm'
      ? { body: '#4C8DF6', cheek: '#A9C8FB', legs: true, claws: true }
      : level === 'tight'
        ? { body: '#E8A33B', cheek: '#F6CF8E', legs: true, claws: true, sweat: true, speed: 1.4 }
        : { body: '#D6453D', cheek: '#F08A7E', eyes: 'closed' }
  const bob =
    level === 'boil' ? move('0 0;0.4 -0.5;-0.4 0;0 -0.3;0 0', 0.6) : level === 'tight' ? move('0 0;0 -1;0 0', 1.1) : move('0 0;0 -1.4;0 0', 1.6)

  let extras = ''
  if (level === 'calm') {
    // 溅起的小水花
    extras = [-6, 34, 14]
      .map(
        (dx, i) =>
          `<circle cx="${crabX + 16 + dx}" cy="${surface}" r="1.4" fill="${color}" opacity="0">` +
          `${anim('cy', `${surface};${surface - 9};${surface}`, 1.3, ` begin="${i * 0.45}s"`)}` +
          `${anim('opacity', '0;0.9;0', 1.3, ` begin="${i * 0.45}s"`)}</circle>`,
      )
      .join('')
  } else {
    const isBoil = level === 'boil'
    extras = spots(isBoil ? 14 : 7, isBoil ? 3 : 7)
      .map((x, i) => {
        const r = isBoil ? 2.2 + (i % 3) * 0.8 : 1.4 + (i % 2) * 0.6
        const dur = isBoil ? 1 + (i % 4) * 0.2 : 2.2 + (i % 3) * 0.4
        return (
          `<circle cx="${x}" cy="46" r="${r}" fill="#FFFFFF" fill-opacity="0.55" stroke="${color}" stroke-width="1" opacity="0" shape-rendering="geometricPrecision">` +
          `${anim('cy', `46;${surface}`, dur, ` begin="${(i * 0.37) % dur}s"`)}` +
          `${anim('opacity', '0;1;1;0', dur, ` keyTimes="0;0.15;0.8;1" begin="${(i * 0.37) % dur}s"`)}</circle>`
        )
      })
      .join('')
    if (isBoil) {
      // 蒸汽
      extras += [30, 80, 130, 175]
        .map(
          (x, i) =>
            `<path d="M${x} ${surface - 2} q-3 -4 0 -8 q3 -4 0 -8" stroke="#B9B9B9" stroke-width="1.3" fill="none" opacity="0" shape-rendering="geometricPrecision">` +
            `${move('0 0;0 -5', 2.2, ` begin="${i * 0.5}s"`)}${anim('opacity', '0;0.7;0', 2.2, ` begin="${i * 0.5}s"`)}</path>`,
        )
        .join('')
    }
  }

  const water = level === 'calm' ? '#4C8DF6' : level === 'tight' ? '#E8A33B' : '#E5484D'
  return svg(
    '0 0 200 52',
    400,
    104,
    `<defs><clipPath id="pool"><rect x="2" y="14" width="196" height="33" rx="6"/></clipPath></defs>` +
      `<rect x="2" y="14" width="196" height="33" rx="6" fill="${water}" fill-opacity="0.08" shape-rendering="geometricPrecision"/>` +
      `<g clip-path="url(#pool)"><path d="${wavePath(surface, 48)}" fill="${water}" fill-opacity="0.18" shape-rendering="geometricPrecision">${move('0 0;-40 0', level === 'boil' ? 1.2 : 3)}</path></g>` +
      extras +
      `<g transform="translate(${crabX.toFixed(1)} ${crabY})"><g>${bob}<g transform="scale(2)">${crabGroup(look)}</g></g></g>` +
      // 前景水面盖住螃蟹下半身，看起来泡在水里
      `<g clip-path="url(#pool)"><path d="${wavePath(surface + 3, 48)}" fill="${water}" fill-opacity="0.32" shape-rendering="geometricPrecision">${move('-20 0;-60 0', level === 'boil' ? 0.9 : 2.4)}</path></g>` +
      `<rect x="2" y="49" width="196" height="2.5" rx="1.2" fill="#808080" fill-opacity="0.2" shape-rendering="geometricPrecision"/>` +
      `<rect x="2" y="49" width="${(196 * p).toFixed(1)}" height="2.5" rx="1.2" fill="${color}" shape-rendering="geometricPrecision"/>`,
  )
}

// 食物：饼干、小鱼、饭团
const FOODS = [
  `<circle r="3" fill="#C8894B" shape-rendering="geometricPrecision"/><rect x="-1.4" y="-1" width="0.9" height="0.9" fill="#6B4423"/><rect x="0.6" y="0.4" width="0.9" height="0.9" fill="#6B4423"/>`,
  `<ellipse rx="3.6" ry="1.9" fill="#F28C38" shape-rendering="geometricPrecision"/><path d="M3.2 0 L6 -2 L6 2 Z" fill="#F28C38"/><rect x="-2.2" y="-0.7" width="0.8" height="0.8" fill="${INK}"/>`,
  `<path d="M0 -3.2 L3.3 2.4 L-3.3 2.4 Z" fill="#F4F1EA" stroke="#D9D4C7" stroke-width="0.4" shape-rendering="geometricPrecision"/><rect x="-1.8" y="0.6" width="3.6" height="1.8" fill="#2E3B2F"/>`,
]

export type Appetite = 'eat' | 'sick' | 'puke'

/** 上下文用到 85% 起开始撑得难受；刚压缩完（一分钟内）是吐了 */
export const appetiteOf = (percent: number, justCompacted: boolean): Appetite =>
  justCompacted ? 'puke' : percent >= 85 ? 'sick' : 'eat'

/**
 * 上下文：螃蟹一直在吃，越满越胖；快满了脸发绿冒汗；压缩时吐一地，然后变回瘦的重新吃。
 */
export const eatSvg = (percent: number, appetite: Appetite): string => {
  const p = appetite === 'puke' ? 0 : Math.max(0, Math.min(100, percent)) / 100
  const sx = 2 * (1 + 0.8 * p)
  const sy = 2 * (1 + 0.3 * p)
  const cx = 38
  const tx = cx - 8 * sx
  const ty = 46 - 12 * sy
  const mouthY = ty + 8.6 * sy
  const mouthX = cx + 2
  const color = appetite === 'eat' ? (percent >= 70 ? LEVEL_COLOR.tight : LEVEL_COLOR.calm) : LEVEL_COLOR.boil
  const look: CrabLook =
    appetite === 'eat'
      ? { body: '#4C8DF6', cheek: '#A9C8FB', mouth: 'chomp', legs: true, claws: true }
      : appetite === 'sick'
        ? { body: '#4C8DF6', cheek: '#8BCB6A', mouth: 'chomp', sweat: true, claws: true, speed: 0.6 }
        : { body: '#4C8DF6', cheek: '#8BCB6A', mouth: 'open', eyes: 'dizzy' }

  let food = ''
  if (appetite !== 'puke') {
    const dur = appetite === 'sick' ? 5 : 3
    food = FOODS.map(
      (shape, i) =>
        `<g opacity="0">${move(`196 ${mouthY.toFixed(1)};${mouthX} ${mouthY.toFixed(1)}`, dur, ` begin="${(i * dur) / 3}s"`)}` +
        `${anim('opacity', '1;1;0', dur, ` keyTimes="0;0.92;1" begin="${(i * dur) / 3}s"`)}${shape}</g>`,
    ).join('')
  }

  let puke = ''
  if (appetite === 'puke') {
    puke =
      `<ellipse cx="${mouthX + 30}" cy="46.5" rx="4" ry="1.6" fill="#9BCB5A" fill-opacity="0.85" shape-rendering="geometricPrecision">${anim('rx', '4;16;16', 2.4)}</ellipse>` +
      [0, 1, 2]
        .map(
          i =>
            `<circle r="1.3" fill="#9BCB5A" opacity="0" shape-rendering="geometricPrecision">` +
            `<animateMotion path="M${mouthX} ${mouthY.toFixed(1)} Q${mouthX + 12} ${(mouthY - 8).toFixed(1)} ${mouthX + 26 + i * 5} 46" dur="0.9s" begin="${i * 0.3}s" repeatCount="indefinite"/>` +
            `${anim('opacity', '1;1;0', 0.9, ` keyTimes="0;0.85;1" begin="${i * 0.3}s"`)}</circle>`,
        )
        .join('')
  }

  const wobble =
    appetite === 'sick'
      ? move('0 0;-1.2 0;1.2 0;0 0', 0.5)
      : appetite === 'puke'
        ? move('0 0;1 0;-1 0;0 0', 0.3)
        : move('0 0;0 -0.6;0 0', 0.9)

  return svg(
    '0 0 200 52',
    400,
    104,
    `<line x1="2" y1="46.5" x2="198" y2="46.5" stroke="#808080" stroke-opacity="0.35" stroke-width="0.8"/>` +
      food +
      `<g>${wobble}<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})">${crabGroup(look)}</g></g>` +
      puke +
      `<rect x="2" y="49" width="196" height="2.5" rx="1.2" fill="#808080" fill-opacity="0.2" shape-rendering="geometricPrecision"/>` +
      `<rect x="2" y="49" width="${(196 * Math.max(0, Math.min(100, percent)) / 100).toFixed(1)}" height="2.5" rx="1.2" fill="${color}" shape-rendering="geometricPrecision"/>`,
  )
}
