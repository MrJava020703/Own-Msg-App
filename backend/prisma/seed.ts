import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true });

const prisma = new PrismaClient();

const BUILT_IN_STICKERS = [
  { name: 'Sparkle Heart', category: 'Love', emoji: '💖', bg: '#fce7f3', accent: '#db2777' },
  { name: 'Warm Hug', category: 'Love', emoji: '🤗', bg: '#ffedd5', accent: '#ea580c' },
  { name: 'Fire Vibes', category: 'Mood', emoji: '🔥', bg: '#fee2e2', accent: '#dc2626' },
  { name: 'Cool Shades', category: 'Mood', emoji: '😎', bg: '#dbeafe', accent: '#2563eb' },
  { name: 'Mind Blown', category: 'Mood', emoji: '🤯', bg: '#f3e8ff', accent: '#7c3aed' },
  { name: 'Rocket Launch', category: 'Celebrate', emoji: '🚀', bg: '#cffafe', accent: '#0891b2' },
  { name: 'Party Pop', category: 'Celebrate', emoji: '🎉', bg: '#fef3c7', accent: '#d97706' },
  { name: 'Gold Trophy', category: 'Celebrate', emoji: '🏆', bg: '#fef9c3', accent: '#ca8a04' },
  { name: 'Thumbs Up', category: 'Reactions', emoji: '👍', bg: '#dcfce7', accent: '#16a34a' },
  { name: 'Hundred', category: 'Reactions', emoji: '💯', bg: '#fee2e2', accent: '#b91c1c' },
  { name: 'Coffee Break', category: 'Daily', emoji: '☕', bg: '#f5f5f4', accent: '#78350f' },
  { name: 'Night Music', category: 'Daily', emoji: '🎧', bg: '#e0e7ff', accent: '#4338ca' },
];

function svgStickerDataUri(label: string, emoji: string, bg: string, accent: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220" viewBox="0 0 220 220">
    <rect x="14" y="14" width="192" height="192" rx="48" fill="${bg}" stroke="${accent}" stroke-width="4" stroke-opacity="0.28"/>
    <text x="110" y="114" font-size="78" text-anchor="middle" dominant-baseline="middle">${emoji}</text>
    <rect x="34" y="156" width="152" height="32" rx="16" fill="${accent}"/>
    <text x="110" y="177" font-family="system-ui,Segoe UI,sans-serif" font-size="14" font-weight="700" fill="#ffffff" text-anchor="middle">${label.toUpperCase()}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

async function main() {
  for (const s of BUILT_IN_STICKERS) {
    const existing = await prisma.sticker.findFirst({
      where: { userId: null, name: s.name },
    });
    if (!existing) {
      await prisma.sticker.create({
        data: {
          userId: null,
          name: s.name,
          category: s.category,
          imageUrl: svgStickerDataUri(s.name, s.emoji, s.bg, s.accent),
          isAnimated: false,
          isCustom: false,
        },
      });
    }
  }
  console.log(`Seeded ${BUILT_IN_STICKERS.length} built-in stickers.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
