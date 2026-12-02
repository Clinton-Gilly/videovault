/** Tailwind config for the in-page overlay (rendered inside a Shadow DOM). */
/** Preflight is disabled so we never touch the host page; rem units are converted to px at build time. */
module.exports = {
  content: ['./src/content/**/*.ts'],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        vcyan: '#22d3ee',
        vviolet: '#8b5cf6',
        vcoral: '#fb7185',
        vamber: '#fbbf24',
      },
    },
  },
};
