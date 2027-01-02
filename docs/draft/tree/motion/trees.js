// The components of the two animations under test, as data. "$p.x" a prop, "$v.x" a visual, "$n.x" the node of an each.
// name: the piece animations address (the component's own name, or a part design declares).
const pos = (o) => ({ position: 'absolute', ...o });
export const TREES = {
  app: { stack: [{ slot: 'under' }, { slot: 'deck' }, { slot: 'navigation' }], name: 'app', size: 'fill' },

  backdropPage: { stack: [{ slot: 'back' }, { slot: 'front' }], name: 'backdropPage', size: 'fill' },

  backLayer: { stack: [
    { each: '$p.regions', as: 'r', do: { box: [{ slot: '$r.region' }], name: '$r.region', at: { top: '$r.top', left: 0, right: 0 }, size: { height: { if: '$r.scrolls', then: '$r.height', else: { if: { is: ['$r.region', 'panel'] }, then: 'content', else: '$r.height' } } },
      opacity: '$r.opacity', measure: { if: { is: ['$r.region', 'panel'] }, then: 'panel' } } }
  ], name: 'backLayer', size: 'fill', fill: '$v.fill', onPress: 'press' },

  frontLayer: { stack: [
    { box: [], name: 'surface', size: 'fill', fill: '$v.fill', hidden: true },
    { column: [
      { column: [
        { slot: 'header' },
        { scroll: [{ slot: 'content' }], name: 'body', grow: 1, opacity: '$v.bodyOpacity', scroller: true }
      ], name: 'content', grow: 1 }
    ], name: 'frontLayer', at: { top: '$p.top', left: 0, right: 0, bottom: 0 }, fill: '$v.fill', radius: ['$v.cornerTL', '$v.cornerTR', 0, 0], clip: true }
  ], size: 'fill', passes: true },

  frontHeader: { row: [{ text: '$p.title' }], size: { height: '$v.height' }, pad: 16, align: 'center' },
  backHeader: { row: [{ slot: 'title' }], name: 'header', size: { height: '$v.height' } },
  title: { text: '$p.text' },

  gridLayout: { column: [
    { each: '$p.groups', as: 'g', do: { column: [
      { if: '$g.key', then: { box: [{ text: '$g.key' }], name: 'groupHeader', sticky: 0, size: { height: 32 }, fill: '$f.groupHeader.fill' } },
      { grid: [{ slot: 'items', from: '$g.from', to: '$g.to' }], columns: '$g.columns', gap: '$v.gap', pad: [0, '$v.margin', 0, '$v.margin'] }
    ] } }
  ], padTop: '$v.padTop', name: 'gridLayout' },

  gridCard: { column: [
    { box: [], name: 'image', square: true, radius: '$v.artRadius', fill: '$p.picture' },
    { column: [{ text: '$p.title', size: '$v.titleSize' }, { text: '$p.subtitle', size: '$v.subSize' }], pad: '$v.bodyPad', gap: '$v.bodyGap' }
  ], item: '$p.itemId', onPress: 'press' },

  detailPage: { stack: [
    { stack: [
      { box: [
        { scroll: [{ box: [], size: { height: '$p.sheetH' } }, { slot: 'content' }], name: 'rows', size: 'fill', fill: '$h.sheetFill', clipTop: '$p.sheetH', scroller: true }
      ], name: 'fill', at: { top: '$h.topHeight', left: 0, right: 0, bottom: 0 }, fill: '$h.fill', clip: true },
      { box: [{ slot: 'header' }], name: 'header', at: { top: 0, left: 0, right: 0 }, size: { height: '$p.barH' } }
    ], name: 'frame', size: 'fill', clip: true }
  ], name: 'appBarPage', size: 'fill' },

  appBar: { column: [
    { row: [], name: 'row', size: { height: '$v.topHeight' }, fill: '$v.fill' },
    { column: [
      // what hangs on how far the bar has collapsed: a value between two, by a number
      { stack: [{ box: [{ slot: 'expanded' }], name: 'info', at: { top: 0, left: 0, right: 0 }, size: { height: '$p.infoH' },
          opacity: { by: '$p.progress', times: '$v.detailFade', from: 1, to: 0 }, scale: { by: '$p.progress', from: 1, to: { less: [1, '$v.detailShrink'] } }, origin: 'top' }], grow: 1 },
      { row: [], name: 'buttons', size: { height: '$v.bottomRowHeight' } }
    ], name: 'sheet', grow: 1, padTop: '$v.sheetPadTop', fill: '$v.sheetFill', radius: ['$v.sheetRadius', '$v.sheetRadius', 0, 0], clip: true, forwardsScroll: true }
  ], name: 'header', size: 'fill' },

  detailHeader: { column: [
    { box: [], name: 'image', size: { width: '$v.artSize', height: '$v.artSize' }, radius: '$v.artRadius', fill: '$p.picture' },
    { column: [{ text: '$p.title', size: '$v.titleSize' }, { text: '$p.subtitle', size: '$v.subSize' }], align: 'center' }
  ], name: 'detailHeader', size: 'fill', align: 'center', centre: true, gap: '$v.gap' },

  listLayout: { column: [{ slot: 'items' }] },
  trackRow: { box: [{ text: '$p.title' }], size: { height: 64 }, pad: 16 },
  navBar: { box: [{ row: [], name: 'row', size: { height: '$v.height' }, fill: '$v.fill' }], name: 'navBar', at: { left: 0, right: 0, bottom: 0 } },
};
