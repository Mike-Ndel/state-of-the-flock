import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: '#E31B23', dark: '#B01019', soft: '#FDE8E9' },
        bg: { DEFAULT: '#FFFFFF', subtle: '#FAF9F9' },
        border: '#EDEBEB',
        text: { primary: '#1A1A1A', secondary: '#6B6B6F' },
        success: '#22C55E',
        warning: '#F5A524',
        danger: '#E31B23',
        info: '#3B82F6',
      },
      borderRadius: { sm: '8px', md: '12px', lg: '16px', pill: '999px' },
      boxShadow: { resting: '0 1px 2px rgba(0,0,0,0.04)', elevated: '0 4px 12px rgba(0,0,0,0.08)' },
      fontFamily: { sans: ['-apple-system', 'BlinkMacSystemFont', 'Inter', 'Segoe UI', 'sans-serif'] },
      screens: { 'mobile-lg': '480px' },
    },
  },
  plugins: [],
};

export default config;
