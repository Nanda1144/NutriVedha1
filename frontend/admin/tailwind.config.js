/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // ── NutriVedha shared healthcare palette ───────────────────────────
        forest: {
          DEFAULT: '#174D3A', // Primary deep green
          hover: '#123F2F',
          dark: '#0F3527',
          light: '#286B50',
        },
        teal: {
          DEFAULT: '#286B50', // Secondary green
          hover: '#1F553F',
          light: '#3A7D60',
          soft: '#E7EFE8',
        },
        mint: {
          DEFAULT: '#75A987', // Accent sage
          light: '#93BE9F',
          soft: '#E9F1EA',
        },

        surface: {
          base: '#F0F3EC',      // Page background (soft surface)
          card: '#FFFFFF',      // Card background
          highlight: '#E7EFE8', // Highlight background
          hover: '#E7EFE8',     // Hover background
          border: '#E4E8DF',    // Hairline border
        },
        ink: {
          DEFAULT: '#202820',   // Primary text
          muted: '#566157',     // Secondary text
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

        // Legacy compatibility mappings (old admin class names resolve to the
        // new palette so existing screens retheme automatically).
        ivory: '#F7F5ED',
        cream: '#F7F5ED',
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
}
