import { brandColors, createThemedStyles, darkTheme, type AppTheme } from '../../constants';

const light = {
  heading: brandColors.deepNavy,
  accent: brandColors.coral,
  onAccent: brandColors.white,
  accentSurface: '#FFF0E9',
  highlightSurface: '#FFF1EA',
  selectionSurface: '#FFE4D8',
  pressedSurface: '#FFF6F1',
  insetSurface: '#FFF8F4',
  accentBorder: '#F5D8CC',
  divider: '#F2D8CD',
  neutralSurface: '#EEF1F3',
  mutedSurface: '#F4F1EC',
  hintText: '#5F6871',
  accentText: '#A84D37',
  destructiveSurface: '#FFF0ED',
  destructiveBorder: '#F4D0C9',
  destructiveText: '#B94638',
  switchOff: '#D7D9DC',
  saturday: '#4B6FA8',
  participantColors: ['#E7ECE3', '#FCE0D8'],
  avatarColors: ['#F8D6CA', '#DDE7EE', '#E3E9D9', '#F3E2C7', '#DED8EC'],
  dayOff: { mine: '#E7ECE7', other: '#FFE4DE', common: brandColors.coral },
};

const dark = {
  heading: darkTheme.text,
  accent: '#FFAA90',
  onAccent: darkTheme.onPrimary,
  accentSurface: '#3B3033',
  highlightSurface: '#382F32',
  selectionSurface: '#514045',
  pressedSurface: '#40363A',
  insetSurface: '#302C32',
  accentBorder: '#69504E',
  divider: '#58474A',
  neutralSurface: darkTheme.surfaceRaised,
  mutedSurface: darkTheme.surfaceMuted,
  hintText: darkTheme.textSecondary,
  accentText: '#FFB69E',
  destructiveSurface: '#412D34',
  destructiveBorder: '#78505B',
  destructiveText: '#FFB2AD',
  switchOff: '#667381',
  saturday: darkTheme.saturday,
  participantColors: ['#3A493F', '#533D3B'],
  avatarColors: ['#563D3B', '#354952', '#404C3B', '#524735', '#484251'],
  dayOff: { mine: '#394B40', other: '#553C40', common: darkTheme.accent },
};

export function getTogetherColors(theme: AppTheme) {
  return theme.isDark ? dark : light;
}

export function createTogetherStyles<T>(factory: (colors: ReturnType<typeof getTogetherColors>, theme: AppTheme) => T) {
  return createThemedStyles(theme => factory(getTogetherColors(theme), theme));
}
