'use strict';

export default {
    name: 'Soundcore R50i NC', // model code: A3959 (vendor UUID suffix: 395b)
    pattern: /.*soundcore (R50i NC|P30i).*/i,
    modelCode: '395b',
    batteryDual: true,
    batteryCase: false,
    batteryMaxLevel: 10,
    ambientSoundControl: true,
    noiseCancellingSubModes: true,
    environmentDetection: false,
    transparencyModes: false,
    ncModeStyle: 'multi-scene',

    // Offsets into the body of the 01 01 state update packet
    stateBodyLength: 91,
    batteryOffset: 2,
    soundModesOffset: 64,

    firmware: {
        version: {offset: 6, length: 5},
        version2: {offset: 11, length: 5},
    },
    serial: {offset: 16, length: 16},

    albumArtIcon: 'earbuds-stem',
    budsIcon: 'earbuds-stem',
    case: 'case-oval-short',
};
