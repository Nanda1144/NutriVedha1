/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // ── NutriVedha Admin-Aligned Shared Design Tokens ─────────────────
        forest: {
          DEFAULT: '#174D3A',
          hover: '#123F2F',
          dark: '#0F3527',
          deep: '#0A241B',
          light: '#286B50',
        },
        teal: {
          DEFAULT: '#286B50',
          hover: '#1F553F',
          light: '#3A7D60',
          soft: '#E7EFE8',
        },
        mint: {
          DEFAULT: '#75A987',
          light: '#93BE9F',
          soft: '#E9F1EA',
        },
        surface: {
          base: '#F0F3EC',
          card: '#FFFFFF',
          highlight: '#E7EFE8',
          hover: '#E7EFE8',
          border: '#E4E8DF',
        },
        ink: {
          DEFAULT: '#202820',
          muted: '#566157',
        },
        state: {
          success: '#2E7D5B',
          warning: '#C98A2E',
          error: '#C0554F',
        },
        chart: {
          forest: '#174D3A',
          teal: '#286B50',
          mint: '#75A987',
          blue: '#3A8299',
          orange: '#C98A2E',
        },

        // Legacy compatibility mappings (aligned to Admin palette)
        ivory: '#F7F5ED',
        cream: '#E7EFE8',
        'soft-beige': '#E4E8DF',
        sand: '#D8D3C2',
        sage: '#75A987',
        olive: '#286B50',
        'warm-brown': '#566157',
        charcoal: '#202820',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        serif: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.25rem' }],
        sm: ['0.9375rem', { lineHeight: '1.5rem' }],
        base: ['1.0625rem', { lineHeight: '1.65rem' }],
        lg: ['1.1875rem', { lineHeight: '1.8rem' }],
        xl: ['1.3125rem', { lineHeight: '1.9rem' }],
        '2xl': ['1.5625rem', { lineHeight: '2.1rem' }],
        '3xl': ['1.9375rem', { lineHeight: '2.4rem' }],
        '4xl': ['2.3125rem', { lineHeight: '2.7rem' }],
      },
      borderRadius: {
        none: '0px',
        xs: '4px',
        sm: '6px',
        DEFAULT: '8px',
        md: '8px',
        lg: '12px',
        xl: '12px',
        '2xl': '16px',
        '3xl': '20px',
        card: '12px',
      },
      boxShadow: {
        'earth-sm': '0 1px 3px rgba(32, 40, 32, 0.05)',
        'earth-md': '0 6px 16px rgba(23, 77, 58, 0.07)',
        'earth-lg': '0 12px 32px rgba(23, 77, 58, 0.10)',
      },
    },
  },
  plugins: [],
};
