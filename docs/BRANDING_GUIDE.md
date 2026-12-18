# Waroeng POS - Branding Guide

## Panduan Lengkap Logo, Favicon, dan Aset Branding

---

## 1. Logo Utama

### File
- **Logo Icon**: `public/logo.svg`
- **Logo dengan Teks**: `public/logo-with-text.svg`

### Spesifikasi Logo Icon
- **Ukuran Minimum**: 32px × 32px
- **Format**: SVG (scalable)
- **Warna Utama**: #EA580C (Orange)
- **Warna Latar**: #FFFFFF (White)
- **Radius**: 20px (rounded square background)

### Penggunaan Logo
1. **Kepala Halaman (Header)**: Gunakan logo icon ukuran 40-48px
2. **Sidebar Navigation**: Gunakan logo icon ukuran 36-40px
3. **Login Page**: Gunakan logo dengan teks, ukuran lebih besar
4. **Email & Print**: Gunakan logo dengan teks untuk konteks formal
5. **Favicon**: Gunakan favicon.svg (lihat bagian Favicon)

### Clearance (Jarak Minimum)
- Minimal ruang kosong di sekitar logo: **1/4 dari ukuran logo**
- Jangan menempelkan elemen lain terlalu dekat

---

## 2. Favicon

### File
- **Favicon SVG**: `public/favicon.svg`
- **Favicon ICO** (optional): Generate dari SVG

### Ukuran Standar
| Format | Ukuran | Penggunaan |
|--------|--------|-----------|
| favicon.ico | 16×16 px | Tab browser standar |
| favicon-32.png | 32×32 px | Tab browser modern |
| favicon-64.png | 64×64 px | High DPI/Retina |
| apple-touch-icon.png | 180×180 px | iOS home screen |
| android-chrome-192.png | 192×192 px | Android home screen |

### Setup di Next.js
Tambahkan ke `public/` dan konfigurasi di `app/layout.tsx`:
```tsx
export const metadata: Metadata = {
  title: 'Waroeng POS',
  icons: {
    icon: '/favicon.svg',
    apple: '/apple-touch-icon.png',
  },
  manifest: '/manifest.json',
};
```

### Spesifikasi Favicon
- **Background**: #EA580C (Orange)
- **Icon Color**: #FFFFFF (White)
- **Radius**: 8-12% dari ukuran
- **Padding**: 10% dari ukuran

---

## 3. Color Palette

### Primary Colors
| Nama | Hex Code | RGB | Penggunaan |
|------|----------|-----|-----------|
| Primary | #EA580C | 234, 88, 12 | CTA buttons, active states, accents |
| Primary Hover | #C2410C | 194, 65, 12 | Button hover states |
| Primary Light | #FDF3EE | 253, 243, 238 | Light backgrounds, badges |
| Primary Dark | #7E2F0F | 126, 47, 15 | Dark mode alternative |

### Semantic Colors
| Nama | Hex Code | Penggunaan |
|------|----------|-----------|
| Success | #16A34A | Successful transactions, confirmations |
| Warning | #D97706 | Warnings, alerts |
| Danger | #DC2626 | Errors, destructive actions |
| Info | #2563EB | Information messages |

### Neutral Colors
| Nama | Hex Code | Penggunaan |
|------|----------|-----------|
| Text Primary | #0F172A | Main text content |
| Text Secondary | #64748B | Secondary text, labels |
| Border | #E2E8F0 | Dividers, borders |
| Surface | #FFFFFF | Card backgrounds, surfaces |
| Background | #F8FAFC | Page background |
| Muted | #94A3B8 | Muted text, placeholders |

### Tailwind CSS Integration
```js
// tailwind.config.ts
export default {
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#FDF3EE',
          600: '#EA580C',
          700: '#C2410C',
          900: '#7E2F0F',
        },
      },
    },
  },
};
```

---

## 4. Typography

### Font Stack
```css
font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, 'Helvetica Neue', sans-serif;
```

