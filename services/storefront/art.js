// Product illustrations, keyed by product id. Drawn on a 200 x 160 canvas.
const K = '#17181c', W = '#ffffff', Y = '#ffd21f', G = '#aeb4bf', D = '#3a3d45', R = '#e4502b', B = '#2f6bed';

const ART = {
  1: `<path d="M52 98V82a48 48 0 0 1 96 0v16" fill="none" stroke="${K}" stroke-width="11"/>
      <rect x="40" y="84" width="28" height="48" rx="13" fill="${R}"/><rect x="132" y="84" width="28" height="48" rx="13" fill="${R}"/>
      <rect x="60" y="88" width="10" height="40" rx="5" fill="${K}"/><rect x="130" y="88" width="10" height="40" rx="5" fill="${K}"/>`,
  2: `<rect x="34" y="50" width="132" height="66" rx="33" fill="${B}"/><circle cx="72" cy="83" r="21" fill="${K}"/><circle cx="72" cy="83" r="8" fill="${G}"/>
      <circle cx="128" cy="83" r="21" fill="${K}"/><circle cx="128" cy="83" r="8" fill="${G}"/><rect x="82" y="40" width="36" height="12" rx="6" fill="${K}"/>`,
  3: `<rect x="80" y="24" width="40" height="70" rx="20" fill="${G}"/><path d="M80 48h40M80 60h40M80 72h40" stroke="${K}" stroke-width="3"/>
      <path d="M68 68v8a32 32 0 0 0 64 0v-8M100 108v22" fill="none" stroke="${K}" stroke-width="7" stroke-linecap="round"/><rect x="66" y="128" width="68" height="10" rx="5" fill="${K}"/>`,
  4: `<rect x="22" y="52" width="156" height="64" rx="9" fill="${K}"/>${[0, 1, 2].map((r) => Array.from({ length: 9 }, (_, c) =>
        r === 2 && c > 1 && c < 7 ? (c === 2 ? `<rect x="64" y="94" width="72" height="13" rx="3" fill="${W}"/>` : '')
          : `<rect x="${32 + c * 15.4}" y="${60 + r * 17}" width="12.5" height="13" rx="3" fill="${r === 0 && c === 0 ? R : r === 1 && c === 8 ? Y : W}"/>`).join('')).join('')}`,
  5: `<path d="M66 128c-6-38 0-88 42-90 28-1 32 32 30 58-1 20-6 32-22 32z" fill="${D}"/><path d="M108 38c-10 22-10 40-4 58" fill="none" stroke="${W}" stroke-width="3"/>
      <rect x="112" y="54" width="9" height="22" rx="4.5" fill="${Y}"/><path d="M58 128h84" stroke="${K}" stroke-width="8" stroke-linecap="round"/>`,
  6: `<rect x="28" y="22" width="144" height="88" rx="7" fill="${K}"/><rect x="35" y="29" width="130" height="74" rx="3" fill="${B}"/>
      <path d="m35 88 34-30 26 22 24-18 46 41H35z" fill="${K}" opacity=".45"/><circle cx="138" cy="48" r="9" fill="${Y}"/><path d="M92 110h16v18H92z" fill="${G}"/><rect x="66" y="126" width="68" height="9" rx="4" fill="${K}"/>`,
  7: `<rect x="50" y="24" width="100" height="30" rx="7" fill="${R}"/><circle cx="68" cy="39" r="5" fill="${W}"/><circle cx="84" cy="39" r="5" fill="${Y}"/>
      <rect x="112" y="54" width="38" height="68" fill="${R}"/><rect x="42" y="120" width="116" height="14" rx="5" fill="${K}"/><path d="M66 54h34v10H66z" fill="${K}"/><path d="M58 64h30" stroke="${K}" stroke-width="7" stroke-linecap="round"/>
      <path d="M83 70v14" stroke="#6b3f22" stroke-width="4"/><path d="M68 88h30v16a14 14 0 0 1-14 14h-2a14 14 0 0 1-14-14z" fill="${W}"/><path d="M98 93h5a6 6 0 0 1 0 13h-6" fill="none" stroke="${W}" stroke-width="4"/>`,
  8: `<rect x="54" y="24" width="92" height="112" rx="26" fill="${K}"/><rect x="66" y="78" width="68" height="44" rx="10" fill="${D}"/><rect x="88" y="90" width="24" height="24" rx="6" fill="${G}"/>
      <circle cx="100" cy="51" r="15" fill="${W}"/><path d="M100 51V41" stroke="${R}" stroke-width="4" stroke-linecap="round"/>`,
  9: `<g transform="rotate(-24 100 80)"><path d="M22 66h104v28H64C44 94 28 84 22 66z" fill="${G}"/><path d="M22 66h104v7H26z" fill="${W}"/><rect x="126" y="64" width="56" height="21" rx="7" fill="${K}"/>
      <circle cx="140" cy="74.5" r="3" fill="${G}"/><circle cx="154" cy="74.5" r="3" fill="${G}"/><circle cx="168" cy="74.5" r="3" fill="${G}"/></g>`,
  10: `<path d="M86 28a14 14 0 0 1 28 0" fill="none" stroke="${K}" stroke-width="7"/><path d="M58 62a36 36 0 0 1 84 0v64a10 10 0 0 1-10 10H68a10 10 0 0 1-10-10z" fill="${B}"/>
      <rect x="42" y="84" width="18" height="38" rx="7" fill="${K}"/><rect x="140" y="84" width="18" height="38" rx="7" fill="${K}"/><rect x="70" y="86" width="60" height="38" rx="8" fill="${K}"/><path d="M78 98h44" stroke="${Y}" stroke-width="4"/><path d="M60 66h80" stroke="${K}" stroke-width="5"/>`,
  11: `<path d="M72 46a28 24 0 0 1 56 0" fill="none" stroke="${K}" stroke-width="5"/><path d="M76 44h48l6 14H70z" fill="${K}"/><rect x="74" y="58" width="52" height="54" fill="${Y}"/>
      <path d="M88 58v54M112 58v54" stroke="${K}" stroke-width="4"/><path d="M100 72c8 10 9 15 9 19a9 9 0 0 1-18 0c0-4 1-9 9-19z" fill="${R}"/><rect x="64" y="112" width="72" height="20" rx="6" fill="${K}"/>`,
  12: `<path d="M84 46V22h32v24" fill="none" stroke="${K}" stroke-width="6"/><rect x="58" y="44" width="84" height="84" rx="12" fill="${R}"/><path d="M76 56v60M92 56v60M108 56v60M124 56v60" stroke="${K}" stroke-width="3" opacity=".35"/>
      <circle cx="72" cy="134" r="7" fill="${K}"/><circle cx="128" cy="134" r="7" fill="${K}"/>`,
};
const BOX = `<path d="m100 30 54 26v52l-54 26-54-26V56z" fill="${G}"/><path d="m46 56 54 26 54-26M100 82v52" fill="none" stroke="${K}" stroke-width="4"/>`;

// The markup above is fixed, so it is safe to insert as HTML.
function art(id) {
  const box = document.createElement('div');
  box.className = 'art';
  box.innerHTML = `<svg viewBox="0 0 200 160" aria-hidden="true" stroke-linejoin="round">${ART[id] ?? BOX}</svg>`;
  return box;
}
