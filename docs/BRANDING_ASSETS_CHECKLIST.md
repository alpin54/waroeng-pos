# Waroeng POS - Branding Assets Checklist

## ✅ Created Assets

### 1. Logo Files
- [x] **logo.svg** - Main logo icon (200x200px scalable)
  - Location: `public/logo.svg`
  - Use for: Header, sidebar, app icon

- [x] **logo-with-text.svg** - Logo with "Waroeng POS" text
  - Location: `public/logo-with-text.svg`
  - Use for: Login page, marketing materials

### 2. Favicon Assets
- [x] **favicon.svg** - Scalable favicon (SVG format)
  - Location: `public/favicon.svg`
  - Use for: Browser tab (all modern browsers)

- [ ] **favicon.ico** - ICO format (optional, for older browsers)
  - Generate from: `public/favicon.svg`
  - Tools: Use online converters or ImageMagick

- [ ] **favicon-32.png** - 32x32px PNG
  - Size: 32×32 px
  - Use for: Browser tabs (Chrome, Firefox)

- [ ] **favicon-64.png** - 64x64px PNG (High DPI)
  - Size: 64×64 px
  - Use for: Browser tabs (High DPI/Retina displays)

### 3. Apple iOS Icons
- [ ] **apple-touch-icon.png** - iOS home screen icon
  - Size: 180×180 px
  - Format: PNG
  - Rounded automatically by iOS
  - Should NOT have rounded corners (iOS handles this)

### 4. Android Icons
- [ ] **android-chrome-192.png** - Android home screen icon
  - Size: 192×192 px
  - Format: PNG
  - Should NOT have rounded corners initially (make it square/circular)

- [ ] **android-chrome-512.png** - Android adaptive icon
  - Size: 512×512 px
  - Format: PNG
  - Used for high-res displays and adaptive icons

### 5. Icon Set
- [x] **icons.svg** - Icon sprite sheet
  - Location: `public/icons.svg`
  - Contains: 15+ UI icons for the application
  - Use: Extract icons for use with lucide-react or as inline SVG

### 6. Design Documentation
- [x] **BRANDING_GUIDE.md** - Comprehensive branding guidelines
  - Location: `docs/BRANDING_GUIDE.md`
  - Contains: Logo usage, colors, typography, accessibility

- [x] **BRANDING_ASSETS_CHECKLIST.md** - This file
  - Location: `docs/BRANDING_ASSETS_CHECKLIST.md`

### 7. Configuration Files
- [x] **colors.ts** - Color palette and tokens
  - Location: `src/lib/branding/colors.ts`
  - Export: 100+ color tokens, semantic colors, gradients

- [x] **typography.ts** - Typography system
  - Location: `src/lib/branding/typography.ts`
  - Export: Font sizes, weights, text styles, Tailwind presets

- [x] **index.ts** - Branding system export
  - Location: `src/lib/branding/index.ts`
  - Export: Central point for all brand config

### 8. Manifest & PWA
- [x] **manifest.json** - PWA manifest
  - Location: `public/manifest.json`
  - Contains: App name, icons, theme colors, shortcuts

### 9. Design Canvas
- [x] **Branding Design Canvas** - Visual design system
  - Location: https://claude.ai/artifact/AbUZoEd84aEk41AwThrV1t
  - Contains: Logo variations, favicon, icons, colors, typography

---

## 📋 Action Items

### High Priority (Do Now)
- [ ] Generate PNG favicon files from SVG
  - Use ImageMagick: `convert public/favicon.svg -define png:color-type=2 public/favicon-32.png`
  - Or use online tool: https://convertio.co/svg-png/

- [ ] Generate iOS apple-touch-icon.png (180×180)
  - From: `public/logo.svg` or `public/logo-with-text.svg`
  - Settings: NO rounded corners (iOS handles this automatically)

- [ ] Generate Android chrome icons (192×192, 512×512)
  - From: `public/logo.svg`
  - Ensure square format with proper padding

- [ ] Update Next.js layout.tsx metadata
  ```tsx
  // app/layout.tsx
  export const metadata: Metadata = {
    title: 'Waroeng POS',
    description: 'Multi-outlet restaurant POS system',
    icons: {
      icon: [
        { url: '/favicon.svg' },
        { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
        { url: '/favicon-64.png', sizes: '64x64', type: 'image/png' },
      ],
      apple: '/apple-touch-icon.png',
    },
    manifest: '/manifest.json',
  };
  ```

### Medium Priority (This Week)
- [ ] Create Android adaptive icons
  - Sizes: 192×192, 512×512
  - Format: PNG with transparency
  - Use maskable icon format

