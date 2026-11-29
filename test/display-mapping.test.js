'use strict'

const assert = require('assert')
const { test } = require('node:test')

const { createDisplayMapping, TARGET_STEP_C } = require('../lib/display-mapping')

// What an iPhone set to °F shows for a HomeKit °C value.
const shownOnIphone = (value) => Math.round(value * 9 / 5 + 32)

// HAP-NodeJS snaps a float onto the minStep grid and floors maxValue to it.
function hapSnap(value, { minValue, maxValue, minStep }) {
  const max = minStep * Math.floor((maxValue - minValue) / minStep) + minValue
  const snapped = minStep * Math.round((value - minValue) / minStep) + minValue
  return Math.min(Math.max(snapped, minValue), max)
}

test('off by default: values and props pass through unchanged', () => {
  const display = createDisplayMapping(false)
  assert.equal(display.enabled, false)
  assert.equal(display.toHomeKit(93), 93)
  assert.equal(display.fromHomeKit(93), 93)
  assert.deepStrictEqual(display.targetProps(40, 100), { minValue: 40, maxValue: 100 })
  assert.deepStrictEqual(display.currentProps(), { minValue: 0, maxValue: 100 })
})

test('a °F iPhone shows the kettle °C number', () => {
  const display = createDisplayMapping(true)
  for (const celsius of [0, 22, 40, 71.5, 90, 93, 100]) {
    assert.equal(shownOnIphone(display.toHomeKit(celsius)), Math.round(celsius))
  }
})

test('a value set from a °F iPhone becomes that many °C', () => {
  const display = createDisplayMapping(true)
  for (const shown of [40, 60, 85, 90, 93, 99, 100]) {
    const sent = (shown - 32) * 5 / 9
    assert.equal(display.fromHomeKit(sent), shown)
  }
  // iOS may send the value rounded to 0.1; the plugin's step grid snaps it back.
  const props = display.targetProps(40, 100)
  assert.equal(display.fromHomeKit(hapSnap(32.2, props)), 90)
  // A value off the grid still rounds to a whole °C (32.2 maps to 89.96).
  assert.equal(display.fromHomeKit(32.2), 90)
  assert.equal(display.fromHomeKit(36.1), 97)
})

test('the target slider runs from minTemp to maxTemp in whole displayed steps', () => {
  const display = createDisplayMapping(true)
  for (const [min, max] of [[40, 100], [50, 99], [32, 100], [45, 95]]) {
    const props = display.targetProps(min, max)
    assert.equal(props.minStep, TARGET_STEP_C)
    assert.equal(shownOnIphone(props.minValue), min)
    assert.equal(display.fromHomeKit(hapSnap(1000, props)), max, `top of ${min}-${max}`)
    assert.equal(display.fromHomeKit(hapSnap(-1000, props)), min, `bottom of ${min}-${max}`)
    for (let shown = min; shown <= max; shown++) {
      assert.equal(display.fromHomeKit(hapSnap((shown - 32) * 5 / 9, props)), shown)
    }
  }
})

test('current temperature range covers 0 to 100 °C on the kettle', () => {
  const display = createDisplayMapping(true)
  const { minValue, maxValue } = display.currentProps()
  assert.ok(minValue <= display.toHomeKit(0))
  assert.ok(maxValue >= display.toHomeKit(100))
  assert.ok(display.toHomeKit(22) > minValue, 'room temperature must not be clamped')
})

test('current temperature uses a fine step so HAP does not round away a displayed degree', () => {
  const display = createDisplayMapping(true)
  const props = display.currentProps()
  assert.equal(props.minStep, 0.01)
  // 71.5 °C maps to 21.944. A 0.1 step rounds that to 21.9, read as 71.4.
  const shownExact = (value) => value * 9 / 5 + 32
  const stepped = Math.round(display.toHomeKit(71.5) / props.minStep) * props.minStep
  assert.ok(Math.abs(shownExact(stepped) - 71.5) < 0.02)
  const coarse = Math.round(display.toHomeKit(71.5) / 0.1) * 0.1
  assert.ok(Math.abs(shownExact(coarse) - 71.5) > 0.02)
})

test('a fractional minTemp or maxTemp keeps every whole °C target reachable', () => {
  const display = createDisplayMapping(true)
  assert.deepStrictEqual(display.targetRange(42.5, 99.5), { min: 43, max: 99 })
  const props = display.targetProps(42.5, 99.5)
  assert.equal(shownOnIphone(props.minValue), 43)
  for (let shown = 43; shown <= 99; shown++) {
    assert.equal(display.fromHomeKit(hapSnap((shown - 32) * 5 / 9, props)), shown)
  }
  assert.equal(display.fromHomeKit(hapSnap(1000, props)), 99)
})

test('targetRange rejects a minimum above the maximum after rounding', () => {
  assert.deepStrictEqual(createDisplayMapping(false).targetRange(90, 90), { min: 90, max: 90 })
  assert.equal(createDisplayMapping(false).targetRange(95, 60), null)
  assert.deepStrictEqual(createDisplayMapping(true).targetRange(93, 93), { min: 93, max: 93 })
  assert.deepStrictEqual(createDisplayMapping(true).targetRange(0, 100), { min: 32, max: 100 })
  assert.equal(createDisplayMapping(true).targetRange(0, 20), null)
  assert.deepStrictEqual(createDisplayMapping(false).targetRange(40.5, 41), { min: 40.5, max: 41 })
  assert.equal(createDisplayMapping(true).targetRange(40.2, 40.8), null)
  assert.equal(createDisplayMapping(true).targetRange(100, 40), null)
  assert.deepStrictEqual(createDisplayMapping(true).targetRange(40, 100), { min: 40, max: 100 })
})

test('a target read back from the kettle stays inside the slider and shows the same number', () => {
  const display = createDisplayMapping(true)
  const props = display.targetProps(40, 100)
  for (let celsius = 40; celsius <= 100; celsius++) {
    const served = hapSnap(display.toHomeKit(celsius), props)
    assert.ok(served <= props.maxValue && served >= props.minValue)
    assert.equal(shownOnIphone(served), celsius, `${celsius} °C`)
  }
})
