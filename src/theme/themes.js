// @ts-check
// ============================================================
//  src/theme/themes.js — the two themes (issue 97, consolidated in issue 350)
//
//  A theme answers a *role* (what a thing means) with paint (how it looks). Sizes are in scale.js and are
//  the same for every theme. Paint is plain data, so it can be written as SVG attributes: the exported
//  picture keeps it (paint that is only in CSS is lost in the export, see shell/exportPng.js).
//
//    document   pure white paper, mineral charcoal ink, crisp hairline strokes: for print, filing, and
//               distraction-free reading. Meaning is carried by line weight, dash style, and quiet tonal
//               fills, never by decorative colour (one exception: a procedure's states, flow.state, behind
//               a switch, with line style still carrying the meaning in monochrome).
//    dark       midnight console with antique brass accents, elevated matte obsidian surfaces, and hairline
//               rim separation: for dark hosts (DSH, issue 209) and screen presentation. The only theme with
//               scheme 'dark': it also darkens the shell round the diagram (dock, zoom, minimap).
//
//  Every theme answers every role (test/theme.test.mjs).
// ============================================================

import { DASH } from './scale.js'

export const THEME_IDS = ['document', 'dark']
export const DEFAULT_THEME = 'document'

/** The kinds of party and of relation the relationship diagrams draw (the roles that have more than one answer) */
const ENTITY_KINDS = ['person', 'company', 'organization', 'government', 'other']
const RELATION_KINDS = ['equity', 'control', 'contract', 'debt', 'guarantee', 'kinship', 'employment', 'agency', 'other']

/**
 * The nine kinds of relation as fine lines: weight, dash, or double line. Each kind keeps a distinct
 * width/dash signature so every kind stays readable even in monochrome.
 */
const FINE_RELATION = {
  equity: { width: 1.0 },
  control: { width: 1.75 },
  contract: { width: 1.0, dash: '5 3' },
  debt: { width: 1.3, dash: '5 2 1.5 2' },
  guarantee: { width: 1.0, dash: '4 3' },
  kinship: { width: 3.0, double: true },
  employment: { width: 1.0, dash: DASH.dotted },
  agency: { width: 1.3, dash: '1 4', round: true },
  other: { width: 0.75, dash: '3 3' },
}
const withInk = (table, ink) => Object.fromEntries(Object.entries(table).map(([k, v]) => [k, { ...v, stroke: ink }]))

/**
 * The lines of the procedure flow and the justification tree. Like the relation lines, the drawing of a role
 * is the same in every theme (weight, dash); a theme only chooses the colour, so each reads in black and white.
 */
const OUTCOME_LINE = {
  neutral: { width: 1.0 },
  positive: { width: 1.35 },
  negative: { width: 1.0, dash: DASH.dashed },
}
const FLOW_LINK_LINE = {
  main: { width: 1.45 },
  plain: { width: 1.05 },
  back: { width: 1.0, dash: DASH.dashed },
}
const NODE_LINE = {
  conclusion: { width: 1.55 },
  norm: { width: 1.05 },
  element: { width: 1.05 },
  fact: { width: 0.85 },
  inference: { width: 1.05, dash: DASH.dotted },
  judgement: { width: 1.3 },
}
const STANCE_LINE = {
  for: { width: 1.05 },
  against: { width: 1.3, dash: DASH.dashed },
  basis: { width: 1.05, dash: DASH.dotted },
}
/** Put the drawing of each role under its colours: byRole is { role: colours }, line is { role: drawing } */
const draw = (line, byRole) => Object.fromEntries(Object.entries(line).map(([k, l]) => [k, { ...l, ...byRole[k] }]))

const EDITORIAL_SANS =
  '"Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Noto Sans CJK SC", "Source Han Sans SC", system-ui, sans-serif'

