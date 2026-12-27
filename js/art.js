// JERK artwork: suits, court-card faces and the Jack mascot, all drawn as inline SVG.
// (Suits are drawn instead of typed because some phones turn ♥ and ♠ into emoji.)
(function () {
  'use strict';
  const INK = '#22252d', RED = '#b5402f', BLUE = '#35588a', YEL = '#e8c36a', PAPER = '#fffdf6';

  const SUIT_PATH = {
    H: '<path d="M12 21.5C5 15.5 2 11.8 2 7.9 2 4.9 4.2 3 6.8 3 9 3 11 4.2 12 6.4 13 4.2 15 3 17.2 3 19.8 3 22 4.9 22 7.9 22 11.8 19 15.5 12 21.5Z"/>',
    D: '<path d="M12 1.5Q15.5 7.5 20.5 12 15.5 16.5 12 22.5 8.5 16.5 3.5 12 8.5 7.5 12 1.5Z"/>',
    S: '<path d="M12 1.5C17 7 21.7 10.3 21.7 14.5c0 2.7-2 4.5-4.4 4.5-1.8 0-3.2-.8-4.2-2.2.2 2.5 1 4.3 2.7 5.7H8.2c1.7-1.4 2.5-3.2 2.7-5.7C9.9 18.2 8.5 19 6.7 19 4.3 19 2.3 17.2 2.3 14.5 2.3 10.3 7 7 12 1.5Z"/>',
    C: '<path d="M12 1.8a4.9 4.9 0 0 1 3.9 7.9 4.9 4.9 0 1 1-2.7 8.3c.2 2 .9 3.4 2.5 4.5H8.3c1.6-1.1 2.3-2.5 2.5-4.5a4.9 4.9 0 1 1-2.7-8.3A4.9 4.9 0 0 1 12 1.8Z"/>',
  };
  const suit = (s, cls) => `<svg class="suit-svg ${cls || ''}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${SUIT_PATH[s]}</svg>`;

  // Small heads for the J, Q and K cards. `c` is the suit colour.
  function court(rank, c) {
    const line = `stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"`;
    const hair = rank === 'Q'
      ? `<path d="M9 17C4 26 6 36 9 42H35C38 36 40 26 35 17Z" fill="${YEL}" ${line}/>`
      : `<path d="M10 17C5 22 6 29 9 32H35C38 29 39 22 34 17Z" fill="${rank === 'K' ? PAPER : INK}" ${line}/>`;
    const beard = rank === 'K' ? `<path d="M12.5 25C12 36 17 42 22 42S32 36 31.5 25C28 29 25 27.5 22 27.5S16 29 12.5 25Z" fill="${PAPER}" ${line}/>` : '';
    const hat = rank === 'J'
      ? `<path d="M8 17C3 8 15 3 25 4 36 5 40 11 36 17Z" fill="${c}" ${line}/><path d="M8.5 14.5H35.5V18.5H8.5Z" fill="${YEL}" ${line}/>`
      : `<path d="M9 18 7 5 15 10 22 2.5 29 10 37 5 35 18Z" fill="${rank === 'K' ? c : YEL}" ${line}/><path d="M9.5 14.5H34.5V18.5H9.5Z" fill="${rank === 'K' ? YEL : c}" ${line}/>`;
    const mouth = rank === 'J' ? 'M17.5 32.5Q23 34 27 30.5' : rank === 'Q' ? 'M19.5 32Q22 34 24.5 32' : 'M19 32.5H25';
    return `<svg class="court" viewBox="0 0 44 46" fill="none" aria-hidden="true">${hair}
      <path d="M12 18H32V28C32 35 27 39 22 39S12 35 12 28Z" fill="${PAPER}" ${line}/>${beard}
      <circle cx="18" cy="24" r="1.7" fill="${INK}"/><circle cx="27.5" cy="24" r="1.7" fill="${INK}"/>
      <path d="M22 24V28.5H24" ${line}/><path d="${mouth}" ${line}/>${hat}</svg>`;
  }

  // The Jack himself: side-eye, smirk, and an ace tucked in his hatband.
  function jack(cls) {
    const o = `stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"`;
    const mini = (x, y, rot, s, col) => `<g transform="translate(${x} ${y}) rotate(${rot})">
      <rect x="-27" y="-39" width="54" height="78" rx="7" fill="${PAPER}" ${o}/>
      <g transform="translate(-15 -16) scale(1.250)" fill="${col}">${SUIT_PATH[s]}</g></g>`;
    const back = (x, y, rot) => `<g transform="translate(${x} ${y}) rotate(${rot})">
      <rect x="-29" y="-42" width="58" height="84" rx="7" fill="${PAPER}" ${o}/>
      <rect x="-21" y="-34" width="42" height="68" rx="3" fill="${BLUE}"/>
      <path d="M0-26 13 0 0 26-13 0Z" fill="${YEL}"/></g>`;
    const curl = (x, flip) => `<g transform="translate(${x} 0) scale(${flip} 1)">
      <path d="M0 112C-34 122-44 168-30 198-20 220 14 218 16 196 17 182 2 178-3 188" fill="${INK}" ${o}/>
      <path d="M-17 142C-25 160-24 180-16 194" stroke="${BLUE}" stroke-width="5" stroke-linecap="round"/></g>`;
    return `<svg class="jack ${cls || ''}" viewBox="0 -22 400 352" fill="none" aria-hidden="true">
      <path d="M28 340C30 268 92 236 200 236S370 268 372 340Z" fill="${RED}" ${o}/>
      <path d="M150 236 168 340H232L250 236Z" fill="${YEL}" ${o}/>
      <path d="M200 262 214 284 200 306 186 284ZM200 314 214 336H186Z" fill="${BLUE}"/>
      <path d="M62 340C66 306 80 284 104 270M338 340C334 306 320 284 296 270" ${o}/>
      ${curl(132, 1)}${curl(268, -1)}
      <path d="M128 232c-4-18 14-24 24-16 6-12 22-12 28 0 8-10 32-10 40 0 6-12 22-12 28 0 10-8 28-2 24 16 4 18-14 26-26 18-8 12-24 10-30 0-8 10-24 10-32 0-6 10-22 12-30 0-12 8-30 0-26-18Z" fill="${PAPER}" ${o}/>
      <path d="M134 112H266V164C266 206 234 232 200 232S134 206 134 164Z" fill="${PAPER}" ${o}/>
      <path d="M240 114H264V164C264 202 238 226 210 230 236 206 246 170 240 114Z" fill="#ffd9c4"/>
      <path d="M134 112H266V164C266 206 234 232 200 232S134 206 134 164Z" ${o}/>
      <path d="M150 149C156 139 180 139 186 149 182 162 154 162 150 149ZM214 149C220 139 244 139 250 149 246 162 218 162 214 149Z" fill="#fff" ${o}/>
      <circle cx="177" cy="150" r="7" fill="${INK}"/><circle cx="241" cy="150" r="7" fill="${INK}"/>
      <path d="M148 147H188M212 147H252" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <path d="M148 134 184 137M212 128C222 118 240 116 252 124" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M200 152C198 168 192 176 196 182H208" ${o}/>
      <path d="M202 192C188 184 172 200 160 188 158 200 184 208 202 198 220 208 246 198 244 180 232 196 216 184 202 192Z" fill="${INK}"/>
      <path d="M184 212C200 218 222 214 232 202M230 197 238 204" ${o}/>
      ${mini(304, 34, 24, 'S', INK)}
      <path d="M112 100C74 52 126 14 196 16 276 18 330 56 288 100Z" fill="${BLUE}" ${o}/>
      <path d="M146 46C164 34 184 31 204 32" stroke="${PAPER}" stroke-width="7" stroke-linecap="round" opacity=".55"/>
      <path d="M116 92C170 80 232 80 284 92L280 120C230 108 172 108 120 120Z" fill="${YEL}" ${o}/>
      <path d="M126 88C92 82 58 58 52 8 82 12 124 36 138 84Z" fill="${RED}" ${o}/>
      <path d="M68 26C84 50 106 70 128 84" ${o}/>
      ${back(292, 262, -26)}${back(318, 262, -4)}${back(342, 272, 18)}
      <path d="M276 314C272 296 286 288 298 292 304 284 318 284 324 291 336 286 350 292 350 304 356 318 344 334 330 340H292C282 336 276 326 276 314Z" fill="${PAPER}" ${o}/>
      <path d="M298 292C296 300 297 306 300 310M324 291C322 299 323 305 326 309" ${o}/>
    </svg>`;
  }

  window.JerkArt = { suit, court, jack };
})();
