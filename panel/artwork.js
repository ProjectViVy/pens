'use strict'

// A single set of vector masters is shared by the launchers, dock, search and switcher.
const artwork = (() => {
  const paths = {
    layout:'M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Zm10 3.5h7m-3.5-3.5v7',
    plus:'M4 12h16M12 4v16', resize:'M5 19 19 5M5 11v8h8M11 5h8v8', minus:'M5 12h14',
    palette: 'M12 2a10 10 0 1 0 0 20c4 0-2-7 4-7h2c6 0 5-13-6-13ZM7 10h.3M11 6.8h.3M16 8h.3M7 15h.3',
    search: 'M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0',
    switch: 'M15 17H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2ZM9 7h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z',
    moon: 'M21.8 14A10.1 10.1 0 0 1 10 2.2 10.1 10.1 0 1 0 21.8 14Z',
    play: 'M6 4q0-2 2-1l13 8q1.5 1 0 2L8 21q-2 1-2-1Z',
    pause: 'M5 4h5v16H5zM14 4h5v16h-5z',
    note: 'M4 4q0-2 2-2h8l6 6v12q0 2-2 2H6q-2 0-2-2zM14 2v6h6M8 12h8M8 16h7',
    pen: 'M14.8 4.5l4.7 4.7L7.7 21l-5.8 1.1L3 16.3zM16 3.3l1.6-1.6q1-1 2 0l2.7 2.7q1 1 0 2L20.7 8Z',
    photo: 'M3 5h18v15H3zM3 16l5-5 5 5 3-3 5 5M16 9h.1',
    close: 'M6 6l12 12M6 18L18 6', back: 'M15 4l-8 8 8 8', next: 'M9 4l8 8-8 8',
  }
  function symbol(id) {
    const solid = ['moon','play','pause','pen'].includes(id)
    return `<svg aria-hidden="true" viewBox="0 0 24 24" class="symbol" fill="${solid ? 'currentColor' : 'none'}"
      stroke="currentColor" stroke-width="${solid ? 0.4 : 2}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[id]}"/></svg>`
  }
  const copies = (n, draw) => Array.from({length:n}, (_,i) => draw(i)).join('')
  const icons = {
    'buddy-brain': `<g shape-rendering="crispEdges">
      <path fill="#12433b" d="M45 32V18h-9V9h13v9h5v6h5v-9h14v9h-7v5H54v6zM22 32h56v6h6v10h6v21h-6v7h-7v6H23v-6h-7v-7h-6V48h6V38h6Z"/>
      <path fill="#cdfe77" d="M37 10h11v8H37zM59 16h13v7H59z"/>
      <path fill="#fff5cf" d="M23 38h54v6h2v26h-6v6H27v-6h-6V44h2z"/>
      <path fill="#10443f" d="M32 46h36v4h5v14h-5v4H32v-4h-5V50h5z"/>
      <path fill="#8bffcd" d="M35 51h7v10h-7zm23 0h7v10h-7z"/>
      <path fill="#ffb753" d="M13 51h6v14h-6zm68 0h6v14h-6z"/>
    </g>`,
    cloudhop: `<g shape-rendering="crispEdges">
      <path fill="#fffdec" d="M0 47h8v-6h12v6h6v8H0zm80 8h6v-8h14v15H80z"/>
      <path fill="#ffcc32" stroke="#fff7b5" stroke-width="3" d="M78 13v7h7v7h-7v7h-7v-7h-7v-7h7v-7Z"/>
      <path fill="#203151" d="M25 13h15v5h5v20h5V18h5v-5h10v5h5v25h5v5h5v20h-5v5h-5v10h5v17H25V83h5V73h-5v-5h-5V48h5v-5h5V33h-5Z"/>
      <path fill="#fffdeb" d="M30 18h10v25h15V23h5v-5h5v25h-5v5h10v5h5v10h-5v5H30v-5h-5V53h5v-5h5V33h-5Zm5 65h30v5h5v12H30V88h5Z"/>
      <path fill="#ff9c9d" d="M35 23h5v15h-5zm20 5h5v10h-5zM35 58h10v5H35zm30 0h5v5h-5z"/>
      <path fill="#203151" d="M45 53h5v10h-5zm15 0h5v10h-5zM55 63h5v5h-5z"/>
      <path fill="#fa394c" d="M30 73h40v5h-5v5H35v5H20v5H5V83h10v-5h15Z"/>
      <path fill="#ff8452" d="M35 73h30v5H35z"/>
    </g>`,
    accounts: `<g transform="rotate(-43 50 50)" stroke="white" stroke-linecap="round" stroke-width="8" fill="none">
      <path d="M43 64a15.5 15.5 0 0 1-7 1.5H24a15.5 15.5 0 1 1 0-31h12a15.5 15.5 0 0 1 14 9M57 36a15.5 15.5 0 0 1 7-1.5h12a15.5 15.5 0 1 1 0 31H64a15.5 15.5 0 0 1-14-9M35 50h30"/></g>`,
    skills: `<g stroke-linejoin="round" stroke-linecap="round">
      <path d="M15 62L50 79 85 62M15 48L50 65 85 48" fill="none" stroke="white" stroke-width="6" opacity=".86"/>
      <path d="M13 33Q12 31 16 29L47 14Q50 12 53 14L85 29Q89 31 85 34L53 50Q50 52 47 50Z" fill="white"/>
      <path d="M70 49Q71 62 83 63Q71 65 70 77Q68 65 57 63Q68 62 70 49Z" fill="#ffe491" stroke="#7650d9" stroke-width="3"/>
      </g>`,
    digitalhuman: `<g fill="url(#paint-porcelain)"><path d="M29 34l-5-15m47 15 5-15" stroke="#eff2ff" stroke-width="4"/>
      <circle cx="24" cy="17" r="4.8"/><circle cx="76" cy="17" r="4.8"/>
      <rect x="10" y="48" width="80" height="24" rx="9"/>
      <path d="M14 58Q14 28 50 28T86 58Q86 84 50 84T14 58" stroke="#efefff" stroke-width=".7"/>
      <rect x="22" y="42" width="56" height="34" rx="16" fill="url(#paint-visor)" stroke="#fff"/>
      <g fill="#11edff" stroke="#75ffff" stroke-width=".7"><rect x="34" y="52" width="7" height="13" rx="3.5"/><rect x="59" y="52" width="7" height="13" rx="3.5"/></g></g>`,
    vidol: `<path fill="url(#paint-porcelain)" d="M13 33Q29 27 37 41L52 68Q71 23 81 32L59 74Q53 83 45 75L24 40Q20 34 13 33"/>
      <path fill="white" d="M76 11Q77 22 88 23Q77 24 76 35Q75 24 64 23Q75 22 76 11"/>`,
    notes: `<path d="M0 0h100v27H0" fill="url(#paint-gold)"/><path d="M18 46h64M18 61h64M18 76h64" stroke="#c8cbd6" stroke-width="3"/>`,
    calendar: `<path d="M0 0h100v31H0" fill="url(#paint-red)"/><path d="M28 2v14M72 2v14" stroke="url(#paint-metal)" stroke-width="6" stroke-linecap="round"/>`,
    photos: copies(8, i=>`<ellipse transform="rotate(${i*45} 50 50)" cx="50" cy="27" rx="14" ry="19" fill="${['#ff9d1a','#f9d506','#7ccd36','#00c0af','#2d9bfc','#8467f8','#da3ec3','#ff4861'][i]}" fill-opacity=".87" style="mix-blend-mode:multiply"/>`),
    reminders: copies(3,i=>`<circle cx="22" cy="${27+i*23}" r="7.5" fill="${['#0a9aff','#ff8726','#9c64ed'][i]}" stroke="white" stroke-width="1.5"/><path d="M40 ${27+i*23}h42" stroke="#bbc2cd" stroke-width="4" stroke-linecap="round"/>`),
    focus: `<path fill="url(#paint-porcelain)" d="M77 59A30 30 0 0 1 43 18 32 32 0 1 0 77 59"/>`,
    clock: copies(60,i=>`<path transform="rotate(${i*6} 50 50)" stroke="white" opacity="${i%5?.45:1}" stroke-width="${i%5?.6:2}" d="M50 8v${i%5?2:6}"/>`)+
      `<g stroke="white" stroke-width="3.5" stroke-linecap="round"><path class="hand hours" d="M50 50V27"/><path class="hand minutes" d="M50 50V18"/><path class="hand seconds" stroke="#ff9800" stroke-width="1.5" d="M50 56V12"/></g><circle cx="50" cy="50" r="3" fill="orange"/>`,
  }
  const colors = {
    porcelain:['#fff','#f5f6ff','#bac7ef'], visor:['#29285d','#041333','#1261a3'],
    metal:['#606678','#fff','#9399ab'], gold:['#ffe751','#ffb708'], red:['#ff8e93','#ff293a'],
  }
  const gradients = Object.entries(colors).map(([name,stops])=>{
    const axis = name==='metal'?'x2="1" y2="0"':'x2="0" y2="1"'
    return `<linearGradient id="paint-${name}" ${axis}>${stops.map((c,i)=>`<stop offset="${i/(stops.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`
  })
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${gradients.join('')}</defs></svg>`)
  function tile(id) {
    return `<span class="tile tile-${id}" aria-hidden="true"><svg viewBox="0 0 100 100">${icons[id]}</svg>${id==='calendar'?'<b data-day></b>':''}</span>`
  }
  return {symbol, tile}
})()
