'use strict';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import {createLogger, getDeviceIdentifier, hexBytes} from '../logger.js';
import {SocketHandler} from '../socketByProfile.js';
import {
    GAIA_SOF, GAIA_VERSION_V3, GAIA_FLAG_CHECKSUM, GAIA_FLAG_LENGTH_16, GAIA_HEADER_LEN,
    Vendor, QcCmd, QcRsp, QcNtf, QcFeatureEq, JabraCmd, JabraRsp, JabraNtf, JabraFeature,
    Sidetone
} from './jabraBudsConfig.js';

const TX_INTERVAL_MS = 100;
const BATTERY_POLL_INTERVAL_S = 300;

export const JabraBudsSocket = GObject.registerClass({
    GTypeName: 'BudsLink_JabraBudsSocket',
}, class JabraBudsSocket extends SocketHandler {
    constructor(devicePath, profileManager, profile, callbacks, modelData) {
        super(devicePath, profileManager, profile);
        const identifier = getDeviceIdentifier(devicePath);
        this._log = createLogger(`JabraBudsSocket-${identifier}`);
        this._log.info('JabraBudsSocket init');

        this._callbacks = callbacks;
        this._rxBuffer = [];
        this._txQueue = [];
        this._txTimeoutId = null;
        this._batteryPollId = null;
        this._modelData = modelData;

        this.startSocket();
    }

    postConnectInitialization() {
        this._log.info('GAIA socket ready: initializing');

        this._qc(QcCmd.REGISTER_NOTIFICATION, [QcFeatureEq]);
        this._jabra(JabraCmd.REGISTER_NOTIFICATION, [JabraFeature.HEARTHROUGH]);
        this._jabra(JabraCmd.REGISTER_NOTIFICATION, [JabraFeature.BATTERY]);

        this._qc(QcCmd.GET_APP_VERSION);
        this.requestBattery();
        this._jabra(JabraCmd.GET_HEARTHROUGH, [0x00]);
        this._requestEq();
        if (this._modelData.sidetone) {
            this._jabra(JabraCmd.REGISTER_NOTIFICATION, [JabraFeature.SIDETONE]);
            this._jabra(JabraCmd.GET_SIDETONE);
        }
        if (this._modelData.buttonAction)
            this._jabra(JabraCmd.GET_BUTTON_ACTION);

        if (!this._batteryPollId) {
            this._batteryPollId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
                BATTERY_POLL_INTERVAL_S, () => {
                    this.requestBattery();
                    return GLib.SOURCE_CONTINUE;
                });
        }
    }

    _qc(command, payload = []) {
        this._queue(Vendor.QUALCOMM, command, payload);
    }

    _jabra(command, payload = []) {
        this._queue(Vendor.JABRA, command, payload);
    }

    _queue(vendor, command, payload) {
        this._txQueue.push([
            GAIA_SOF, GAIA_VERSION_V3, 0x00, payload.length,
            vendor >> 8 & 0xFF, vendor & 0xFF,
            command >> 8 & 0xFF, command & 0xFF,
            ...payload,
        ]);
        this._pumpTx();
    }

    _pumpTx() {
        if (this._txTimeoutId || this._txQueue.length === 0)
            return;

        this.sendMessage(this._txQueue.shift());

        this._txTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TX_INTERVAL_MS, () => {
            this._txTimeoutId = null;
            this._pumpTx();
            return GLib.SOURCE_REMOVE;
        });
    }

    processData(bytes) {
        this._rxBuffer.push(...bytes);

        while (this._rxBuffer.length > 0) {
            const start = this._rxBuffer.indexOf(GAIA_SOF);
            if (start === -1) {
                this._rxBuffer = [];
                return;
            }
            if (start > 0)
                this._rxBuffer.splice(0, start);

            if (this._rxBuffer.length < 4)
                return;

            const flags = this._rxBuffer[2];
            const wideLength = (flags & GAIA_FLAG_LENGTH_16) !== 0;
            const headerLen = wideLength ? GAIA_HEADER_LEN + 1 : GAIA_HEADER_LEN;
            if (this._rxBuffer.length < headerLen)
                return;

            const len = wideLength
                ? this._rxBuffer[3] << 8 | this._rxBuffer[4]
                : this._rxBuffer[3];
            const checksumLen = flags & GAIA_FLAG_CHECKSUM ? 1 : 0;
            const frameLen = headerLen + len + checksumLen;
            if (this._rxBuffer.length < frameLen)
                return;

            const frame = this._rxBuffer.splice(0, frameLen);
            const o = headerLen - 4;
            const vendor = frame[o] << 8 | frame[o + 1];
            const command = frame[o + 2] << 8 | frame[o + 3];
            const payload = frame.slice(headerLen, headerLen + len);

            try {
                if (vendor === Vendor.QUALCOMM)
                    this._handleQualcomm(command, payload);
                else if (vendor === Vendor.JABRA)
                    this._handleJabra(command, payload);
            } catch (e) {
                this._log.error(e, `Failed to handle frame ${hexBytes(frame)}`);
            }
        }
    }

    _handleQualcomm(command, payload) {
        switch (command) {
            case QcRsp.GET_APP_VERSION:
                this._callbacks.updateFirmware(String.fromCharCode(...payload));
                break;

            // Sent once new gains are applied. The bands-changed notification comes
            // earlier, when the device still reports the previous gains.
            case QcNtf.EQ_PRESET_CHANGED:
                this._requestEq();
                break;

            case QcRsp.GET_USER_EQ_BANDS: {
                // [first band, last band] + per band [freq u16, Q u16, filter type, gain s16]
                const gains = [];
                for (let i = 2; i + 6 < payload.length; i += 7) {
                    const raw = payload[i + 5] << 8 | payload[i + 6];
                    gains.push((raw > 0x7FFF ? raw - 0x10000 : raw) / 60);
                }

                if (gains.length === this._modelData.eq?.bands)
                    this._callbacks.updateEqGains(gains);
                break;
            }
        }
    }

    _handleJabra(command, payload) {
        if (command === JabraRsp.GET_BATTERY) {
            if (payload.length >= 2)
                this._emitBattery(payload[0], payload[1]);
        } else if (command === JabraRsp.GET_HEARTHROUGH ||
                command === JabraNtf.HEARTHROUGH_CHANGED) {
            if (payload.length > 0)
                this._callbacks.updateHearThrough(payload[0]);
        } else if (command === JabraRsp.GET_SIDETONE || command === JabraRsp.SET_SIDETONE ||
                command === JabraNtf.SIDETONE_CHANGED) {
            if (payload[0] === Sidetone.ON || payload[0] === Sidetone.OFF)
                this._callbacks.updateSidetone(payload[0] === Sidetone.ON);
        } else if (command === JabraRsp.GET_BUTTON_ACTION ||
                command === JabraRsp.SET_BUTTON_ACTION) {
            if (payload.length > 0)
                this._callbacks.updateButtonAction(payload[0]);
        } else if (command >> 7 === (JabraFeature.BATTERY << 2 | 1)) {
            this.requestBattery();
        }
    }

    _emitBattery(left, right) {
        const component = level => level > 100
            ? {level: 0, status: 'disconnected'}
            : {level, status: 'discharging'};

        const l = component(left);
        const r = component(right);

        this._callbacks.updateBatteryProps({
            battery1Level: l.level,
            battery1Status: l.status,
            battery2Level: r.level,
            battery2Status: r.status,
        });
    }

    requestBattery() {
        this._jabra(JabraCmd.GET_BATTERY);
    }

    _requestEq() {
        if (this._modelData.eq)
            this._qc(QcCmd.GET_USER_EQ_BANDS, [0x00, this._modelData.eq.bands - 1]);
    }

    setHearThrough(value) {
        this._jabra(JabraCmd.SET_HEARTHROUGH, [value]);
    }

    setSidetone(enabled) {
        this._jabra(JabraCmd.SET_SIDETONE, [enabled ? Sidetone.ON : Sidetone.OFF]);
    }

    setButtonAction(action) {
        this._jabra(JabraCmd.SET_BUTTON_ACTION, [action]);
    }

    setEqGains(gains) {
        if (!this._modelData.eq)
            return;

        const payload = [0x00, this._modelData.eq.bands - 1];
        for (const gain of gains) {
            const raw = Math.round(gain * 60);
            payload.push(raw >> 8 & 0xFF, raw & 0xFF);
        }
        this._qc(QcCmd.SET_USER_EQ_BANDS, payload);
    }

    destroy() {
        if (this._txTimeoutId)
            GLib.source_remove(this._txTimeoutId);
        this._txTimeoutId = null;
        if (this._batteryPollId)
            GLib.source_remove(this._batteryPollId);
        this._batteryPollId = null;
        this._txQueue = [];
        this._rxBuffer = [];
        super.destroy();
    }
});
