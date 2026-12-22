'use strict';

import JabraElite3 from './deviceConfigs/JabraElite3.js';

export const JabraBudsModelList = [
    JabraElite3,
];

export const GAIA_SOF = 0xFF;
export const GAIA_VERSION_V3 = 0x03;
export const GAIA_FLAG_CHECKSUM = 0x01;
export const GAIA_FLAG_LENGTH_16 = 0x02;
export const GAIA_HEADER_LEN = 8;

export const Vendor = {
    QUALCOMM: 0x001D,
    JABRA: 0x0067,
};

// Command: feature << 9 | type << 7 | id
// Type: 0 = command, 1 = notification, 2 = response, 3 = error
export const QcCmd = {
    REGISTER_NOTIFICATION: 0x0007,
    GET_APP_VERSION: 0x0005,
    GET_USER_EQ_BANDS: 0x0A05,
    SET_USER_EQ_BANDS: 0x0A06,
};

export const QcRsp = {
    GET_APP_VERSION: 0x0105,
    GET_USER_EQ_BANDS: 0x0B05,
};

export const QcNtf = {
    EQ_PRESET_CHANGED: 0x0A81,
};

export const QcFeatureEq = 0x05;

export const JabraCmd = {
    REGISTER_NOTIFICATION: 0x0401,
    GET_SIDETONE: 0x0601,
    SET_SIDETONE: 0x0602,
    GET_HEARTHROUGH: 0x0801,
    SET_HEARTHROUGH: 0x0802,
    GET_BATTERY: 0x0A01,
    GET_BUTTON_ACTION: 0x1201,
    SET_BUTTON_ACTION: 0x1202,
};

export const JabraRsp = {
    GET_SIDETONE: 0x0701,
    SET_SIDETONE: 0x0702,
    GET_HEARTHROUGH: 0x0901,
    GET_BATTERY: 0x0B01,
    GET_BUTTON_ACTION: 0x1301,
    SET_BUTTON_ACTION: 0x1302,
};

export const JabraNtf = {
    SIDETONE_CHANGED: 0x0681,
    HEARTHROUGH_CHANGED: 0x0881,
};

export const JabraFeature = {
    SIDETONE: 0x03,
    HEARTHROUGH: 0x04,
    BATTERY: 0x05,
};

export const HearThrough = {
    ON: 0x01,
    OFF: 0x02,
};

export const Sidetone = {
    ON: 0x01,
    OFF: 0x02,
};

export const ButtonAction = {
    VOICE_ASSISTANT: 0x00,
    DISABLED: 0x01,
    SPOTIFY: 0x02,
};
