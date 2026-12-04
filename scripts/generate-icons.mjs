// Renders PNG app icons from public/icons/icon.svg (run: npm run icons)
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
const svg = readFileSync('public/icons/icon.svg');
const out = 'public/icons/';
await sharp(svg).resize(192, 192).png().toFile(out + 'icon-192.png');
await sharp(svg).resize(512, 512).png().toFile(out + 'icon-512.png');
await sharp(svg).resize(180, 180).flatten({ background: '#0A1F33' }).png().toFile(out + 'apple-touch-icon.png');
// Maskable: full-bleed background with the artwork inside the 80% safe zone.
const inner = await sharp(svg).resize(400, 400).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#0A1F33' } })
  .composite([{ input: inner, top: 56, left: 56 }]).png().toFile(out + 'icon-maskable-512.png');
// Badge for Android notifications (monochrome)
await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><circle cx="56" cy="40" r="16" fill="#fff"/><path d="M0 62c12-5 22-5 34 0s22 5 34 0 18-5 28 0v34H0z" fill="#fff"/></svg>'))
  .resize(96, 96).png().toFile(out + 'badge-96.png');
console.log('icons written');
