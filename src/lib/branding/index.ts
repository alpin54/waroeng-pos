/**
 * Waroeng POS Branding System
 * Central export for all brand colors, typography, and design tokens
 */

export * from './colors';
export * from './typography';

export const brandConfig = {
  name: 'Waroeng POS',
  description: 'Production-ready multi-outlet restaurant POS & inventory management system',

  // Logo files
  assets: {
    logo: '/logo.svg',
    logoWithText: '/logo-with-text.svg',
    favicon: '/favicon.svg',
    faviconIco: '/favicon.ico',
    appleTouchIcon: '/apple-touch-icon.png',
    androidChrome: {
      192: '/android-chrome-192.png',
      512: '/android-chrome-512.png',
    },
    icons: '/icons.svg',
  },

  // Brand colors
  primaryColor: '#EA580C',
  primaryColorHover: '#C2410C',
  primaryColorLight: '#FDF3EE',
  primaryColorDark: '#7E2F0F',

  // Semantic colors
  successColor: '#16A34A',
  warningColor: '#D97706',
  dangerColor: '#DC2626',
  infoColor: '#2563EB',

  // Text colors
  textPrimaryColor: '#0F172A',
  textSecondaryColor: '#64748B',
  textMutedColor: '#94A3B8',

  // Background colors
  backgroundColor: '#F8FAFC',
  backgroundColorAlt: '#F1F5F9',
  surfaceColor: '#FFFFFF',

  // Border color
  borderColor: '#E2E8F0',

  // Font family
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
  monoFontFamily: '"Monaco", "Courier New", monospace',

  // Localization
  locale: 'id-ID',
  currency: 'IDR',
  timezone: 'Asia/Jakarta',

  // URLs
  appUrl: process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
  supportEmail: 'support@waroeng-pos.com',
};

export type BrandConfig = typeof brandConfig;
