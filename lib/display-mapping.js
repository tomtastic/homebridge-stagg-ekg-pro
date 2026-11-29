'use strict'

// Target step in HomeKit's °C. 0.1 °C is 0.18 °F, so every whole °F is
// within 0.09 °F of a grid point. iOS won't pair a bridge with a 5/9 °C step.
const TARGET_STEP_C = 0.1

// HAP-NodeJS floors the step count between minValue and maxValue, and float
// error can drop the last step (99 °C would cap at 98), so the bound is padded.
const MAX_VALUE_PAD = 1e-6

const DEFAULT_RANGE = { min: 40, max: 100 }

// 32 °C maps to 0 °C, so the mapped target is never negative.
const MAPPED_MIN_TEMP = 32

// HomeKit always stores °C and the iPhone converts to its own unit. With
// celsiusAsFahrenheit on, the value sent to HomeKit is chosen so a °F iPhone
// shows the kettle's real °C number: 90 °C is sent as 32.22 °C, shown as 90 °F.
function createDisplayMapping (celsiusAsFahrenheit) {
    if (!celsiusAsFahrenheit) {
        return {
            enabled: false,
            roundRange: (minTemp, maxTemp) => ({ min: minTemp, max: maxTemp }),
            targetRange: (minTemp, maxTemp) => (minTemp <= maxTemp ? { min: minTemp, max: maxTemp } : null),
            toHomeKit: (celsius) => celsius,
            fromHomeKit: (value) => value,
            targetProps: (minTemp, maxTemp) => ({ minValue: minTemp, maxValue: maxTemp }),
            currentProps: () => ({ minValue: 0, maxValue: 100 }),
        }
    }

    const toHomeKit = (celsius) => (celsius - 32) * 5 / 9
    // Rounding to whole °C absorbs the 0.1 °C grid (32.2 reads as 90).
    const fromHomeKit = (value) => Math.round(value * 9 / 5 + 32)
    // Whole-degree limits keep both ends of the slider on whole displayed numbers.
    const roundRange = (minTemp, maxTemp) => ({
        min: Math.max(MAPPED_MIN_TEMP, Math.ceil(minTemp)),
        max: Math.floor(maxTemp),
    })
    const targetRange = (minTemp, maxTemp) => {
        const range = roundRange(minTemp, maxTemp)
        return range.min <= range.max ? range : null
    }

    return {
        enabled: true,
        roundRange,
        targetRange,
        toHomeKit,
        fromHomeKit,
        targetProps: (minTemp, maxTemp) => {
            const { min, max } = targetRange(minTemp, maxTemp) || DEFAULT_RANGE
            // HAP-NodeJS floors maxValue onto the grid, so pad by
            // a step to reach the top.
            return {
                minValue: toHomeKit(min),
                maxValue: toHomeKit(max) + TARGET_STEP_C,
                minStep: TARGET_STEP_C,
            }
        },
        // A fine step keeps HAP from rounding the mapped value to 0.1 °C before the
        // phone converts it, which would shift the displayed number by a degree.
        currentProps: () => ({ minValue: toHomeKit(0), maxValue: toHomeKit(100) + MAX_VALUE_PAD, minStep: 0.01 }),
    }
}

// Converts a cached HomeKit value to the other scale after a toggle.
function rescaleCached (value, toCelsiusAsFahrenheit) {
    return toCelsiusAsFahrenheit ? (value - 32) * 5 / 9 : value * 9 / 5 + 32
}

module.exports = { createDisplayMapping, rescaleCached, TARGET_STEP_C, DEFAULT_RANGE, MAPPED_MIN_TEMP }
