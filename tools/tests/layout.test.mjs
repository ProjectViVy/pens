import test from 'node:test'
import assert from 'node:assert/strict'
import layout from '../../panel/layout.js'

const catalog={
  note:{min:[3,2],size:[5,3],max:[12,8]},
  clock:{min:[3,2],size:[4,3],max:[12,8]},
  icon:{min:[2,2],size:[2,2],max:[2,2]},
}
const note={id:'note',x:0,y:1,w:4,h:3}
const clock={id:'clock',x:4,y:1,w:4,h:3}
const icon={id:'icon',x:9,y:5,w:2,h:2}
const items=[note,clock,icon]

test('accepts empty or valid layouts and rejects invalid stored data',()=>{
  assert.ok(layout.validate([],catalog))
  assert.ok(layout.validate(items,catalog))
  for (const invalid of [null,{},[null],[{...note,id:'toString'}],[{...note,id:['note']}],
    [note,{...note,x:4}],[note,{...clock,x:3}],[{...clock,y:6}],[{...clock,x:-1}],
    [{...clock,w:2}],[{...clock,h:2.5}],[{...icon,h:3}]]) {
    assert.equal(layout.validate(invalid,catalog),false)
  }
})

test('swaps neighbors without mutating the saved desktop or moving unrelated icons',()=>{
  const saved=structuredClone(items)
  const moved=layout.arrange(items,{...note,x:4})
  assert.deepEqual(moved,[{...note,x:4},{...clock,x:0},icon])
  assert.deepEqual(items,saved)
})

test('resizing rehomes affected items or rejects the whole change',()=>{
  const moved=layout.arrange(items,{...note,w:7})
  assert.ok(layout.validate(moved,catalog))
  assert.deepEqual(moved[2],icon)
  assert.equal(layout.arrange(items,{...note,y:0,w:12,h:8}),null)
  assert.equal(layout.arrange(items,{...note,x:11}),null)
})

test('insertion uses a smaller widget when necessary and never evicts a neighbor',()=>{
  const large={...clock,x:0,y:0,w:9,h:8}
  const added=layout.add([large],'note',catalog.note)
  assert.deepEqual(added,{...note,x:9,y:0,w:3,h:2})
  assert.equal(layout.add([{...large,w:12}],'note',catalog.note),null)
})
