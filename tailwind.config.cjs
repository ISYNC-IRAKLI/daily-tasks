module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Hanken Grotesk"', '"Noto Sans Georgian"', 'system-ui', 'Segoe UI', 'sans-serif'] },
      colors: { ink: '#111111', mute: '#8a8a8a', line: '#e6e6e6', soft: '#f6f6f6' },
      keyframes: {
        fadeUp: { '0%': { opacity: 0, transform: 'translateY(6px)' }, '100%': { opacity: 1, transform: 'none' } },
        slideIn: { '0%': { transform: 'translateX(24px)', opacity: 0 }, '100%': { transform: 'none', opacity: 1 } },
      },
      animation: { fadeUp: 'fadeUp .25s ease-out both', slideIn: 'slideIn .25s ease-out both' },
    },
  },
}
