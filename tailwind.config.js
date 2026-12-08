/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Fredoka"', '"Baloo 2"', 'system-ui', 'sans-serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        floatSlow: {
          '0%, 100%': { transform: 'translateY(0px) rotate(0deg)' },
          '50%': { transform: 'translateY(-10px) rotate(6deg)' },
        },
        popGift: {
          '0%': { transform: 'scale(0.2) translateY(20px)', opacity: '0' },
          '25%': { transform: 'scale(1.35) translateY(-12px)', opacity: '1' },
          '50%': { transform: 'scale(1.05) translateY(-20px)', opacity: '1' },
          '80%': { transform: 'scale(1.15) translateY(-30px)', opacity: '0.95' },
          '100%': { transform: 'scale(0.75) translateY(-48px)', opacity: '0' },
        },
        hopStep: {
          '0%': { transform: 'translate(-50%, -50%) scale(1)' },
          '50%': { transform: 'translate(-50%, -74%) scale(1.22)' },
          '100%': { transform: 'translate(-50%, -50%) scale(1)' },
        },
        diceRoll: {
          '0%': { transform: 'rotate(0deg) scale(1)' },
          '25%': { transform: 'rotate(95deg) scale(1.16)' },
          '50%': { transform: 'rotate(200deg) scale(0.95)' },
          '75%': { transform: 'rotate(300deg) scale(1.14)' },
          '100%': { transform: 'rotate(360deg) scale(1)' },
        },
      },
      animation: {
        'float-slow': 'floatSlow 4s ease-in-out infinite',
        'pop-gift': 'popGift 2.1s cubic-bezier(0.22, 1, 0.36, 1) forwards',
        'hop-step': 'hopStep 0.14s ease-out',
        'dice-roll': 'diceRoll 0.42s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
