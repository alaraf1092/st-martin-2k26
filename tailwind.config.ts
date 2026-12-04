import type { Config } from 'tailwindcss';

// Token system — see README.md (Design)
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        abyss: '#06141F',
        deep: { DEFAULT: '#0A1F33', 2: '#10293F', 3: '#173650' },
        lagoon: { DEFAULT: '#2BC4B4', dark: '#1A8F84', light: '#7FE0D6' },
        foam: '#D8F5F1',
        seagrass: { DEFAULT: '#2E9E6E', light: '#5CC79A' },
        sand: { DEFAULT: '#F2E8D5', 2: '#E8DAC0', 3: '#D7C4A3' },
        coral: { DEFAULT: '#E8505B', light: '#FF8A8F' },
        sun: '#F5B83D',
        ink: '#0A1F33',
      },
      fontFamily: {
        display: ['"Bricolage Grotesque Variable"', 'Manrope Variable', 'system-ui', 'sans-serif'],
        sans: ['"Manrope Variable"', '"Hind Siliguri"', 'system-ui', 'sans-serif'],
        bn: ['"Hind Siliguri"', '"Manrope Variable"', 'sans-serif'],
      },
      borderRadius: { ticket: '22px' },
      boxShadow: {
        lift: '0 1px 0 rgba(255,255,255,.06) inset, 0 12px 30px -18px rgba(3, 20, 34, .55)',
        sandlift: '0 1px 0 rgba(255,255,255,.7) inset, 0 10px 24px -18px rgba(70, 52, 20, .45)',
      },
      keyframes: {
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        tide: { '0%,100%': { transform: 'translateX(0)' }, '50%': { transform: 'translateX(-24px)' } },
      },
      animation: { shimmer: 'shimmer 1.6s linear infinite', tide: 'tide 9s ease-in-out infinite' },
    },
  },
  plugins: [],
} satisfies Config;
