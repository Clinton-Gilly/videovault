/** Tailwind config for the extension popup. */
module.exports = {
  content: ['./src/popup/**/*.{html,ts}'],
  theme: {
    extend: {
      colors: {
        vcyan: '#22d3ee',
        vviolet: '#8b5cf6',
        vcoral: '#fb7185',
        vamber: '#fbbf24',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
};
