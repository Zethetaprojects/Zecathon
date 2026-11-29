/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Zeckathon palette (site mockup). The space/neon names are kept so
        // existing pages re-theme without edits.
        space: {
          900: '#05060b',
          800: '#0a0b16',
          700: '#12132a',
          600: '#1c1d3a',
        },
        neon: {
          pink: '#ff5c8a',
          cyan: '#34e3b5',
          purple: '#d59bff',
          yellow: '#ffd21f',
        },
        zk: {
          bg: '#05060b',
          text: '#eef0ff',
          muted: '#9da2c6',
          dim: '#6f74a0',
          yellow: '#ffd21f',
          mint: '#34e3b5',
          sky: '#6fd3f5',
          pink: '#ff7ab8',
          purple: '#973ac6',
          lilac: '#d59bff',
          orange: '#ff9a3d',
          red: '#ff5c8a',
        },
        glass: {
          DEFAULT: 'rgba(14, 15, 30, 0.88)',
          light: 'rgba(255, 255, 255, 0.06)',
          border: 'rgba(255, 255, 255, 0.11)',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
        display: ['Orbitron', 'Inter', 'sans-serif'],
        // "pixel" is used for headings across the app; it now maps to Orbitron.
        pixel: ['Orbitron', 'Inter', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      animation: {
        'float': 'float 6s ease-in-out infinite',
        'pulse-glow': 'pulse-glow 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'twinkle': 'twinkle 3s ease-in-out infinite',
        'bob-slow': 'bob-slow 3s ease-in-out infinite',
        'wobble': 'wobble 0.5s ease-in-out',
        'slide-in-right': 'slide-in-right 0.3s ease-out',
        'shake': 'shake 0.3s ease-in-out',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-12px)' },
        },
        'pulse-glow': {
          '0%, 100%': { opacity: '1', boxShadow: '0 0 12px rgba(255, 92, 138, 0.4)' },
          '50%': { opacity: '.85', boxShadow: '0 0 24px rgba(52, 227, 181, 0.6)' },
        },
        twinkle: {
          '0%, 100%': { opacity: '0.3', transform: 'scale(0.8)' },
          '50%': { opacity: '1', transform: 'scale(1.2)' },
        },
        'bob-slow': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
        'wobble': {
          '0%, 100%': { transform: 'rotate(0deg)' },
          '25%': { transform: 'rotate(-12deg)' },
          '75%': { transform: 'rotate(12deg)' },
        },
        'slide-in-right': {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        'shake': {
          '0%, 100%': { transform: 'translateX(0)' },
          '25%': { transform: 'translateX(-4px)' },
          '50%': { transform: 'translateX(4px)' },
          '75%': { transform: 'translateX(-4px)' },
        },
      },
      boxShadow: {
        'neon': '0 0 12px rgba(255, 92, 138, 0.5), 0 0 24px rgba(52, 227, 181, 0.25)',
        'neon-pink': '0 0 12px rgba(255, 92, 138, 0.6)',
        'neon-cyan': '0 0 12px rgba(52, 227, 181, 0.6)',
      }
    },
  },
  plugins: [],
}
