/**
 * Waroeng POS Typography System
 * Type scale, font families, and text styles
 */

export const typography = {
  // Font families
  fontFamily: {
    sans: [
      '-apple-system',
      'BlinkMacSystemFont',
      '"Segoe UI"',
      'Inter',
      '"Helvetica Neue"',
      'sans-serif',
    ].join(', '),
    mono: ['"Monaco"', '"Courier New"', 'monospace'].join(', '),
  },

  // Font sizes
  fontSize: {
    xs: ['12px', { lineHeight: '1.4', fontWeight: '500' }],
    sm: ['13px', { lineHeight: '1.5', fontWeight: '400' }],
    base: ['14px', { lineHeight: '1.6', fontWeight: '400' }],
    lg: ['16px', { lineHeight: '1.6', fontWeight: '400' }],
    xl: ['20px', { lineHeight: '1.4', fontWeight: '600' }],
    '2xl': ['24px', { lineHeight: '1.4', fontWeight: '600' }],
    '3xl': ['28px', { lineHeight: '1.3', fontWeight: '700' }],
    '4xl': ['32px', { lineHeight: '1.2', fontWeight: '700' }],
  },

  // Font weights
  fontWeight: {
    thin: 100,
    extralight: 200,
    light: 300,
    normal: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
    extrabold: 800,
    black: 900,
  },

  // Text styles / Presets
  h1: {
    fontSize: '32px',
    fontWeight: 700,
    lineHeight: '1.2',
    letterSpacing: '-0.02em',
  },

  h2: {
    fontSize: '28px',
    fontWeight: 700,
    lineHeight: '1.3',
    letterSpacing: '-0.01em',
  },

  h3: {
    fontSize: '24px',
    fontWeight: 600,
    lineHeight: '1.4',
  },

  h4: {
    fontSize: '20px',
    fontWeight: 600,
    lineHeight: '1.4',
  },

  bodyLarge: {
    fontSize: '16px',
    fontWeight: 400,
    lineHeight: '1.6',
  },

  body: {
    fontSize: '14px',
    fontWeight: 400,
    lineHeight: '1.6',
  },

  bodySmall: {
    fontSize: '13px',
    fontWeight: 400,
    lineHeight: '1.5',
  },

  caption: {
    fontSize: '12px',
    fontWeight: 500,
    lineHeight: '1.4',
  },

  // Button text styles
  buttonLarge: {
    fontSize: '16px',
    fontWeight: 600,
    lineHeight: '1.5',
  },

  buttonMedium: {
    fontSize: '14px',
    fontWeight: 600,
    lineHeight: '1.5',
  },

  buttonSmall: {
    fontSize: '13px',
    fontWeight: 600,
    lineHeight: '1.4',
  },

  // Label text styles
  label: {
    fontSize: '14px',
    fontWeight: 500,
    lineHeight: '1.5',
  },

  labelSmall: {
    fontSize: '12px',
    fontWeight: 500,
    lineHeight: '1.4',
  },

  // Input placeholder
  placeholder: {
    fontSize: '14px',
    fontWeight: 400,
    lineHeight: '1.6',
    opacity: 0.6,
  },

  // Monospace / Code
  code: {
    fontFamily: '"Monaco", "Courier New", monospace',
    fontSize: '13px',
    fontWeight: 400,
    lineHeight: '1.5',
  },

  // Table text
  tableHeader: {
    fontSize: '12px',
    fontWeight: 600,
    lineHeight: '1.4',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
  },

  tableCell: {
    fontSize: '14px',
    fontWeight: 400,
    lineHeight: '1.6',
  },

  // Utility classes / Tailwind CSS mappings
  tailwindPresets: {
    h1: 'text-4xl font-bold leading-tight tracking-tighter',
    h2: 'text-3xl font-bold leading-snug tracking-tight',
    h3: 'text-2xl font-semibold leading-normal',
    h4: 'text-xl font-semibold leading-normal',
    bodyLarge: 'text-lg font-normal leading-relaxed',
    body: 'text-base font-normal leading-relaxed',
    bodySmall: 'text-sm font-normal leading-relaxed',
    caption: 'text-xs font-medium leading-tight',
    label: 'text-sm font-medium leading-relaxed',
    labelSmall: 'text-xs font-medium leading-tight',
  },
};

// Helper function to get CSS properties for typography
export function getTypographyCSS(style: keyof typeof typography) {
  const typo = typography[style as keyof typeof typography];
  if (!typo || typeof typo === 'string') return {};

  const css: Record<string, string | number> = {};

  if ('fontSize' in typo) css.fontSize = typo.fontSize as string;
  if ('fontWeight' in typo) css.fontWeight = typo.fontWeight as string | number;
  if ('lineHeight' in typo) css.lineHeight = typo.lineHeight as string | number;
  if ('letterSpacing' in typo) css.letterSpacing = typo.letterSpacing as string;

  return css;
}

// Helper function to get Tailwind class names
export function getTypographyClass(preset: keyof typeof typography.tailwindPresets) {
  return typography.tailwindPresets[preset];
}

export default typography;
