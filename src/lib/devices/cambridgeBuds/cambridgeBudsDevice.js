'use strict';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier, hexBytes} from '../logger.js';
import {buds2to1BatteryLevel, SppUUidType, SppUUid} from '../deviceUtils.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {getBluezDeviceProxy} from '../../bluezDeviceProxy.js';
import {CambridgeBudsSocket} from './cambridgeBudsSocket.js';
import {
    CambridgeBudsModelList, NoiseControl, VoicePrompt, Gesture, Touchpad, TouchActions,
    gestureEntriesToAction, applyTouchAction
} from './cambridgeBudsConfig.js';

import {ConfigureWindow} from '../../../preferences/devices/cambridgeBuds/configureWindow.js';

export const DeviceTypeCambridgeBuds = 'cambridgeBuds';

const SettingsKey = 'cambridge-buds-list';

const QualcommVendorUuids = [
    '0000eb04-d102-11e1-9b23-00025b00a5a5',
    '0000eb05-d102-11e1-9b23-00025b00a5a5',
    '0000eb06-d102-11e1-9b23-00025b00a5a5',
    '0000eb07-d102-11e1-9b23-00025b00a5a5',
];

const ToggleKeys = [
    {key: 'dynamic-eq', flag: 'dynamicEq'},
    {key: 'gaming-mode', flag: 'gamingMode'},
    {key: 'wear-detection', flag: 'wearDetection'},
    {key: 'mono', flag: 'mono'},
    {key: 'sleep-mode', flag: 'sleepMode'},
];

const GestureKeys = [
    {key: 'gesture-single-left', gesture: Gesture.SINGLE_TAP, touchpad: Touchpad.LEFT},
    {key: 'gesture-double-left', gesture: Gesture.DOUBLE_TAP, touchpad: Touchpad.LEFT},
    {key: 'gesture-triple-left', gesture: Gesture.TRIPLE_TAP, touchpad: Touchpad.LEFT},
    {key: 'gesture-long-left', gesture: Gesture.LONG_PRESS, touchpad: Touchpad.LEFT},
    {key: 'gesture-single-right', gesture: Gesture.SINGLE_TAP, touchpad: Touchpad.RIGHT},
    {key: 'gesture-double-right', gesture: Gesture.DOUBLE_TAP, touchpad: Touchpad.RIGHT},
    {key: 'gesture-triple-right', gesture: Gesture.TRIPLE_TAP, touchpad: Touchpad.RIGHT},
    {key: 'gesture-long-right', gesture: Gesture.LONG_PRESS, touchpad: Touchpad.RIGHT},
];

function findModel(name) {
    if (!name)
        return null;

    return CambridgeBudsModelList.find(m => m.namePattern.test(name)) ?? null;
}

export function isCambridgeBuds(dev) {
    const deviceUuids = dev.uuids.map(u => u.toLowerCase());

    if (!deviceUuids.includes(SppUUid) ||
            !QualcommVendorUuids.every(u => deviceUuids.includes(u)))
        return false;

    return findModel(dev.name) !== null;
}

