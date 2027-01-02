// The player's components as data, beside motion/trees.js. "$p.x" a prop, "$v.x" a visual, "$f.part.x" a part's visual.
// start/end: the sides in reading direction. use: another component, told what `give` says.
import { TREES as BASE } from '../motion/trees.js';
const LINE = { lines: 1 };
export const TREES = { ...BASE,
  app: { stack: [{ slot: 'page' }, { slot: 'rail' }, { slot: 'bar' }, { slot: 'layers' }], name: 'app', size: 'fill', color: '$v.ink', direction: '$p.dir' },
  backdropPage: { stack: [{ slot: 'back' }, { slot: 'front' }, { slot: 'over' }], name: 'backdropPage', at: { start: '$p.start', end: '$p.end', top: 0, bottom: 0 }, clip: true, fill: '$b.fill' },

  // ── the little player turns into the page ──
  sheetLayer: { stack: [
    { if: { is: ['$p.form', 'sideSheet'] }, then: { use: 'peekCard', give: { open: '$p.open', place: '$p.peekPlace' } } },
    { if: { all: [{ is: ['$p.side', 'auto'] }, { not: '$p.open' }] }, then: { box: [{ icon: '$f.side.handleIcon', size: '$f.side.handleIconSize' }], name: 'handle', at: { end: 0, top: '50%' }, shift: [0, '-50%'], size: { width: '$f.side.handleWidth', height: '$f.side.handleHeight' },
      radius: '$f.side.handleRadius', fill: '$f.side.handleFill', color: '$f.side.handleInk', shadow: '$f.side.handleShadow', align: 'center', centre: true, press: 'open' } },
    { box: [], name: 'scrim', size: 'fill', fill: '$f.side.scrim', opacity: { if: '$modal', then: 1, else: 0 }, off: { not: '$modal' }, press: 'close' },
    { if: { is: ['$p.form', 'sideSheet'] },
      then: { stack: [
        { column: [{ slot: 'page' }], name: 'page', at: { start: 0, top: 0 }, size: { width: '$v.sideWidth', height: '$p.height' } }
      ], name: 'sideSheet', at: { end: 0, top: 0 }, size: { width: '$v.sideWidth', height: '$p.height' }, shift: [{ if: '$p.open', then: 0, else: { sum: ['$v.sideWidth', '$f.side.closedGap'] } }, 0], fill: '$f.bottom.fill',
        shadow: { if: { is: ['$p.side', 'beside'] }, then: '$f.side.shadowBeside', else: '$f.side.shadowOver' }, clip: true, off: { not: '$p.open' } },
      else: { stack: [
        { box: [{ use: 'nowPlaying', give: { press: 'open' } }], name: 'peek', at: { start: 0, end: 0, top: 0 }, size: { height: '$f.row.height' }, opacity: { if: '$p.open', then: 0, else: 1 }, off: '$p.open', clip: true },
        { column: [{ slot: 'page' }], name: 'page', at: { start: 0, top: 0 }, size: { width: '$p.width', height: '$p.height' }, opacity: { if: '$p.open', then: 1, else: 0 }, off: { not: '$p.open' } }
      ], name: 'bottomSheet', at: { start: { if: '$p.open', then: 0, else: '$p.peekPlace.left' }, top: { if: '$p.open', then: 0, else: '$p.peekPlace.top' } },
        size: { width: { if: '$p.open', then: '$p.width', else: '$p.peekPlace.w' }, height: { if: '$p.open', then: '$p.height', else: '$p.peekPlace.h' } },
        radius: { if: '$p.open', then: 0, else: '$f.bottom.closedRadius' }, fill: { if: '$p.open', then: '$f.bottom.fill', else: '$f.row.fill' }, shadow: '$f.bottom.layerShadow', clip: true } }
  ], name: 'sheetLayer', size: 'none', let: { modal: { all: ['$p.open', { is: ['$p.side', 'modal'] }] } } },

  peekCard: { box: [{ use: 'nowPlaying', give: { press: { if: '$p.open', then: 'close', else: 'open' } } }], name: 'peekCard', at: { start: '$p.place.left', top: '$p.place.top' }, size: { width: '$p.place.w', height: '$p.place.h' },
    fill: '$v.fill', radius: '$v.radius', shadow: '$v.shadow', clip: true },

  nowPlaying: { row: [
    { box: [], name: 'art', size: { width: { if: '$peek.image', then: '$v.artSize', else: 0 }, height: '$v.artSize' }, radius: '$v.artRadius', fill: '$peek.image', hidden: { not: '$peek.image' } },
    { box: [], name: 'artGap', size: { width: { if: '$peek.image', then: '$v.gap', else: 0 } } },
    { column: [{ text: '$peek.title', name: 'title', size: '$v.titleSize', weight: '$v.titleWeight', ...LINE }, { text: '$peek.subtitle', name: 'subtitle', size: '$v.subSize', font: '$v.subFamily', color: '$v.subColor', ...LINE }], grow: 1, gap: '$v.textGap', endRoom: '$v.gap' },
    { stack: [
      { box: [], name: 'cover', at: { start: 0, end: { less: [0, '$v.padEnd'] }, top: 0, bottom: 0 }, fill: '$v.fill', hidden: true },
      { row: [{ slot: 'controls', of: '$peek' }], name: 'controls', direction: '$v.controlsDirection', align: 'center', gap: '$v.controlGap', full: true }
    ], stretch: true }
  ], name: 'nowPlaying', size: { height: '$v.height' }, wide: true, align: 'center', pad: [0, '$v.padEnd', 0, '$v.padStart'], clip: true, layer: true, press: '$p.press', moves: true },

  navBar: { ...BASE.navBar, shift: [0, { if: '$p.visible', then: 0, else: '$v.height' }] },

  playerPage: { column: [
    { box: [{ slot: 'header', give: { bare: true } }], name: 'header', opacity: '$rest', off: '$p.expanded' },
    { stack: [
      { scroll: [
        { column: [{ slot: 'art' }, { slot: 'seek' }, { row: [{ slot: 'controls', square: '$f.controls.controlBox' }], direction: '$v.controlsDirection', align: 'center', justify: '$v.controlsJustify', gap: '$f.controls.gap' }],
          size: { minHeight: { less: ['100%', { if: '$p.hasBelow', then: '$v.belowPeek', else: 0 }] } }, centre: true, gap: '$f.row.bodyGap' },
        { slot: 'below' }
      ], name: 'body', at: { start: 0, end: 0, top: 0, bottom: '$p.sheetPeek' }, pad: [0, '$f.row.bodyPadX'], opacity: '$rest', off: '$p.expanded' },
      { box: [{ use: 'nowPlaying' }], name: 'row', at: { start: 0, end: 0, top: 0 }, opacity: { if: '$p.expanded', then: 1, else: 0 }, off: { not: '$p.expanded' } },
      { slot: 'sheet', give: { top: { if: '$p.expanded', then: '$f.row.height', else: { less: ['100%', '$p.sheetPeek'] } } } }
    ], grow: 1, clip: true }
  ], name: 'playerPage', full: true, wide: true, let: { rest: { if: '$p.expanded', then: 0, else: 1 } } },

  layerAppBar: { row: [
    { row: [{ slot: 'start', wear: { fill: '$v.buttonFill' } }], gap: '$v.gap', align: 'center' },
    { box: [], grow: 1 },
    { row: [{ slot: 'end', wear: { fill: '$v.buttonFill' } }], gap: '$v.gap', align: 'center' }
  ], name: 'header', size: { height: '$v.topHeight' }, pad: '$v.padding', align: '$v.align' },

  detailHeader: { flow: { if: { is: ['$v.align', 'start'] }, then: 'row', else: 'column' }, column: [
    { if: { not: { is: ['$v.artSize', 0] } }, then: { box: [], name: { if: '$v.below', then: 'cardImage', else: 'image' }, size: { width: { if: '$v.artMax', then: '100%', else: '$v.artSize' }, minWidth: '$v.artMin', maxWidth: '$v.artMax' }, square: true, radius: '$v.artRadius', fill: { any: ['$picture', '$v.artEmpty'] }, shadow: '$v.artShadow' } },
    { column: [
      { if: '$p.heading', then: { text: '$p.heading', size: '$v.headingSize', color: '$v.headingColor' } },
      { text: '$p.title', size: '$v.titleSize', weight: '$v.titleWeight', font: '$v.titleFamily', fontStretch: '$v.titleStretch', lineHeight: '$v.titleLineHeight', lines: '$v.titleLines' },
      { slot: 'link', after: '$v.below' },
      { if: { any: ['$p.subtitle', '$v.keepSub'] }, then: { text: '$p.subtitle', size: '$v.subSize', opacity: '$v.subOpacity', color: '$v.subColor', lines: { if: '$v.wraps', then: null, else: 1 } } },
      { if: '$p.meta', then: { text: '$p.meta', size: '$v.metaSize', opacity: '$v.metaOpacity' } }
    ], grow: { is: ['$v.align', 'start'] }, align: { if: { any: [{ is: ['$v.align', 'start'] }, { is: ['$v.textAlign', 'start'] }] }, then: 'start', else: 'center' }, gap: '$v.textGap', size: { width: { if: { all: ['$v.textAlign', '$v.artMax'] }, then: '100%' }, maxWidth: { any: ['$v.artMax', '100%'] } } }
  ], name: { if: '$v.below', then: 'card', else: 'detailHeader' }, size: { height: { if: '$v.below', then: null, else: '100%' } }, wide: true, align: 'center', centre: true, gap: '$v.gap', pad: ['$v.padTop', '$v.padX', '$v.padBottom', '$v.padX'],
    fill: '$v.cardFill', radius: '$v.cardRadius', margin: '$v.cardMargin' },

  seekBar: { column: [
    { slider: '$p.value', max: '$p.durationMs', line: '$v.trackHeight', thumb: '$v.thumb', track: '$v.track', fill: '$v.fill', send: 'change', label: '$p.label' },
    { row: [{ text: { clock: '$p.value' } }, { text: { clock: '$p.durationMs' } }], justify: 'space-between', size: {}, textSize: '$v.timeSize', color: '$v.timeColor' }
  ], gap: '$v.gap', direction: '$v.direction' },

  bottomSheet: { column: [
    { column: [
      { box: [], size: { width: '$v.handleWidth', height: '$v.handleHeight' }, radius: '$v.handleRadius', fill: '$v.handle' },
      { box: [{ slot: 'paramControl' }], wide: true, pad: [0, '$v.tabInset'] }
    ], align: 'center', gap: '$v.handleGap', padTop: '$v.handleTop', press: 'press' },
    { scroll: [{ box: [{ slot: 'content' }], name: 'content' }], grow: 1, pad: ['$v.contentPadY', 0], off: { not: '$p.expanded' } }
  ], name: 'sheet', at: { start: 0, end: 0, bottom: 0, top: '$p.top' }, fill: '$v.fill', radius: ['$v.cornerTop', '$v.cornerTop', 0, 0], shadow: '$v.shadow', clip: '$v.clip' },

  tabBar: { row: [{ each: '$p.tabs', as: 't', do: { box: [{ box: [{ text: '$t.label', size: '$t.v.fontSize', weight: '$t.v.fontWeight', color: '$t.v.ink' }], size: { height: '$t.v.height' }, align: 'center', centre: true, pad: [0, 6], press: '$t.press' }, { if: '$t.selected', then: { box: [], name: 'indicator', at: { start: 0, end: 0, bottom: -1 }, size: { height: '$v.indicatorHeight' }, fill: '$v.indicator' } }], pad: [0, '$v.padX'] } }], line: '$v.divider' },
  listLayout: { column: [{ each: '$p.groups', as: 'g', do: { column: [{ if: '$g.key', then: { box: [{ text: '$g.key', weight: 600 }], name: 'groupHeader', sticky: 0, size: { height: 32 }, fill: '$f.groupHeader.fill', pad: [0, 16], align: 'center' } }, { slot: 'items', from: '$g.from', to: '$g.to' }] } }] },
  queueRow: { row: [{ box: [], name: 'image', size: { width: '$v.thumb', height: '$v.thumb' }, radius: '$v.thumbRadius', fill: '$picture' }, { column: [{ text: '$p.title', lines: 1 }, { text: '$p.subtitle', size: 12, lines: 1 }], grow: 1 }], item: '$p.itemId', current: '$p.current', pad: ['$v.padY', 16], gap: 12, align: 'center', press: 'press' },

  iconButton: { box: [{ icon: '$p.icon', size: '$l.iconSize', name: 'glyph' }], name: 'iconButton', size: { width: '$l.size', height: '$l.size' }, radius: '$l.radius', fill: '$l.fill', color: '$l.color', align: 'center', centre: true, clip: true, press: 'press', moves: true },
  fab: { box: [{ icon: '$p.icon', size: 24, name: 'glyph' }], name: 'fab', size: { width: '$v.size', height: '$v.size' }, radius: '$v.radius', fill: '$v.fill', color: '$v.ink', shadow: '$v.shadow', align: 'center', centre: true, clip: true, press: 'press', moves: true },
  button: { row: [{ if: '$p.icon', then: { icon: '$p.icon', size: '$l.iconSize' } }, { if: '$p.text', then: { text: '$p.text', size: '$l.fontSize', weight: '$l.fontWeight' } }], size: { height: '$l.height' }, radius: '$l.radius', fill: '$l.fill', color: '$l.ink', pad: [0, '$l.padX'], gap: '$l.iconGap', align: 'center', centre: true, press: 'press' },
  navRail: { column: [], name: 'navRail', at: { start: 0, top: 0, bottom: 0 }, size: { width: { if: '$p.expanded', then: '$v.expandedWidth', else: '$v.width' } }, fill: '$v.fill' },
  appBar: { ...BASE.appBar, column: [BASE.appBar.column[0], { ...BASE.appBar.column[1], column: [BASE.appBar.column[1].column[0], { row: [{ slot: 'bottom' }], name: 'buttons', size: { height: '$v.bottomRowHeight' }, pad: [0, '$v.bottomRowPadX'], gap: '$v.bottomRowGap', justify: '$v.bottomRowAlign', align: 'center' }] }] },
};
for (const c of ['toggleButton']) TREES[c] = TREES.iconButton;
for (const c of ['valueButton', 'link', 'textButton', 'playButton']) TREES[c] = TREES.button;