- [ ] Design screenshots for PWA
  - Narrow format: 540×720px
  - Wide format: 1280×720px
  - Save as: `public/screenshots/narrow.png`, `public/screenshots/wide.png`

- [ ] Create shortcut icons (96×96)
  - `public/icons/pos.svg`
  - `public/icons/shopping.svg`
  - `public/icons/report.svg`

- [ ] Test responsive logo implementation
  - Desktop header
  - Mobile sidebar
  - Login page

### Low Priority (Next Sprint)
- [ ] Create brand guideline PDF
- [ ] Design email templates with logo
- [ ] Create print-ready logo variations
- [ ] Design social media templates

---

## 🛠️ Tools & Commands

### Generate Favicons Using ImageMagick
```bash
# Install ImageMagick
brew install imagemagick

# Convert SVG to PNG (32x32)
convert -density 384 -resize 32x32 public/favicon.svg public/favicon-32.png

# Convert SVG to PNG (64x64)
convert -density 384 -resize 64x64 public/favicon.svg public/favicon-64.png

# Convert SVG to ICO
convert -density 384 -resize 64x64 public/favicon.svg public/favicon.ico
```

### Using Online Tools
1. **Favicon Generator**: https://favicon-generator.org/
   - Upload: `public/logo.svg`
   - Download: Multiple formats

2. **Image Converter**: https://convertio.co/
   - Format: SVG → PNG
   - Sizes: 32, 64, 180, 192, 512

3. **Favicon Maker**: https://www.favicon-generator.org/
   - Create all sizes at once
   - Support for iOS, Android, Web

---

## 📦 File Structure

```
public/
├── logo.svg                    ✅ Created
├── logo-with-text.svg          ✅ Created
├── favicon.svg                 ✅ Created
├── favicon.ico                 ⏳ TODO
├── favicon-32.png              ⏳ TODO
├── favicon-64.png              ⏳ TODO
├── apple-touch-icon.png        ⏳ TODO
├── android-chrome-192.png      ⏳ TODO
├── android-chrome-512.png      ⏳ TODO
├── icons.svg                   ✅ Created
├── manifest.json               ✅ Created
└── screenshots/
    ├── narrow.png              ⏳ TODO
    └── wide.png                ⏳ TODO

src/lib/branding/
├── colors.ts                   ✅ Created
├── typography.ts               ✅ Created
└── index.ts                    ✅ Created

docs/
├── BRANDING_GUIDE.md           ✅ Created
└── BRANDING_ASSETS_CHECKLIST.md ✅ Created (this file)
```

---

## 🎨 Usage Examples

### Using Brand Colors in Components
```tsx
import { colors, colorTokens } from '@/lib/branding';

export function Button() {
  return (
    <button 
      style={{
        backgroundColor: colorTokens.brand,
        color: colorTokens.text.inverse,
      }}
    >
      Click Me
    </button>
  );
}
```

### Using Brand Typography
```tsx
import { typography } from '@/lib/branding';

export function Heading() {
  return (
    <h1 style={typography.h1}>
      Waroeng POS Dashboard
    </h1>
  );
}
```

### Using Tailwind CSS Brand Colors
```tsx
// In your Tailwind config
// See tailwind.config.ts for setup

export function Card() {
  return (
    <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-6">
      <h2 className="text-2xl font-semibold text-slate-900">
        Card Title
      </h2>
    </div>
  );
}
```

### Using SVG Logo
```tsx
import Image from 'next/image';

export function Header() {
  return (
    <header className="flex items-center gap-3 p-4">
      <Image 
        src="/logo.svg" 
        alt="Waroeng POS" 
        width={40} 
        height={40}
      />
      <span className="font-bold text-lg">Waroeng POS</span>
    </header>
  );
}
```

---

## 🔗 References

### Design Canvas
- **URL**: https://claude.ai/artifact/AbUZoEd84aEk41AwThrV1t
- **Contains**: Visual specifications for all branding elements

### Branding Guide
- **File**: `docs/BRANDING_GUIDE.md`
- **Contains**: Comprehensive brand guidelines

### Configuration
- **Colors**: `src/lib/branding/colors.ts`
- **Typography**: `src/lib/branding/typography.ts`

---

## ✨ Next Steps

1. **Generate missing PNG files** (favicon, iOS, Android)
2. **Update metadata in app/layout.tsx**
3. **Test on multiple devices** (mobile, tablet, desktop)
4. **Validate PWA installation** (Chrome DevTools)
5. **Update CSS variables** if using CSS-in-JS
6. **Create Tailwind config** with brand colors (if not done)

---

**Last Updated**: 18 Desember 2026  
**Version**: 1.0
