'use strict'

// A single set of vector masters is shared by the launchers, dock, search and switcher.
const artwork = (() => {
  const paths = {
    palette: 'M12 2a10 10 0 1 0 0 20c4 0-2-7 4-7h2c6 0 5-13-6-13ZM7 10h.3M11 6.8h.3M16 8h.3M7 15h.3',
    search: 'M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0',
    switch: 'M15 17H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2ZM9 7h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z',
    moon: 'M21.8 14A10.1 10.1 0 0 1 10 2.2 10.1 10.1 0 1 0 21.8 14Z',
    sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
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
    accounts: `<g transform="rotate(-43 50 50)" stroke="white" stroke-linecap="round" stroke-width="8" fill="none">
      <path d="M43 64a15.5 15.5 0 0 1-7 1.5H24a15.5 15.5 0 1 1 0-31h12a15.5 15.5 0 0 1 14 9M57 36a15.5 15.5 0 0 1 7-1.5h12a15.5 15.5 0 1 1 0 31H64a15.5 15.5 0 0 1-14-9M35 50h30"/></g>`,
    digitalhuman: `<g fill="url(#paint-porcelain)"><path d="M29 34l-5-15m47 15 5-15" stroke="#eff2ff" stroke-width="4"/>
      <circle cx="24" cy="17" r="4.8"/><circle cx="76" cy="17" r="4.8"/>
      <rect x="10" y="48" width="80" height="24" rx="9"/>
      <path d="M14 58Q14 28 50 28T86 58Q86 84 50 84T14 58" stroke="#efefff" stroke-width=".7"/>
      <rect x="22" y="42" width="56" height="34" rx="16" fill="url(#paint-visor)" stroke="#fff"/>
      <g fill="#11edff" stroke="#75ffff" stroke-width=".7"><rect x="34" y="52" width="7" height="13" rx="3.5"/><rect x="59" y="52" width="7" height="13" rx="3.5"/></g></g>`,
    vidol: `<path fill="url(#paint-porcelain)" d="M13 33Q29 27 37 41L52 68Q71 23 81 32L59 74Q53 83 45 75L24 40Q20 34 13 33"/>
      <path fill="white" d="M76 11Q77 22 88 23Q77 24 76 35Q75 24 64 23Q75 22 76 11"/>`,
    settings: `<g fill="url(#paint-porcelain)" stroke="#ffffff" stroke-width=".6">
      <path fill-rule="evenodd" d="${copies(10, i=>[[-11,30],[-8,37],[8,37],[11,30],[24,30]].map(([a,r],j)=>{
        const rad=(i*36+a)*Math.PI/180
        return (i+j===0?'M':'L')+(50+r*Math.sin(rad)).toFixed(2)+' '+(50-r*Math.cos(rad)).toFixed(2)
      }).join(''))}ZM50 30a20 20 0 1 0 0 40 20 20 0 0 0 0-40"/>
      <circle cx="50" cy="50" r="18.6" fill="none" stroke="#788aa3" stroke-width="2"/></g>`,
    calculator: copies(4,i=>`<g transform="translate(${i%2?52:11} ${i<2?11:52})">
      <rect width="37" height="37" rx="10" fill="url(#paint-${i===3?'orange':'key'})" stroke="#ffffff44"/>
      <path d="${['M10 18.5h17M18.5 10v17','M10 18.5h17','M12 12l13 13M12 25l13-13','M10 14h17M10 22h17'][i]}" stroke="white" stroke-width="4.5" stroke-linecap="round"/></g>`),
    draw: `<path d="M-3 64Q12 59 36 66L49 74Q25 73 4 84L11 77L0 79L19 71L-2 74" fill="url(#paint-sky)"/>
      <path d="M27 77C46 74 34 56 49 55L58 62Q55 80 27 77" fill="url(#paint-visor)"/>
      <path d="M46 55Q55 30 84 11Q94 7 87 19Q75 42 57 63Z" fill="url(#paint-brush)"/>
      <path d="M46 55l5-9 13 9-7 8z" fill="url(#paint-metal)"/>`,
    files: `<path d="M14 29q0-6 6-6h14l8 7h38q6 0 6 6v37q0 6-6 6H20q-6 0-6-6Z" fill="#fff"/>
      <rect x="14" y="37" width="72" height="44" rx="6" fill="url(#paint-sky)" stroke="#e0ffff" stroke-width=".5"/>`,
    notes: `<path d="M0 0h100v27H0" fill="url(#paint-gold)"/><path d="M18 46h64M18 61h64M18 76h64" stroke="#c8cbd6" stroke-width="3"/>`,
    calendar: `<path d="M0 0h100v31H0" fill="url(#paint-red)"/><path d="M28 2v14M72 2v14" stroke="url(#paint-metal)" stroke-width="6" stroke-linecap="round"/>`,
    photos: copies(8, i=>`<ellipse transform="rotate(${i*45} 50 50)" cx="50" cy="27" rx="14" ry="19" fill="${['#ff9d1a','#f9d506','#7ccd36','#00c0af','#2d9bfc','#8467f8','#da3ec3','#ff4861'][i]}" fill-opacity=".87" style="mix-blend-mode:multiply"/>`),
    reminders: copies(3,i=>`<circle cx="22" cy="${27+i*23}" r="7.5" fill="${['#0a9aff','#ff8726','#9c64ed'][i]}" stroke="white" stroke-width="1.5"/><path d="M40 ${27+i*23}h42" stroke="#bbc2cd" stroke-width="4" stroke-linecap="round"/>`),
    reading: `<path d="M13 27q17-5 37 4q21-9 37-4v52q-17-7-37 0q-20-7-37 0Z" fill="#ffeacf"/><path d="M17 21q17-4 33 7q16-11 33-7v54q-17-6-33 2q-18-8-33-2Z" fill="url(#paint-pages)"/>`,
    contacts: `<g fill="url(#paint-porcelain)"><circle cx="50" cy="34" r="15"/><path d="M23 79Q24 55 50 55T77 79Z"/></g>`,
    focus: `<path fill="url(#paint-porcelain)" d="M77 59A30 30 0 0 1 43 18 32 32 0 1 0 77 59"/>`,
    clock: copies(60,i=>`<path transform="rotate(${i*6} 50 50)" stroke="white" opacity="${i%5?.45:1}" stroke-width="${i%5?.6:2}" d="M50 8v${i%5?2:6}"/>`)+
      `<g stroke="white" stroke-width="3.5" stroke-linecap="round"><path class="hand hours" d="M50 50V27"/><path class="hand minutes" d="M50 50V18"/><path class="hand seconds" stroke="#ff9800" stroke-width="1.5" d="M50 56V12"/></g><circle cx="50" cy="50" r="3" fill="orange"/>`,
  }
  const colors = {
    porcelain:['#fff','#f5f6ff','#bac7ef'], visor:['#29285d','#041333','#1261a3'], orange:['#ffba27','#ff7100'],
    key:['#606575','#272938'], sky:['#a8f0ff','#46b5ff'], brush:['#ffd333','#ff633d','#7119b8','#161c66'],
    metal:['#606678','#fff','#9399ab'], gold:['#ffe751','#ffb708'], red:['#ff8e93','#ff293a'],
    pages:['#fff','#ffceaf','#fff','#fff2ea'],
  }
  const gradients = Object.entries(colors).map(([name,stops])=>{
    const axis = name==='pages'||name==='metal'?'x2="1" y2="0"':name==='brush'?'x2="1" y2=".28"':'x2="0" y2="1"'
    return `<linearGradient id="paint-${name}" ${axis}>${stops.map((c,i)=>`<stop offset="${i/(stops.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`
  })
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${gradients.join('')}</defs></svg>`)
  function tile(id) {
    return `<span class="tile tile-${id}" aria-hidden="true"><svg viewBox="0 0 100 100">${icons[id]}</svg>${id==='calendar'?'<b data-day></b>':''}</span>`
  }
  return {symbol, tile}
})()
