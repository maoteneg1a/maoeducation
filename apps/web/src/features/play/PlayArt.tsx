import type { Game } from './display'

export function ControllerArt() {
  return (
    <svg className="controller" aria-hidden="true" viewBox="0 0 310 170" fill="none">
      <defs>
        <linearGradient id="pad-face" x1="0" y1="0" x2=".4" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#a8c7ff" />
        </linearGradient>
        <linearGradient id="pad-side" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#92b8ff" />
          <stop offset="1" stopColor="#5072df" />
        </linearGradient>
        <path
          id="pad"
          d="M75 53Q84 22 119 33L138 39H184L203 33Q232 25 243 59L260 115C269 152 235 159 217 137L193 109H125L99 137C77 161 47 143 56 112Z"
        />
        <path id="spark" d="M0 -13Q1 -1 10 0Q1 1 0 13Q-1 1 -10 0Q-1 -1 0 -13" />
      </defs>
      <ellipse cx="156" cy="143" rx="97" ry="11" fill="#00207f" opacity=".25" />
      <g transform="rotate(-12 155 85)">
        <rect x="90" y="24" width="40" height="24" rx="11" fill="#192e74" />
        <rect x="190" y="24" width="40" height="24" rx="11" fill="#192e74" />
        <use href="#pad" y="9" fill="url(#pad-side)" stroke="#14369a" strokeWidth="3" />
        <use href="#pad" fill="url(#pad-face)" stroke="#fff" strokeWidth="3" />
        <circle cx="106" cy="69" r="26" fill="#8ba9ee" />
        <circle cx="106" cy="67" r="25" fill="#dbe9ff" />
        <path
          d="M99 49H113V60H124V74H113V85H99V74H88V60H99Z"
          stroke="#142560"
          strokeWidth="3"
          strokeLinejoin="round"
          fill="#314b95"
        />
        <rect x="144" y="55" width="30" height="8" rx="4" fill="#849eda" />
        <rect x="148" y="56" width="22" height="4" rx="2" fill="#1cecac" />
        {[
          ['#ffb726', 214, 49],
          ['#fd5579', 231, 66],
          ['#13ca98', 214, 83],
          ['#4582ff', 197, 66],
        ].map(([color, x, y]) => (
          <g key={x + ':' + y} transform={'translate(' + x + ' ' + y + ')'}>
            <circle cy="2" r="9" fill="#3e5396" />
            <circle r="8" fill={String(color)} />
            <path d="M-4 -3Q-2 -6 1 -5" stroke="#fff" opacity=".8" strokeWidth="2" strokeLinecap="round" />
          </g>
        ))}
        {[137, 180].map((x) => (
          <g key={x}>
            <circle cx={x} cy="97" r="16" fill="#8aa7eb" />
            <circle cx={x} cy="95" r="13" fill="#142862" />
            <circle cx={x} cy="92" r="11" fill="#38529c" />
          </g>
        ))}
      </g>
      <use href="#spark" x="43" y="58" fill="#ffe169" />
      <use href="#spark" x="271" y="98" fill="#64ffce" />
      <use href="#spark" x="173" y="12" fill="#fff" />
      <path d="M63 16l8 12M277 39l11 -7M22 108l14 -3M211 148l7 9" stroke="#88ffca" strokeWidth="6" />
      <circle cx="122" cy="150" r="5" fill="#ffce43" />
      <circle cx="251" cy="16" r="4" fill="#ff9baf" />
    </svg>
  )
}

export function GameArt({ game }: { game: Game }) {
  return (
    <svg className="game-art" viewBox="0 0 120 88" aria-hidden="true">
      <ellipse cx="60" cy="76" rx="48" ry="7" fill="#0b185d" opacity=".27" />
      {game === 'race' ? (
        <g transform="rotate(-8 60 50)">
          <path d="M3 29H47M13 40H35M5 55H30" stroke="#8ceaff" strokeWidth="4" strokeLinecap="round" />
          <path fill="#ffad15" d="M14 24H43V32H31V49H19V32H14Z" />
          <path
            d="M17 49L49 43L60 26H76L86 46L107 51L115 66H12Z"
            fill="#ffca37"
            stroke="#bc5d17"
            strokeWidth="2"
          />
          <path d="M56 43L63 30H74L81 44Z" fill="#153273" />
          <path d="M15 55L79 55L91 64H14Z" fill="#fe6440" />
          <path d="M56 51H71L64 62H49Z" fill="#fff" />
          {[34, 91].map((x) => (
            <g key={x}>
              <circle cx={x} cy="64" r="15" fill="#111e49" />
              <circle cx={x} cy="64" r="9" fill="#6578aa" />
              <circle cx={x} cy="64" r="5" fill="#dfeaff" />
            </g>
          ))}
        </g>
      ) : game === 'boxes' ? (
        <g transform="rotate(8 60 40)">
          <path
            d="M60 30C1 14 53 -11 60 30C76 -12 111 19 60 30Z"
            fill="none"
            stroke="#ffcf3d"
            strokeWidth="7"
          />
          <rect x="26" y="33" width="68" height="44" rx="6" fill="#ff6375" />
          <path d="M75 33H94V71Q94 77 88 77H75Z" fill="#d42d68" />
          <rect x="21" y="26" width="78" height="15" rx="4" fill="#ffa1a7" />
          <path d="M51 26H68V77H51Z" fill="#ffdb49" />
          <circle cx="59" cy="52" r="16" fill="#fff4c5" />
          <text x="59" y="61" textAnchor="middle" fontSize="26" fontWeight="900" fill="#b93d65">
            ?
          </text>
        </g>
      ) : (
        <g transform="rotate(-10 60 42)">
          {['#ff646c', '#3780ff', '#ffbc28', '#26ca91'].map((color, i) => (
            <g
              key={color}
              transform={'translate(' + (24 + 38 * (i % 2)) + ' ' + (6 + 37 * Math.floor(i / 2)) + ')'}
            >
              <rect y="4" width="33" height="32" rx="7" fill="#044d69" />
              <rect width="33" height="32" rx="7" fill={color} stroke="white" strokeWidth="2" />
              <text x="16" y="23" fill="#fff" textAnchor="middle" fontWeight="900" fontSize="20">
                {'ABCD'[i]}
              </text>
            </g>
          ))}
        </g>
      )}
    </svg>
  )
}
