import assert from 'node:assert/strict'
import test from 'node:test'
import { pointRawBytes, byteBits, pointValueFields } from '../utils/pointValueView.ts'
test('raw views accept actual hex only and preserve leading zero bytes',()=>{
  assert.deepEqual(pointRawBytes('0080fF'),[0,128,255])
  for(const input of [undefined,null,123,'0','0x12','parsed 12'])assert.equal(pointRawBytes(input),undefined)
  assert.deepEqual(pointRawBytes(''),[])
  assert.deepEqual(byteBits(128).map(bit=>[bit.bit,bit.on]),[[7,true],[6,false],[5,false],[4,false],[3,false],[2,false],[1,false],[0,false]])
})

test('flat object previews preserve the original fields, units, zero and precision', () => {
  const value = { low: 0, high: '9007199254740993', enabled: false, missing: null }
  const type = { id: 'object', properties: [{ id: 'high', name: 'Maximum', valueType: { id: 'long', unit: { id: 'millivolt', symbol: 'mV' } } }] }
  const fields = pointValueFields(value, type)
  assert.deepEqual(fields.map(field => field.value), Object.values(value))
  assert.deepEqual(fields[1], { id: 'high', name: 'Maximum', unit: 'mV', value: value.high })
  assert.equal(fields[0].name, 'low')
  for (const input of [null, 0, [], {}, { nested: [1] }, { nested: { n: 2 } }]) assert.equal(pointValueFields(input), undefined)
})
