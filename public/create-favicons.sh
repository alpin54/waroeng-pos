#!/bin/bash

# Create favicon PNG files from logo.svg using ImageMagick
# Install: brew install imagemagick

echo "Creating favicon PNG files..."

# Create 32x32
convert -density 384 -resize 32x32 logo.svg -background none favicon-32.png 2>/dev/null || {
  echo "ImageMagick not available, using alternative method..."
  # Fallback: use Inkscape if available
  inkscape -w 32 -h 32 logo.svg -o favicon-32.png 2>/dev/null || {
    echo "Cannot create favicons automatically. Please install ImageMagick or Inkscape."
    exit 1
  }
}

# Create 64x64
convert -density 384 -resize 64x64 logo.svg -background none favicon-64.png

# Create 192x192 (for PWA)
convert -density 384 -resize 192x192 logo.svg -background none favicon-192.png

# Create 512x512 (for PWA splash screen)
convert -density 384 -resize 512x512 logo.svg -background none favicon-512.png

# Create apple-touch-icon 180x180
convert -density 384 -resize 180x180 logo.svg -background none apple-touch-icon.png

# Create favicon.ico (16x16, 32x32, 64x64 combined)
convert favicon-64.png favicon-32.png favicon-16.png favicon.ico

echo "✓ Favicon files created successfully!"
ls -lh favicon*.png apple-touch-icon.png favicon.ico 2>/dev/null | awk '{print $9, "(" $5 ")"}'
