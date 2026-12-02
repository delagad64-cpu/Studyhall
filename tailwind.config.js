/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F4F1EA',
        card: '#FBFAF6',
        line: '#D9D4C7',
        ink: '#1E2B2D',
        muted: '#5F6B6A',
        spruce: { DEFAULT: '#2E5E5A', dark: '#1F4542', light: '#DCE7E3' },
        clay: { DEFAULT: '#A8652F', light: '#F1E3D3' },
        ok: '#3F7A52',
        bad: '#A5473A',
      },
      fontFamily: {
        serif: ['"Source Serif 4"', 'Georgia', 'serif'],
        sans: [
          '"Source Sans 3"',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
