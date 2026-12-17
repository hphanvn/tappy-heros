/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Soft structuralism: cool stone canvas + mint accent.
        // Values come from CSS variables so day/night can swap without class rewrites.
        mythic: {
          black: 'var(--mythic-black)',
          obsidian: 'var(--mythic-obsidian)',
          slate: 'var(--mythic-slate)',
          surface: 'var(--mythic-surface)',
          border: 'var(--mythic-border)',
          muted: 'var(--mythic-muted)',
          gold: 'var(--mythic-gold)',
          emerald: 'var(--mythic-emerald)',
          cyan: 'var(--mythic-cyan)',
          crimson: 'var(--mythic-crimson)',
          purple: 'var(--mythic-purple)',
        },
        cream: {
          DEFAULT: 'var(--cream)',
          bg: 'var(--cream)',
          card: 'var(--cream-card)',
          mint: 'var(--cream-mint)',
          peach: 'var(--cream-peach)',
          butter: 'var(--cream-butter)',
          sky: 'var(--cream-sky)',
          lavender: 'var(--cream-lavender)',
          ink: 'var(--cream-ink)',
          inkSoft: 'var(--cream-ink-soft)',
          border: 'var(--cream-border)',
        },
        vibrant: {
          coral: 'var(--vibrant-coral)',
          mint: 'var(--vibrant-mint)',
          sun: 'var(--vibrant-sun)',
          sky: 'var(--vibrant-sky)',
          grape: 'var(--vibrant-grape)',
        }
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      // iOS-aligned readable scale — never ship UI below ~13px (footnote).
      // Body ≈ 17px like UIFontTextStyleBody.
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.15rem', letterSpacing: '-0.006em' }], // 13
        sm: ['0.9375rem', { lineHeight: '1.35rem', letterSpacing: '-0.008em' }], // 15
        base: ['1.0625rem', { lineHeight: '1.45rem', letterSpacing: '-0.014em' }], // 17
        lg: ['1.25rem', { lineHeight: '1.5rem', letterSpacing: '-0.02em' }], // 20
        xl: ['1.375rem', { lineHeight: '1.65rem', letterSpacing: '-0.022em' }], // 22
        '2xl': ['1.75rem', { lineHeight: '2.05rem', letterSpacing: '-0.03em' }], // 28
        '3xl': ['2.125rem', { lineHeight: '2.4rem', letterSpacing: '-0.035em' }], // 34
        '4xl': ['2.25rem', { lineHeight: '2.5rem', letterSpacing: '-0.04em' }],
      },
      borderRadius: {
        squircle: '1.75rem',
        '4xl': '2rem',
      },
      transitionTimingFunction: {
        soft: 'cubic-bezier(0.32, 0.72, 0, 1)',
        spring: 'cubic-bezier(0.34, 1.4, 0.64, 1)',
      },
      boxShadow: {
        forge: 'var(--forge-shadow)',
        'forge-lift': 'var(--forge-shadow-lift)',
      },
      screens: {
        xs: '375px',
      }
    },
  },
  plugins: [],
}