export const THEMES = {
  document: {
    id: 'document',
    scheme: 'light',
    shadowRgb: '30, 30, 30',
    chrome: {
      radius: 6,
      capsule: 6,
      chip: 4,
      bg: '#ffffff',
      bgPop: '#ffffff',
      border: '1px solid #d4d4d4',
      shadow: '0 2px 10px rgba(30, 30, 30, 0.06)',
      blur: 'none',
    },
    labelKey: 'theme.document',
    font: {
      body: EDITORIAL_SANS,
      head: EDITORIAL_SANS,
    },
    // Pure white print-safe canvas with strictly neutral mineral charcoal ink ladder (issue 350).
    // labelBg is opaque (canvas colour): on-line chips must hide the stroke under the text.
    color: {
      ink: '#1e1e1e',
      ink2: '#484848',
      ink3: '#666666',
      ink4: '#848484',
      bg: '#ffffff',
      canvas: '#ffffff',
      surface: '#ffffff',
      cardBorder: '#555555',
      frame: '#1e1e1e',
      line: '#cccccc',
      chip: '#f2f2f2',
      side1: '#1e1e1e',
      side2: '#555555',
      axis: '#666666',
      dots: '#e4e4e4',
      mini: '#c2c2c2',
      miniGhost: '#f2f2f2',
      exportBg: '#ffffff',
      labelBg: '#ffffff',
      rim: 'transparent',
      nodeShadow: 'none',
      svgShadow: 'none',
    },
    radius: { person: 22, company: 1, organization: 1, government: 1, other: 1, pill: 2, group: 2 },
    entity: {
      person: { stroke: '#1e1e1e', fill: '#ffffff', width: 1.05 },
      company: { stroke: '#1e1e1e', fill: '#ffffff', width: 1.25 },
      organization: { stroke: '#1e1e1e', fill: '#ffffff', width: 1.05, dash: DASH.dashed },
      government: { stroke: '#1e1e1e', fill: '#f2f2f2', width: 1.25 },
      other: { stroke: '#555555', fill: '#ffffff', width: 0.95, dash: DASH.dotted },
    },
    relation: withInk(FINE_RELATION, '#555555'),
    camp: [
      { fill: '#ffffff', stroke: '#1e1e1e', text: '#1e1e1e' },
      { fill: '#f2f2f2', stroke: '#555555', text: '#1e1e1e' },
      { fill: '#fafafa', stroke: '#9a9a9a', text: '#484848' },
    ],
    group: { fill: '#fafafa', stroke: '#bfbfbf', title: '#1e1e1e' },
    campBox: { fill: 'none', stroke: '#b0b0b0', width: 0.85, dash: '2 3' },
    flow: {
      outcome: draw(OUTCOME_LINE, {
        neutral: { stroke: '#1e1e1e', fill: '#ffffff' },
        positive: { stroke: '#1e1e1e', fill: '#ffffff' },
        negative: { stroke: '#1e1e1e', fill: '#f2f2f2' },
      }),
      start: { stroke: '#1e1e1e', fill: '#f0f0f0' },
      // A procedure's states (behind the "States" switch): muted print-safe semantic tones, with line style still carrying them in B&W
      state: {
        warn: { stroke: '#9a6b25', fill: '#fbf5e6' },
        stop: { stroke: '#9e3838', fill: '#fbeded' },
        done: { stroke: '#2d6a4f', fill: '#edf6f1' },
      },
      note: { stroke: 'none', fill: '#f5f5f5', fold: '#767676' },
      stage: {
        fill: '#ffffff',
        stroke: '#bfbfbf',
        title: '#1e1e1e',
        bandEven: '#ffffff',
        bandOdd: '#f7f7f7',
        divider: '#d2d2d2',
        bookmarkBg: '#1e1e1e',
        bookmarkFg: '#ffffff',
      },
      stageLit: {
        fill: '#f0f0f0',
        stroke: '#1e1e1e',
        title: '#1e1e1e',
        bookmarkBg: '#1e1e1e',
        bookmarkFg: '#ffffff',
      },
      link: draw(FLOW_LINK_LINE, {
        main: { stroke: '#1e1e1e' },
        plain: { stroke: '#484848' },
        back: { stroke: '#666666' },
      }),
    },
    justify: {
      node: draw(NODE_LINE, {
        conclusion: { stroke: '#1e1e1e', fill: '#ffffff' },
        norm: { stroke: '#1e1e1e', fill: '#f2f2f2' },
        element: { stroke: '#1e1e1e', fill: '#ffffff' },
        fact: { stroke: '#1e1e1e', fill: '#ffffff' },
        inference: { stroke: '#1e1e1e', fill: '#ffffff' },
        judgement: { stroke: '#1e1e1e', fill: '#f2f2f2' },
      }),
      stance: draw(STANCE_LINE, {
        for: { stroke: '#484848' },
        against: { stroke: '#1e1e1e' },
        basis: { stroke: '#666666' },
      }),
    },
    pill: { colored: false, border: '#1e1e1e' },
  },
  dark: {
    id: 'dark',
    scheme: 'dark',
    // Warm antique brass shadowRgb for subtle hover washes and focus rings on dark ground
    shadowRgb: '214, 180, 117',
    chrome: {
      radius: 6,
      capsule: 6,
      chip: 4,
      bg: 'rgba(18, 24, 34, 0.90)',
      bgPop: 'rgba(22, 29, 40, 0.97)',
      border: '1px solid rgba(255, 255, 255, 0.10)',
      shadow: '0 6px 24px rgba(0, 0, 0, 0.60), 0 1px 2px rgba(0, 0, 0, 0.40)',
      blur: 'blur(14px) saturate(1.2)',
    },
    labelKey: 'theme.dark',
    font: {
      body: EDITORIAL_SANS,
      head: EDITORIAL_SANS,
    },
    // Midnight Console with luminous Antique Brass (#d6b475) primary signal and distinct elevated surfaces (issue 350).
    color: {
      ink: '#f1f4f9',
      ink2: '#aeb9c9',
      ink3: '#8191a6',
      ink4: '#5c6b80',
      bg: '#0b0e13',
      canvas: '#0b0e13',
      surface: '#141b26',
      cardBorder: '#3a4960',
      frame: '#334155',
      line: '#283344',
      chip: '#1b2332',
      side1: '#d6b475',
      side2: '#95a7c0',
      axis: '#8496ad',
      dots: '#2b3648',
      mini: '#43536b',
      miniGhost: '#18202c',
      exportBg: '#0b0e13',
      labelBg: '#0b0e13',
      rim: 'rgba(255, 255, 255, 0.12)',
      nodeShadow: '0 4px 14px rgba(0, 0, 0, 0.52), 0 1px 2px rgba(0, 0, 0, 0.35)',
      svgShadow: 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.50))',
    },
    radius: { person: 22, company: 2, organization: 2, government: 2, other: 2, pill: 2, group: 4 },
    entity: {
      person: { stroke: '#95a7c0', fill: '#151d29', width: 1.05 },
      company: { stroke: '#d6b475', fill: '#141b26', width: 1.25 },
      organization: { stroke: '#95a7c0', fill: '#121822', width: 1.05, dash: DASH.dashed },
      government: { stroke: '#e5cb94', fill: '#1c212b', width: 1.25 },
      other: { stroke: '#6c7d94', fill: '#121822', width: 0.95, dash: DASH.dotted },
    },
    relation: {
      ...withInk(FINE_RELATION, '#95a7c0'),
      equity: { ...FINE_RELATION.equity, stroke: '#d6b475' },
      control: { ...FINE_RELATION.control, stroke: '#ebd29d' },
      debt: { ...FINE_RELATION.debt, stroke: '#d97373' },
    },
    camp: [
      { fill: '#1b1e24', stroke: '#d6b475', text: '#ebd29d' },
      { fill: '#141c28', stroke: '#74869e', text: '#c4d0e0' },
      { fill: '#141b26', stroke: '#334155', text: '#95a7c0' },
    ],
    group: { fill: '#111722', stroke: '#2b3648', title: '#aeb9c9' },
    campBox: { fill: 'none', stroke: '#334155', width: 0.85, dash: '2 3' },
    flow: {
      outcome: draw(OUTCOME_LINE, {
        neutral: { stroke: '#52647e', fill: '#141b26' },
        positive: { stroke: '#d6b475', fill: '#1a1e24' },
        negative: { stroke: '#d97373', fill: '#211518' },
      }),
      start: { stroke: '#d6b475', fill: '#211e18' },
      // Semantic states tuned for matte midnight surfaces (high contrast, zero neon glow)
      state: {
        warn: { stroke: '#e0ad5e', fill: '#261e12' },
        stop: { stroke: '#d97373', fill: '#261518' },
        done: { stroke: '#63b590', fill: '#12241d' },
      },
      note: { stroke: 'none', fill: '#18202c', fold: '#6c7d94' },
      stage: {
        fill: '#0e131b',
        stroke: '#283344',
        title: '#d6b475',
        bandEven: '#0b0e13',
        bandOdd: '#0f141d',
        divider: '#253042',
        bookmarkBg: '#d6b475',
        bookmarkFg: '#0b0e13',
      },
      stageLit: {
        fill: '#17202e',
        stroke: '#d6b475',
        title: '#f2dba8',
        bookmarkBg: '#ebd29d',
        bookmarkFg: '#0b0e13',
      },
      link: draw(FLOW_LINK_LINE, {
        main: { stroke: '#d6b475' },
        plain: { stroke: '#8a9bb3' },
        back: { stroke: '#708199' },
      }),
    },
    justify: {
      node: draw(NODE_LINE, {
        conclusion: { stroke: '#d6b475', fill: '#1a1e24' },
        norm: { stroke: '#95a7c0', fill: '#151d29' },
        element: { stroke: '#52647e', fill: '#141b26' },
        fact: { stroke: '#3a4960', fill: '#111722' },
        inference: { stroke: '#708199', fill: '#141b26' },
        judgement: { stroke: '#e5cb94', fill: '#1c212b' },
      }),
      stance: draw(STANCE_LINE, {
        for: { stroke: '#95a7c0' },
        against: { stroke: '#d97373' },
        basis: { stroke: '#d6b475' },
      }),
    },
    pill: { colored: false, border: '#334155' },
  },
}

export const ENTITY_KIND_LIST = ENTITY_KINDS
export const RELATION_KIND_LIST = RELATION_KINDS

export const isTheme = (id) => Object.prototype.hasOwnProperty.call(THEMES, id)
export const themeOf = (id) => (isTheme(id) ? THEMES[id] : THEMES[DEFAULT_THEME])
