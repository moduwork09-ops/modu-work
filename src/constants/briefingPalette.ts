export const briefingPalette = {
  light: {
    blue: '#E8F1F8', sage: '#E9F2E8', lavender: '#EEEAF6', peach: '#FFF0E5', coral: '#FCE9E3',
    badge: 'rgba(255,255,255,0.72)', artwork: {
      sky: '#E6F3F7',
      horizon: '#DDEEDC',
      sun: '#FFF8E9',
      halo: '#FFFFFF',
      hill: '#C9DFC9',
      ridge: '#B8D1D3',
      foreground: '#A7C9C6',
      glow: '#F28C72',
    },
  },
  dark: {
    blue: '#30475B', sage: '#334B41', lavender: '#403B57', peach: '#51413C', coral: '#503B39',
    badge: '#243447', artwork: {
      sky: '#30475B',
      horizon: '#3D574D',
      sun: '#708780',
      halo: '#9DB2AB',
      hill: '#5A7769',
      ridge: '#557184',
      foreground: '#436070',
      glow: '#DA8F78',
    },
  },
} as const;

export const chartColors = { work: '#A9C8E5', rest: '#A9D5BF', night: '#C7B8E1', duty: '#F4BBAA', unknown: '#E6E3DE' };
