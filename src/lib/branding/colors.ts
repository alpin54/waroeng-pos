/**
 * Waroeng POS Color Palette
 * Brand colors and semantic color definitions
 */

export const colors = {
  // Primary
  primary: {
    50: '#FDF3EE',
    100: '#FBE2D7',
    200: '#F7C5AF',
    300: '#F3A887',
    400: '#EE8B5F',
    500: '#EA6E37',
    600: '#EA580C', // Main primary
    700: '#C2410C',
    800: '#9A310A',
    900: '#7E2F0F',
  },

  // Success
  success: {
    50: '#F0FDF4',
    100: '#DCFCE7',
    200: '#BBF7D0',
    300: '#86EFAC',
    400: '#4ADE80',
    500: '#22C55E',
    600: '#16A34A',
    700: '#15803D',
    800: '#166534',
    900: '#145231',
  },

  // Warning
  warning: {
    50: '#FFFBEB',
    100: '#FEF3C7',
    200: '#FDE68A',
    300: '#FCD34D',
    400: '#FBBF24',
    500: '#F59E0B',
    600: '#D97706',
    700: '#B45309',
    800: '#92400E',
    900: '#78350F',
  },

  // Danger
  danger: {
    50: '#FEF2F2',
    100: '#FEE2E2',
    200: '#FECACA',
    300: '#FCA5A5',
    400: '#F87171',
    500: '#EF4444',
    600: '#DC2626',
    700: '#B91C1C',
    800: '#991B1B',
    900: '#7F1D1D',
  },

  // Info
  info: {
    50: '#EFF6FF',
    100: '#DBEAFE',
    200: '#BFDBFE',
    300: '#93C5FD',
    400: '#60A5FA',
    500: '#3B82F6',
    600: '#2563EB',
    700: '#1D4ED8',
    800: '#1E40AF',
    900: '#1E3A8A',
  },

  // Neutral - Grays
  gray: {
    50: '#F9FAFB',
    100: '#F3F4F6',
    200: '#E5E7EB',
    300: '#D1D5DB',
    400: '#9CA3AF',
    500: '#6B7280',
    600: '#4B5563',
    700: '#374151',
    800: '#1F2937',
    900: '#111827',
  },

  // Slate (for text and backgrounds)
  slate: {
    50: '#F8FAFC', // Background
    100: '#F1F5F9',
    200: '#E2E8F0',
    300: '#CBD5E1',
    400: '#94A3B8',
    500: '#64748B', // Text secondary
    600: '#475569',
    700: '#334155',
    800: '#1E293B',
    900: '#0F172A', // Text primary
  },

  // Semantic
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  borderColor: '#E2E8F0',
  muted: '#94A3B8',
};

export const colorTokens = {
  // Brand colors
  brand: colors.primary[600],
  brandHover: colors.primary[700],
  brandLight: colors.primary[50],
  brandDark: colors.primary[900],

  // Semantic colors
  success: colors.success[600],
  successLight: colors.success[100],
  successDark: colors.success[800],

  warning: colors.warning[600],
  warningLight: colors.warning[100],
  warningDark: colors.warning[800],

  error: colors.danger[600],
  errorLight: colors.danger[100],
  errorDark: colors.danger[800],

  info: colors.info[600],
  infoLight: colors.info[100],
  infoDark: colors.info[800],

  // Text colors
  text: {
    primary: colors.slate[900],
    secondary: colors.slate[500],
    tertiary: colors.slate[400],
    muted: colors.slate[400],
    inverse: colors.slate[50],
  },

  // Background colors
  background: {
    primary: colors.slate[50],
    secondary: colors.slate[100],
    surface: '#FFFFFF',
    surfaceHover: colors.slate[100],
    surfacePressed: colors.slate[200],
  },

  // Border colors
  border: {
    primary: colors.slate[200],
    secondary: colors.slate[300],
    muted: colors.slate[200],
  },

  // Interactive
  interactive: {
    primary: colors.primary[600],
    primaryHover: colors.primary[700],
    primaryActive: colors.primary[800],
    primaryDisabled: colors.slate[300],

    secondary: colors.slate[100],
    secondaryHover: colors.slate[200],
    secondaryActive: colors.slate[300],
    secondaryDisabled: colors.slate[100],

    focus: colors.primary[600],
  },
};

export const gradients = {
  primary: `linear-gradient(135deg, ${colors.primary[600]} 0%, ${colors.primary[700]} 100%)`,
  success: `linear-gradient(135deg, ${colors.success[500]} 0%, ${colors.success[600]} 100%)`,
  warning: `linear-gradient(135deg, ${colors.warning[500]} 0%, ${colors.warning[600]} 100%)`,
  error: `linear-gradient(135deg, ${colors.danger[500]} 0%, ${colors.danger[600]} 100%)`,
};

export const shadows = {
  xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  sm: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  base: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  xl: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
};
