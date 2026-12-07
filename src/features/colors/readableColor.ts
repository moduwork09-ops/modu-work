const HEX_COLOR = /^#[0-9A-F]{6}$/;

export function normalizeHexColor(color: string) {
  const value = color.trim().toUpperCase();
  const withHash = value.startsWith('#') ? value : `#${value}`;
  return HEX_COLOR.test(withHash) ? withHash : null;
}

export function getReadableTextColor(backgroundColor: string) {
  const normalized = normalizeHexColor(backgroundColor) ?? '#FFFFFF';
  const red = Number.parseInt(normalized.slice(1, 3), 16);
  const green = Number.parseInt(normalized.slice(3, 5), 16);
  const blue = Number.parseInt(normalized.slice(5, 7), 16);
  return (red * 299 + green * 587 + blue * 114) / 1000 >= 150 ? '#252525' : '#FFFFFF';
}

function luminance(hex: string) {
  const linear = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
}

function displayHex(color: string) {
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(color);
  return short ? '#' + short.slice(1).map(digit => digit + digit).join('') : normalizeHexColor(color);
}

export function getColorContrast(first: string, second: string) {
  const a = displayHex(first), b = displayHex(second);
  if (!a || !b) return 0;
  const l1 = luminance(a), l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function getContrastingTextColor(background: string, preferred: string) {
  const fill = displayHex(background);
  if (!fill || getColorContrast(fill, preferred) >= 4.5) return preferred;
  const fillLuminance = luminance(fill);
  return (fillLuminance + 0.05) / 0.05 >= 1.05 / (fillLuminance + 0.05) ? '#000000' : '#FFFFFF';
}
