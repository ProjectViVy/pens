'use strict'

// Local grid units, independent of pixel density, display scaling and window size.
const layoutGrid = (() => {
  const columns = 12, rows = 8
  const overlap = (a,b) => a.x < b.x+b.w && b.x < a.x+a.w && a.y < b.y+b.h && b.y < a.y+a.h
  const fits = (list,box) => box.x >= 0 && box.y >= 0 && box.x+box.w <= columns &&
    box.y+box.h <= rows && !list.some(other=>overlap(other,box))

  function validate(items,catalog) {
    if (!Array.isArray(items) || items.length > Object.keys(catalog).length) return false
    const placed = []
    for (const item of items) {
      if (typeof item?.id!=='string' || !Object.hasOwn(catalog,item.id) || placed.some(box=>box.id===item.id)) return false
      const {min,max} = catalog[item.id]
      if (![item.x,item.y,item.w,item.h].every(Number.isInteger) ||
          item.w<min[0] || item.h<min[1] || item.w>max[0] || item.h>max[1] || !fits(placed,item)) return false
      placed.push(item)
    }
    return true
  }

  function nearest(list,box,origin=box) {
    let best, distance = Infinity
    for (let y=0; y<=rows-box.h; y++) {
      for (let x=0; x<=columns-box.w; x++) {
        const score = (origin.x-x)**2 + (origin.y-y)**2
        if (score >= distance) continue
        const candidate = {...box,x,y}
        if (fits(list,candidate)) {
          best=candidate
          distance=score
        }
      }
    }
    return best
  }

  // Move only the pieces touched by the proposed rectangle. If any one cannot
  // be placed, reject the entire change and keep the original layout.
  function arrange(list,box) {
    const old = list.find(item=>item.id===box.id)
    if (!old || !fits([],box)) return null
    const rest = list.filter(item=>item!==old)
    const placed = [box,...rest.filter(item=>!overlap(item,box))]
    const touched = rest.filter(item=>overlap(item,box)).sort((a,b)=>b.w*b.h-a.w*a.h)
    for (const item of touched) {
      const origin = touched.length===1 && old.w===box.w && old.h===box.h ? old : item
      const open = nearest(placed,item,origin)
      if (!open) return null
      placed.push(open)
    }
    return list.map(item=>placed.find(match=>match.id===item.id))
  }

  function add(list,id,definition) {
    const {size,min} = definition
    for (const [w,h] of [size,min]) {
      const open = nearest(list,{id,x:0,y:0,w,h})
      if (open) return open
    }
    return null
  }
  return {columns,rows,validate,arrange,add}
})()
if (typeof module!=='undefined') module.exports=layoutGrid