### Type Scale
| Nama | Ukuran | Weight | Line Height | Penggunaan |
|------|--------|--------|------------|-----------|
| H1 | 32px | 700 (Bold) | 1.2 | Page titles |
| H2 | 28px | 700 (Bold) | 1.3 | Section headers |
| H3 | 24px | 600 (SemiBold) | 1.4 | Subsection headers |
| H4 | 20px | 600 (SemiBold) | 1.4 | Form labels |
| Body Large | 16px | 400 (Regular) | 1.6 | Prominent body text |
| Body | 14px | 400 (Regular) | 1.6 | Default text |
| Body Small | 13px | 400 (Regular) | 1.5 | Secondary text |
| Caption | 12px | 500 (Medium) | 1.4 | Captions, metadata |

### Tailwind CSS Integration
```js
// tailwind.config.ts
export default {
  theme: {
    fontSize: {
      xs: ['12px', { lineHeight: '1.4', fontWeight: '500' }],
      sm: ['13px', { lineHeight: '1.5' }],
      base: ['14px', { lineHeight: '1.6' }],
      lg: ['16px', { lineHeight: '1.6' }],
      xl: ['20px', { lineHeight: '1.4', fontWeight: '600' }],
      '2xl': ['24px', { lineHeight: '1.4', fontWeight: '600' }],
      '3xl': ['28px', { lineHeight: '1.3', fontWeight: '700' }],
      '4xl': ['32px', { lineHeight: '1.2', fontWeight: '700' }],
    },
  },
};
```

---

## 5. Icon Set

### File
- **Icon Set SVG**: `public/icons.svg`

