'use strict';

export default {
    name: 'Xiaomi OpenWear Stereo Pro',
    id: {
        vid: [0x2717],
        pid: [0x507F, 0x5080, 0x50d7],
    },

    batteryMutiple: true,
    batteryCase: true,
    eqPreset: {
        balanced: 0x15,
        harman: 0x0E,
        harmanmaster: 0x0F,
        voice: 0x01,
        treble: 0x06,
    },

    dualConnection: true,
    ring: true,

    gestureOptions: {
        positions: {
            left: 0x00,
            right: 0x01,
        },
        gestureTypes: {
            'single': 0x04,
            'double': 0x01,
            'triple': 0x02,
            'action-hold': 0x03,
        },
        gestures: {
            'single': {
                type: 'tap',
                actions: {
                    'no-action': 0x08,
                    'skip-back': 0x02,
                    'skip-forward': 0x03,
                    'volume-up': 0x04,
                    'volume-down': 0x05,
                    'play-pause': 0x01,
                },
            },
            'double': {
                type: 'tap',
                actions: {
                    'no-action': 0x08,
                    'skip-back': 0x02,
                    'skip-forward': 0x03,
                    'volume-up': 0x04,
                    'volume-down': 0x05,
                    'play-pause': 0x01,
                },
            },
            'triple': {
                type: 'tap',
                actions: {
                    'no-action': 0x08,
                    'skip-back': 0x02,
                    'skip-forward': 0x03,
                    'volume-up': 0x04,
                    'volume-down': 0x05,
                    'play-pause': 0x01,
                    'record-audio': 0x0a,
                },
            },
            'action-hold': {
                type: 'press',
                actions: {
                    'no-action': 0x08,
                    'voice-assistant': 0x00,
                    'record-audio': 0x0a,
                },
            },
        },
    },
    albumArtIcon: 'earbuds-wingtip2',
    budsIcon: 'earbuds-wingtip2',
    case: 'case-oval',
};

