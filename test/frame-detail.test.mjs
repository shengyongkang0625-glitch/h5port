import test from 'node:test'
import assert from 'node:assert/strict'
import { compareDetails, compareGrids, frameGrid } from '../lib/frame-review.mjs'
import { comparisonPage } from '../lib/easy-report.mjs'

function controls(offset) {
  const image = {width: 320, height: 320, data: Buffer.alloc(320 * 320 * 4, 255)}
  for (let row = 6; row <= 9; row++)
    for (let col = 11; col <= 14; col++)
      for (let y = row*20+4; y < row*20+16; y++)
        for (let x = col*20+offset; x < col*20+offset+6; x++)
          image.data.fill(0,(y*320+x)*4,(y*320+x)*4+3)
  return image
}

test('细节检查能发现同一色块内的控件偏移，容忍单像素位移', () => {
  const a = controls(2), b = controls(11)
  assert.equal(compareGrids(frameGrid(a),frameGrid(b)).changedCells,0)
  assert.equal(compareDetails(a,controls(3)),null)
  assert.equal(compareDetails(a,{...b,height:321}),null)
  const detail = compareDetails(a,b)
  assert.deepEqual(detail,compareDetails(b,a))
  assert.equal(detail.region,5)
  const report = {orientation:'portrait', version:'1.0.0', items:[{
    channel:'wechat', status:'built', startup:{status:'rendered',screenshot:'wechat.png'},
    frameComparison:{reference:'taptap', changedCells:0, needsReview:true,detail}
  }]}
  assert.match(comparisonPage(report,'en'),/middle right/)
  assert.match(comparisonPage(report,'zh'),/右侧中部/)
})