export const CambridgeBudsDevice = GObject.registerClass({
    GTypeName: 'BudsLink_CambridgeBudsDevice',
}, class CambridgeBudsDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, profileManager, updateDeviceMapCb) {
        super();
        const identifier = getDeviceIdentifier(devicePath);
        this._log = createLogger(`CambridgeBudsDevice-${identifier}`);
        this._log.info('------------------- CambridgeBudsDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this.updateDeviceMapCb = updateDeviceMapCb;
        this._ignoreGsettingsChange = false;

        this._config = createConfig();
        this._props = createProperties();
        this._fwVersion = '';
        this._state = {};
        this._gestureEntries = {};
        this._eqInitialized = false;

        const name = getBluezDeviceProxy(devicePath).Name;
        this._modelData = findModel(name);
        this._log.info(`Configuration: ${JSON.stringify(this._modelData, null, 2)}`);

        this._initializeDeviceInfo();
        this._updateIcons();
        this._setupNoiseControlConfig();

        this._callbacks = {
            updateFirmware: this.updateFirmware.bind(this),
            updateBatteryProps: this.updateBatteryProps.bind(this),
            updateNoiseControl: this.updateNoiseControl.bind(this),
            updateToggle: this.updateToggle.bind(this),
            updateVoicePrompt: this.updateVoicePrompt.bind(this),
            updateAutoPowerOff: this.updateAutoPowerOff.bind(this),
            updateLdac: this.updateLdac.bind(this),
            updateEqGains: this.updateEqGains.bind(this),
            updateGesture: this.updateGesture.bind(this),
        };

        const profile = {type: SppUUidType, uuid: SppUUid};
        this._socket = new CambridgeBudsSocket(this._devicePath, profileManager, profile,
            this._callbacks, this._modelData);
    }

    _initializeDeviceInfo() {
        const m = this._modelData;

        const features = [
            {key: 'alias', default: this._alias, persist: true},
            {key: 'icon', default: m.budsIcon, persist: true},
            {key: 'fw-version', default: '', persist: true},
        ];

        if (m.batteryCase)
            features.push({key: 'case', default: m.case, persist: true});

        if (m.eq?.presets)
            features.push({key: 'eq-preset', default: 'flat', persist: true});

        if (m.eq?.custom) {
            const def = new Array(m.eq.bands).fill(0);
            features.push({key: 'eq-custom', default: def, persist: true});
        }

        if (m.ldac)
            features.push({key: 'ldac', default: false, persist: true});

        if (m.autoPowerOff)
            features.push({key: 'auto-power-off', default: 60, persist: true});

        if (m.voicePrompts)
            features.push({key: 'voice-prompt', default: VoicePrompt.ENGLISH, persist: true});

        for (const {key, flag} of ToggleKeys) {
            if (m[flag])
                features.push({key, default: false, persist: true});
        }

        if (m.touchControls) {
            for (const {key} of GestureKeys)
                features.push({key, default: 'none', persist: true});
        }

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: SettingsKey,
            devicePath: this._devicePath,
            features,
        });

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'case': () => this._updateIcons(),
            'eq-preset': () => this._setEqPreset(),
            'eq-custom': () => this._setEqCustom(),
            'ldac': () => this._setLdac(),
            'auto-power-off': () => this._setAutoPowerOff(),
            'voice-prompt': () => this._setVoicePrompt(),
            ...Object.fromEntries(ToggleKeys.map(({key}) => [
                key, () => this._setToggle(key),
            ])),

            ...Object.fromEntries(GestureKeys.map(({key, gesture, touchpad}) => [
                key, () => this._setGesture(gesture, touchpad, key),
            ])),
        };

        this._devInfoSignalId = this._devInfo.connect('update-device', (info, feature) => {
            featureCallbacks[feature]?.();
        });
    }

    _updateIcons() {
        const commonIcon = this._devInfo.getValue('icon');
        this._config.commonIcon = commonIcon;
        this._config.albumArtIcon = commonIcon;
        this._config.battery1ShowOnDisconnect = true;
        this._config.showSettingsButton = true;

        if (this._modelData.batteryMultiple) {
            this._config.battery1Icon = `${commonIcon}-left`;
            this._config.battery2Icon = `${commonIcon}-right`;
            this._config.battery2ShowOnDisconnect = true;
            if (this._modelData.batteryCase)
                this._config.battery3Icon = this._devInfo.getValue('case');
        } else {
            this._config.battery1Icon = commonIcon;
        }

        this.dataHandler?.setConfig(this._config);
    }

    _setupNoiseControlConfig() {
        const modes = this._modelData.noiseControl?.modes;
        if (!modes || modes.length < 2)
            return;

        const labels = {
            off: _('Off'),
            anc: _('Noise Cancellation'),
            transparency: _('Transparency'),
        };
        const icons = {
            off: 'bbm-anc-off-symbolic',
            anc: 'bbm-anc-on-symbolic',
            transparency: 'bbm-transperancy-symbolic',
        };

        this._config.toggle1Title = _('Noise Control');
        this._toggle1Modes = modes;
        modes.forEach((mode, index) => {
            this._config[`toggle1Button${index + 1}Name`] = labels[mode];
            this._config[`toggle1Button${index + 1}Icon`] = icons[mode];
        });
        this._props.toggle1Visible = true;
    }

    _startConfiguration() {
        this.dataHandler = new DataHandler(this._config, this._props);
        this.updateDeviceMapCb(this._devicePath, this.dataHandler);

        this._dataHandlerId = this.dataHandler.connect('ui-action', (_o, command, value) => {
            if (command === 'toggle1State')
                this._toggle1ButtonClicked(value);

            if (command === 'settingsButtonClicked')
                this._settingsButtonClicked();
        });
    }

    _modeToValue(mode) {
        switch (mode) {
            case 'anc':
                return NoiseControl.ANC;
            case 'transparency':
                return NoiseControl.TRANSPARENCY;
            default:
                return NoiseControl.OFF;
        }
    }

    _toggle1ButtonClicked(index) {
        const mode = this._toggle1Modes?.[index - 1];
        if (!mode)
            return;

        this._props.toggle1State = index;
        this.dataHandler?.setProps(this._props);
        this._socket?.setNoiseControl(this._modeToValue(mode));
    }

    updateFirmware(version) {
        this._fwVersion = version;
        this._devInfo.updateUI('fw-version', version);
    }

    updateBatteryProps(props) {
        if (Object.entries(props).every(([k, v]) => this._props[k] === v))
            return;

        this._props = {...this._props, ...props};
        this._props.computedBatteryLevel = buds2to1BatteryLevel(this._props);

        if (!this.dataHandler)
            this._startConfiguration();
        else
            this.dataHandler.setProps(this._props);
    }

    updateNoiseControl(value) {
        const mode = Object.entries({
            off: NoiseControl.OFF,
            anc: NoiseControl.ANC,
            transparency: NoiseControl.TRANSPARENCY,
        }).find(([, v]) => v === value)?.[0];

        const index = mode ? this._toggle1Modes?.indexOf(mode) ?? -1 : -1;
        if (index === -1) {
            this._log.info(`Unknown noise control value ${hexBytes(value)}`);
            return;
        }

        this._props.toggle1State = index + 1;
        this.dataHandler?.setProps(this._props);
    }

    updateToggle(key, enabled) {
        this._devInfo.updateUI(key, enabled);
    }

    _setToggle(key) {
        this._socket?.setToggle(key, this._devInfo.getValue(key));
    }

    updateVoicePrompt(value) {
        this._devInfo.updateUI('voice-prompt', value);
    }

    _setVoicePrompt() {
        this._socket?.setVoicePrompt(
            this._devInfo.getValue('voice-prompt')
        );
    }

    updateAutoPowerOff(minutes) {
        this._devInfo.updateUI('auto-power-off', minutes);
    }

    _setAutoPowerOff() {
        this._socket?.setAutoPowerOff(
            this._devInfo.getValue('auto-power-off')
        );
    }

    updateLdac(enabled) {
        this._devInfo.updateUI('ldac', enabled);
    }

    _setLdac() {
        this._socket?.setLdac(
            this._devInfo.getValue('ldac')
        );
    }

    updateEqGains(gains) {
        if (!this._eqInitialized) {
            this._eqInitialized = true;
            const presetId = Object.entries(this._modelData.eq?.presets ?? {}).find(([, preset]) =>
                preset.length === gains.length &&
            preset.every((g, i) => g === gains[i]))?.[0] ?? 'custom';

            if (this._modelData.eq?.presets)
                this._devInfo.updateUI('eq-preset', presetId);
        }

        if (this._modelData.eq?.custom)
            this._devInfo.updateUI('eq-custom', gains);
    }

    _setEqPreset() {
        const preset = this._devInfo.getValue('eq-preset');
        const gains = this._modelData.eq?.presets?.[preset];

        if (gains)
            this._socket?.setEqGains(gains);
    }

    _setEqCustom() {
        this._socket?.setEqGains(
            this._devInfo.getValue('eq-custom')
        );
    }

    updateGesture(gesture, entries) {
        this._gestureEntries[gesture] = entries;

        for (const {key, touchpad} of GestureKeys.filter(g => g.gesture === gesture))
            this._devInfo.updateUI(key, gestureEntriesToAction(entries, touchpad));
    }

    _setGesture(gesture, touchpad, key) {
        const action = this._devInfo.getValue(key);

        if (!(action in TouchActions) || !this._gestureEntries[gesture])
            return;

        this._gestureEntries[gesture] = applyTouchAction(
            this._gestureEntries[gesture], touchpad, action
        );

        this._socket?.setGesture(gesture, this._gestureEntries[gesture]);
    }

    _settingsButtonClicked() {
        if (this._configureWindow) {
            this._configureWindow.present();
        } else {
            this._configureWindow = new ConfigureWindow(this._devInfo, this._modelData);
            this._configureWindow.connect('close-request', () => {
                this._configureWindow = null;
            });
            this._configureWindow.present();
        }
    }

    destroy() {
        this._configureWindow?.close();
        this._configureWindow = null;

        this._socket?.destroy();
        this._socket = null;

        if (this._devInfoSignalId)
            this._devInfo?.disconnect(this._devInfoSignalId);
        this._devInfoSignalId = null;
        this._devInfo = null;

        if (this._dataHandlerId)
            this.dataHandler?.disconnect(this._dataHandlerId);
        this._dataHandlerId = null;
        this.dataHandler = null;

        this._settings = null;
    }
});
