/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './templates/**/*.twig',
    './assets/**/*.js',
  ],
  theme: {
    extend: {
      colors: {
        navy:   '#002a43',
        'navy-blue': '#003c5f',
        accent: '#0077cc',
      },
      fontFamily: {
        sans: ['Sora', 'Avenir Next', 'Avenir', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
