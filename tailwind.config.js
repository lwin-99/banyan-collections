/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ground: '#F6F7F5',
        card: '#FFFFFF',
        card2: '#EFF2F0',
        inset: '#EFF2F0',
        line: '#E2E6E3',
        ink: '#111C17',
        ink2: '#54635C',
        faint: '#84928B',
        muted: '#54635C',
        forest: '#16382B',
        sage: '#245240',
        gold: '#B8924A',
        goldt: '#F6EFE2',
        mint: '#1B6B4A',
        mintt: '#E7F3ED',
        coral: '#B43C3C',
        coralt: '#FBECEC',
        amber: '#9A6715',
        ambert: '#FDF5E6',
        sky: '#1E5670',
        skyt: '#EBF3F7',
      },
      fontFamily: {
        disp: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        serif: ['Newsreader', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', '"Noto Sans Myanmar"', 'system-ui', 'sans-serif'],
        my: ['"Noto Sans Myanmar"', '"Plus Jakarta Sans"', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(22,56,43,0.05)',
        paper: '0 1px 2px rgba(22,56,43,.06), 0 12px 32px -12px rgba(22,56,43,.18)',
      },
    },
  },
  plugins: [],
};