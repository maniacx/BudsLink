'use strict';

export default {
    modelId: '065C10',
    name: 'OPPO Enco Air3 Pro',

    batteryLR: true,
    batteryCase: true,

    noiseControl: {
        modes: {
            off: {
                set: [0x01],
                event: [0x08, 0x00],
            },
            transparency: {
                set: [0x04],
                event: [0x00, 0x01],
            },
            noiseCancellation: {
                levels: {
                    auto: {
                        set: [0x80],
                        event: [0x80, 0x00],
                    },
                    low: {
                        set: [0x40],
                        event: [0x40, 0x00],
                    },
                    mid: {
                        set: [0x20],
                        event: [0x20, 0x00],
                    },
                    high: {
                        set: [0x10],
                        event: [0x10, 0x00],
                    },
                },
            },
        },
    },

    lowLatencyMode: true,
    dualConnection: true,
    ring: true,

    gestureOptions: {
        slots: [
            {group: 'left',  device: 0x01, buttonId: 0x01, type: 'single'},
            {group: 'left',  device: 0x01, buttonId: 0x01, type: 'double'},
            {group: 'left',  device: 0x01, buttonId: 0x01, type: 'triple'},
            {group: 'left',  device: 0x01, buttonId: 0x01, type: 'action-hold'},
            {group: 'right', device: 0x02, buttonId: 0x01, type: 'single'},
            {group: 'right', device: 0x02, buttonId: 0x01, type: 'double'},
            {group: 'right', device: 0x02, buttonId: 0x01, type: 'triple'},
            {group: 'right', device: 0x02, buttonId: 0x01, type: 'action-hold'},
        ],
        mapping: {
            gestureTypes: {
                'single': 0x01,
                'double': 0x02,
                'triple': 0x03,
                'action-hold': 0x04,
            },
            actions: {
                'none': [0x00],
                'play-pause': [0x01],
                'voice-assistant': [0x04],
                'skip-back': [0x05],
                'skip-forward': [0x06],
                'noise-control': [0x08],
                'game-mode': [0x11],
            },
        },
        gestures: {
            'single': {
                type: 'tap', actions: [
                    'play-pause',
                    'skip-forward',
                    'skip-back',
                    'voice-assistant',
                    'noise-control',
                    'game-mode',
                    'none',
                ],
            },
            'double': {
                type: 'tap', actions: [
                    'play-pause',
                    'skip-forward',
                    'skip-back',
                    'voice-assistant',
                    'noise-control',
                    'game-mode',
                    'none',
                ],
            },
            'triple': {
                type: 'tap', actions: [
                    'play-pause',
                    'skip-forward',
                    'skip-back',
                    'voice-assistant',
                    'noise-control',
                    'game-mode',
                    'none',
                ],
            },
            'action-hold': {
                type: 'tap', actions: [
                    'noise-control',
                    'voice-assistant',
                    'play-pause',
                    'game-mode',
                    'none',
                ],
            },
        },
        noiseControlModes: {
            'off': 0x01,
            'transparency': 0x04,
            'noise-cancellation': 0x02,
        },
        ancCycleType: 1,
    },

    albumArtIcon: 'earbuds-stem',
    budsIcon: 'earbuds-stem',
};
