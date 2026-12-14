// Alpine Seenlandschaft. Deterministische Silhouetten bleiben beim Neuladen ruhig.
function forest(start, end, ground, height, step) {
  let trees = '';
  for (let x = start; x < end; x += step) {
    const h = height * (0.65 + 0.32 * Math.sin(x * 7) + 0.14 * Math.cos(x * 11));
    trees += `<use href="#fir" transform="translate(${x} ${ground(x).toFixed(1)}) scale(${(h / 40).toFixed(2)})"/>`;
  }
  return trees;
}

export const panorama = `<svg class="panorama" aria-hidden="true" viewBox="0 0 840 184" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="evening" x2="0" y2="1">
      <stop stop-color="var(--zenith)"/><stop offset=".39" stop-color="var(--sky)"/>
      <stop offset=".68" stop-color="var(--sun)"/><stop offset="1" stop-color="var(--sea)"/>
    </linearGradient>
    <radialGradient id="sunlight"><stop stop-color="#fffadf"/><stop offset=".36" stop-color="var(--sun)" stop-opacity=".85"/><stop offset="1" stop-color="var(--sun)" stop-opacity="0"/></radialGradient>
    <linearGradient id="lake" x2=".12" y2="1"><stop stop-color="var(--sky)"/><stop offset=".45" stop-color="var(--tone)"/><stop offset="1" stop-color="var(--ink)"/></linearGradient>
    <linearGradient id="ridge" x2=".9" y2=".25"><stop stop-color="var(--base)"/><stop offset=".68" stop-color="var(--ink)"/><stop offset="1" stop-color="var(--tone)"/></linearGradient>
    <path id="fir" d="M-1 0v-5l-7 1 4-6-3 1 5-9-3 1 4-9-2 1 3-15 3 14-1-1 3 10-3-1 5 9-3-1 4 6-7-1v5Z"/>
    <path id="bird" d="M0 0q5-1 9 3 2-5 8-6-6 3-7 8Z"/>
  </defs>
  <rect width="840" height="184" fill="url(#evening)"/>
  <ellipse cx="588" cy="87" rx="231" ry="115" fill="url(#sunlight)"/>
  <circle cx="588" cy="77" r="31" fill="#fffae4"/>
  <g fill="#fff7eb" opacity=".48">
    <path d="M328 36l59-1 30-3 42 3 70 2-84 1zM474 52l47-3 33 2 21 2zM611 69l46-3 52 3zM683 34l48-2 12-2 52 3z"/>
    <path d="M451 72l61-1 13-2 42 3zM556 84l51-2 35 2zM331 20l102 1-72 1z"/>
  </g>
  <g fill="var(--base)" opacity=".8"><use href="#bird" transform="translate(504 40) rotate(-8) scale(.8)"/><use href="#bird" transform="translate(524 32) scale(.58)"/><use href="#bird" transform="translate(484 29) rotate(12) scale(.54)"/></g>
  <path fill="var(--sky)" opacity=".75" d="M203 98l104-39 60 17 42-9 13 6 18-3 22 17 39-12 44 19 24-5 35 10 54-26 19 5 59-28 108 33v49H203Z"/>
  <path fill="url(#ridge)" d="M0 28L198 9l69 36 22-4 26 15 20-9 16 6 54-26 24 16 11 2 26 21 23 5 36 22 34 8 44 25H0Z"/>
  <path fill="var(--sky)" opacity=".65" d="M347 65l58-38 24 16 11 2 26 21-38-16-3 6-20-17-30 20 9-12zM405 27l-16 30 18-13 12 23 18 2-17-21z"/>
  <path fill="var(--ink)" d="M556 123l61-26 26-18 17 3 29-19 20-7 12-12 12 3 29-19 31 16 15-3 32-19v106Z"/>
  <path fill="var(--tone)" d="M685 67l24-11 12-12 12 3 29-19 31 16-33-8-5 13-10-2-26 21 5-15zM643 79l17 3 29-19-21 22-38 11z"/>
  <path fill="var(--base)" opacity=".48" d="M537 126l42-14 40-6 43-12 60-10 33-15 42-6 43-21v84z"/>
  <path fill="var(--base)" opacity=".56" d="M0 65l281-20 58 11 47 21 38 3 51 24 61 10 23 10H0Z"/>
  <path fill="url(#lake)" d="M0 122h840v62H0z"/>
  <ellipse cx="586" cy="123" rx="127" ry="67" fill="url(#sunlight)" opacity=".72"/>
  <path stroke="#fff9dc" opacity=".8" d="M534 124h107m-82 3h57m-64 4h50m-28 3h40m-50 5h37m-16 4h30m-67 3h42m4 4h11m-34 6h29m-36 9h26m-86-27h28m122 4h33m-69 15h13m-168-28h41m-31 31h52m-7 10h38"/>
  <g fill="var(--base)" opacity=".8">
    <path d="M840 70l-59 31-63 7-44 13-44 7 110 3 100-4Z"/>
    ${forest(679, 840, x => 124 - (x - 679) * .22, 14, 3)}
    <path d="M305 130V75l100 15 82 30 52 11z"/>
    ${forest(347, 500, x => 125 - (500 - x) * .32, 19, 3)}
  </g>
  <g fill="var(--base)">
    <path d="M0 50l263 7 64 19 64 43 47 11 47 13-98 5 92 16 90 20H0ZM840 89l-60 39-46 6-38 9 54 3-97 19-40 19h227Z"/>
    ${forest(280, 450, x => 139 - (450 - x) * .32, 38, 5)}
    ${forest(728, 850, x => 146 - (x - 728) * .23, 45, 5)}
    ${forest(772, 844, x => 158 - (x - 772) * .27, 105, 12)}
    <path d="M637 152h24l-5 4h-15zM648 151v-26h1v26z"/>
  </g>
  <path fill="#fff8e6" d="M647 129v21h-12zM650 135l10 15h-10z"/>
</svg>`;
