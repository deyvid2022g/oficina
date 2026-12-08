import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        lego: {
          red: '#D01012',
          blue: '#0055BF',
          yellow: '#F2CD37',
          green: '#237841',
          orange: '#FE8A18',
          purple: '#81007B',
          slate: '#1B2A34',
        },
      },
    },
  },
  plugins: [],
};

export default config;
