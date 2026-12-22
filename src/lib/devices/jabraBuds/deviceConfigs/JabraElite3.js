'use strict';

// The device stores gains in 1/60 dB
const dB = raw => raw / 60;

export default {
    name: 'Jabra Elite 3',
    namePattern: /^Jabra Elite 3$/,

    batteryMultiple: true,
    batteryCase: false,

    eq: {
        range: 10,
        bandRanges: [10, 8, 7, 6, 10],
        bands: 5,
        freq: [60, 250, 1000, 4000, 7600],
        custom: true,
        presets: {
            neutral: [0, 0, 0, 0, 0],
            speech: [-360, 0, 0, 61, -120].map(dB),
            bassBoost: [360, -158, 0, 0, 0].map(dB),
            trebleBoost: [-120, -158, 0, 118, 240].map(dB),
            smooth: [0, 158, 0, -118, 0].map(dB),
            energize: [240, 0, -138, -61, 180].map(dB),
        },
    },

    noiseControl: {
        modes: ['off', 'transparency'],
    },

    sidetone: true,
    buttonAction: true,

    albumArtIcon: 'earbuds',
    budsIcon: 'earbuds',
};
