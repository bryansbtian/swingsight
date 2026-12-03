import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      fontSize: {
        title: ['var(--type-title)', { lineHeight: '20px', fontWeight: '500' }],
        label: ['var(--type-label)', { lineHeight: '16px', fontWeight: '500' }],
        body: ['var(--type-body)', { lineHeight: '1.6', fontWeight: '400' }],
        caption: ['var(--type-caption)', { lineHeight: '16px', fontWeight: '400' }],
      },
      colors: { ink: { DEFAULT: 'var(--ink)', subtle: 'var(--ink-subtle)' } },
      height: { row: '40px', 'row-lg': '44px', badge: '20px' },
      minHeight: { row: '40px', 'row-lg': '44px' },
      borderRadius: { control: '10px', badge: '6px' },
    },
  },
  plugins: [],
} satisfies Config;
