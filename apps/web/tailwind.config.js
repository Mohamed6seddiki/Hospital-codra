/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        porcelain: '#F2F6F6', paper: '#FFFFFF', mist: '#E3ECEC',
        slate: { DEFAULT: '#17282D', soft: '#4A5E64' },
        sea: { DEFAULT: '#0B5A63', deep: '#083F46' },
        hold: '#A86400', alarm: '#B3261E', verified: '#2E7D4F', stale: '#8A9A9E',
      },
      fontFamily: {
        sans: ['"Atkinson Hyperlegible Next"', 'system-ui', 'sans-serif'],
        mono: ['"Atkinson Hyperlegible Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: { card: '6px', field: '4px' },
    },
  },
  plugins: [],
}