### Icon Specifications
- **Canvas Size**: 64×64 px
- **Stroke Width**: 2px
- **Corner Radius**: Rounded (stroke-linecap: round)
- **Color**: Match primary color (#EA580C) unless semantic
- **Padding**: ~10px internal padding

### Available Icons
- ✓ Success (green)
- ✗ Error (red)
- ⚠ Warning (orange)
- ✓ Check (green)
- 🏠 Home
- ☰ Menu
- 🛒 Cart / Shopping
- 🕐 Clock
- 📦 Package
- 📊 Inventory
- 📈 Report
- 👤 User
- ⚙ Settings
- 🔍 Filter
- ⬇ Download
- 🗑 Trash (red)

### Usage in React
```tsx
// Extract icons from public/icons.svg using lucide-react
import { Home, ShoppingCart, Clock, AlertCircle } from 'lucide-react';

export function Navigation() {
  return (
    <nav>
      <Home className="w-6 h-6 text-primary" />
      <ShoppingCart className="w-6 h-6 text-primary" />
    </nav>
  );
}
```

---

## 6. Spacing & Layout

### Spacing Scale (Tailwind/CSS)
```
4px   = 0.25rem
8px   = 0.5rem
12px  = 0.75rem
16px  = 1rem
24px  = 1.5rem
32px  = 2rem
48px  = 3rem
64px  = 4rem
```

### Commonly Used Gaps
- **Tight**: 8px (small components)
- **Normal**: 16px (card content, form fields)
- **Loose**: 24px (section spacing)
- **Extra Loose**: 32-48px (major sections)

---

## 7. Component Styles

### Buttons
```tsx
// Primary Button
<button className="bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-lg font-semibold transition-colors">
  Action
</button>

// Secondary Button
<button className="bg-gray-100 hover:bg-gray-200 text-primary-600 px-4 py-2 rounded-lg font-semibold transition-colors">
  Action
</button>

// Destructive Button
<button className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg font-semibold transition-colors">
  Delete
</button>
```

### Cards
```tsx
<div className="bg-white rounded-lg border border-gray-200 p-6 shadow-sm hover:shadow-md transition-shadow">
  {/* Card content */}
</div>
```

### Input Fields
```tsx
<input
  type="text"
  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600 focus:border-transparent"
  placeholder="Enter text..."
/>
```

---

## 8. Dark Mode Support

### CSS Variables Approach
```css
/* Light Mode */
:root {
  --color-primary: #EA580C;
  --color-text-primary: #0F172A;
  --color-background: #F8FAFC;
  --color-surface: #FFFFFF;
}

/* Dark Mode */
@media (prefers-color-scheme: dark) {
  :root {
    --color-primary: #FF6B35;
    --color-text-primary: #F1F5F9;
    --color-background: #0F172A;
    --color-surface: #1E293B;
  }
}
```

### Tailwind Dark Mode
```tsx
<div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
  Content
</div>
```

---

## 9. File Assets Location

```
public/
├── logo.svg                 # Main logo icon
├── logo-with-text.svg       # Logo with text
├── favicon.svg              # Favicon (SVG)
├── favicon.ico              # Favicon (ICO format)
├── apple-touch-icon.png     # iOS home screen icon
├── android-chrome-192.png   # Android home screen icon
├── icons.svg                # Icon sprite sheet
└── manifest.json            # PWA manifest

docs/
├── BRANDING_GUIDE.md        # This file
└── DESIGN_SYSTEM.md         # Detailed design specs
```

---

## 10. Brand Voice & Tone

### Bahasa Indonesia
- **Professional yet approachable**: Gunakan bahasa yang jelas dan mudah dipahami
- **Clear CTAs**: "Simpan", "Batalkan", "Konfirmasi", "Lanjutkan"
- **Positive messaging**: "Transaksi berhasil" bukan "Transaksi tidak gagal"
- **Error messages**: Jelaskan masalah dan solusi, bukan hanya error code

### Writing Guidelines
- ✓ "Transaksi berhasil disimpan pada 18 Desember 2026, 14:35 WIB"
- ✗ "ERROR: Transaction saved"
- ✓ "Stok tersedia: 45 pcs"
- ✗ "Available inventory: 45"
- ✓ "Rp 2.450.000,00"
- ✗ "2450000.00"

---

## 11. Currency & Number Formatting

### Indonesian Rupiah (IDR)
```tsx
const formatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

formatter.format(2450000); // "Rp 2.450.000"
```

### Quantities
```tsx
const qtyFormatter = new Intl.NumberFormat('id-ID');
qtyFormatter.format(1234); // "1.234"
```

---

## 12. Responsive Design

### Breakpoints
| Device | Width | CSS | Usage |
|--------|-------|-----|-------|
| Mobile | ≤640px | sm | Small phones |
| Tablet | 641-1024px | md | Tablets, large phones |
| Desktop | >1024px | lg | Desktops |
| Wide | >1536px | 2xl | Large monitors |

### Mobile-First Approach
```tsx
<div className="text-sm md:text-base lg:text-lg p-4 md:p-6 lg:p-8">
  {/* Responsive text and padding */}
</div>
```

---

## 13. Accessibility (a11y)

### Color Contrast
- Text on background: **4.5:1** (WCAG AA)
- Large text: **3:1** (WCAG AA)
- UI components: **3:1** minimum

### Keyboard Navigation
- Tab focus: Visible outline (2px ring)
- Focus color: Primary orange (#EA580C)
- All interactive elements keyboard accessible

### Screen Reader Support
```tsx
<button aria-label="Close dialog" onClick={onClose}>
  <X className="w-6 h-6" />
</button>
```

---

## 14. Best Practices

### ✓ Do's
- Use primary color consistently for call-to-action buttons
- Maintain adequate spacing between UI elements
- Use semantic colors for feedback (success, warning, danger)
- Keep typography hierarchy clear and consistent
- Ensure all interactive elements have hover/active states
- Test designs on multiple devices and screen sizes
- Use SVG for scalable icons and logos

### ✗ Don'ts
- Don't modify the logo or change its colors without approval
- Don't use the brand color in ways that reduce contrast
- Don't mix font families unnecessarily
- Don't overcrowd UI with too many colors
- Don't forget about mobile responsiveness
- Don't use decorative elements that distract from functionality

---

## 15. Version History

| Versi | Tanggal | Perubahan |
|-------|---------|----------|
| 1.0 | 18 Des 2026 | Initial release |

---

**Pertanyaan?** Silakan buka issue atau hubungi tim design.

---

*Branding Guide untuk Waroeng POS v1.0*  
*Last Updated: 18 Desember 2026*
