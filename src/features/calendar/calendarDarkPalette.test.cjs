const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, imports = {}) {
  const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: key => {
    assert(Object.hasOwn(imports, key), key);
    return imports[key];
  } });
  return exports;
}
const { lightTheme, darkTheme } = load('../../constants/theme.ts', { react: require('react'), 'react-native': { Appearance: {} } });
const { getCalendarPalette, getShiftLabelColor, getShiftBadgeOutlineColor } = load('../../constants/calendarPalette.ts', {
  '../features/calendar/calendarCellVisualState': load('calendarCellVisualState.ts'),
  '../features/colors/readableColor': load('../colors/readableColor.ts'),
});

function contrast(a, b) {
  function luminance(color) {
    const rgb = color.slice(1).match(/../g).map(hex => parseInt(hex, 16) / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  }
  const first = luminance(a), second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test('light calendar preserves existing colors and custom badge text', () => {
  const light = getCalendarPalette(lightTheme);
  assert.equal(light.selected, '#F5F9FF');
  assert.equal(light.weekday, '#5F6873');
  assert.equal(light.homeGap, '#FFF1EC');
  assert.equal(light.editorGap, '#FDE7E1');
  assert.equal(light.sticker, '#F7F4F0');
  assert.equal(light.selectedSticker, '#FFF0EA');
  assert.equal(getShiftLabelColor(lightTheme, { color: '#AAAAAA', textColor: '#ACACAC' }), '#ACACAC');
});

test('dark calendar and briefing text meets 4.5:1 on its actual surfaces', () => {
  const p = getCalendarPalette(darkTheme);
  for (const [background, foreground] of [
    [p.selected, p.weekday], [p.selected, darkTheme.sunday], [p.selected, darkTheme.saturday],
    [p.teamBadge, darkTheme.primary], [p.homeGap, p.gap], [p.editorGap, p.gap], [darkTheme.primary, darkTheme.onPrimary],
    [p.sticker, darkTheme.text], [p.selectedSticker, darkTheme.text], [p.gapRow, p.shared], [p.memoRow, p.memo],
    [p.personalTint, p.personal], [p.sharedTint, p.shared], [p.memoTint, p.memo], [p.gapTint, p.gap],
    ...[p.personalTint, p.sharedTint, p.memoTint, p.gapTint].map(fill => [fill, p.summaryLabel]),
  ]) assert(contrast(background, foreground) >= 4.5, background + ' / ' + foreground);
});

test('dark badges retain readable user text and correct low contrast over 4096 fills', () => {
  for (let rgb = 0; rgb < 4096; rgb++) {
    const fill = '#' + rgb.toString(16).padStart(3, '0').split('').map(c => c + c).join('');
    for (const preferred of [fill, '#FFFFFF', '#000000', '#987654']) {
      const result = getShiftLabelColor(darkTheme, { color: fill, textColor: preferred });
      assert(contrast(fill, result) >= 4.5);
      if (contrast(fill, preferred) >= 4.5) assert.equal(result, preferred);
    }
  }
});

test('a navy or custom low-contrast chip has a visible boundary without changing its fill', () => {
  const surfaces = [darkTheme.background, darkTheme.surface, darkTheme.surfaceRaised,
    getCalendarPalette(darkTheme).selected];
  for (const fill of [darkTheme.surface, '#203040', '#31495E', '#FFF640', '#ECEAF4', '#E3EBE0']) {
    assert.equal(getShiftBadgeOutlineColor(lightTheme, fill), undefined);
    const border = getShiftBadgeOutlineColor(darkTheme, fill);
    if (surfaces.some(surface => contrast(fill, surface) < 3)) {
      assert(border);
      for (const surface of surfaces) assert(contrast(border, surface) >= 3);
    } else assert.equal(border, undefined);
  }
  assert.equal(getShiftLabelColor(darkTheme, { color: '#fff', textColor: '#eee' }), '#000000');
});
