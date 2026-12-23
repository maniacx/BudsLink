'use strict';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier, hexBytes} from '../logger.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {buds2to1BatteryLevel, SppUUidType, SppUUid} from '../deviceUtils.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {getBluezDeviceProxy} from '../../bluezDeviceProxy.js';
import {JabraBudsSocket} from './jabraBudsSocket.js';
import {JabraBudsModelList, HearThrough, ButtonAction} from './jabraBudsConfig.js';

import {ConfigureWindow} from '../../../preferences/devices/jabraBuds/configureWindow.js';

export const DeviceTypeJabraBuds = 'jabraBuds';

const JabraVendorUuid = '00670067-d102-11e1-9b23-00025b00a5a5';

function findModel(name) {
    if (!name)
        return null;

    return JabraBudsModelList.find(m => m.namePattern.test(name)) ?? null;
}

export function isJabraBuds(dev) {
    const deviceUuids = dev.uuids.map(u => u.toLowerCase());

    if (!deviceUuids.includes(SppUUid) || !deviceUuids.includes(JabraVendorUuid))
        return false;

    return findModel(dev.name) !== null;
}

export const JabraBudsDevice = GObject.registerClass({
    GTypeName: 'BudsLink_JabraBudsDevice',
}, class JabraBudsDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, profileManager, updateDeviceMapCb) {
        super();
        const identifier = getDeviceIdentifier(devicePath);
        this._log = createLogger(`JabraBudsDevice-${identifier}`);
        this._log.info('------------------- JabraBudsDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this.updateDeviceMapCb = updateDeviceMapCb;

        this._config = createConfig();
        this._props = createProperties();
        this._eqInitialized = false;

        const name = getBluezDeviceProxy(devicePath).Name;
        this._modelData = findModel(name) ?? findModel(alias) ?? JabraBudsModelList[0];
        this._log.info(`Model: ${this._modelData.name}`);

        this._initializeDeviceInfo();
        this._updateIcons();
        this._setupNoiseControlConfig();

        this._callbacks = {
            updateFirmware: this.updateFirmware.bind(this),
            updateBatteryProps: this.updateBatteryProps.bind(this),
            updateHearThrough: this.updateHearThrough.bind(this),
            updateEqGains: this.updateEqGains.bind(this),
            updateSidetone: this.updateSidetone.bind(this),
            updateButtonAction: this.updateButtonAction.bind(this),
        };

        const profile = {type: SppUUidType, uuid: SppUUid};
        this._socket = new JabraBudsSocket(this._devicePath, profileManager, profile,
            this._callbacks, this._modelData);
    }

    _initializeDeviceInfo() {
        const {eq, sidetone, buttonAction, budsIcon} = this._modelData;

        const features = [
            {key: 'alias', default: ''},
            {key: 'icon', default: budsIcon, persist: true},
            {key: 'fw-version', default: '', persist: true},
        ];

        if (eq) {
            features.push({key: 'eq-preset', default: 'neutral', persist: true});
            features.push({
                key: 'eq-custom', default: new Array(eq.bands).fill(0),
                persist: true,
            });
        }

        if (sidetone)
            features.push({key: 'sidetone', default: true, persist: true});

        if (buttonAction) {
            features.push({
                key: 'button-action', default: ButtonAction.VOICE_ASSISTANT,
                persist: true,
            });
        }

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: 'jabra-buds-list',
            devicePath: this._devicePath,
            features,
        });

        if (this._alias)
            this._devInfo.updateUI('alias', this._alias);

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'eq-preset': () => this._setEqPreset(),
            'eq-custom': () => this._setCustomEq(),
            'sidetone': () => this._setSidetone(),
            'button-action': () => this._setButtonAction(),
        };

        this._devInfoSignalId = this._devInfo.connect('update-device', (_info, feature) => {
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
            transparency: _('Transparency'),
        };
        const icons = {
            off: 'bbm-anc-off-symbolic',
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

    _toggle1ButtonClicked(index) {
        const mode = this._toggle1Modes?.[index - 1];
        if (!mode)
            return;

        this._props.toggle1State = index;
        this.dataHandler?.setProps(this._props);
        this._socket?.setHearThrough(mode === 'transparency' ? HearThrough.ON : HearThrough.OFF);
    }

    updateFirmware(version) {
        this._devInfo?.updateUI('fw-version', version);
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

    updateHearThrough(value) {
        const mode = Object.entries({
            off: HearThrough.OFF,
            transparency: HearThrough.ON,
        }).find(([, v]) => v === value)?.[0];

        const index = mode ? this._toggle1Modes?.indexOf(mode) ?? -1 : -1;
        if (index === -1) {
            this._log.info(`Unknown HearThrough value ${hexBytes(value)}`);
            return;
        }

        this._props.toggle1State = index + 1;
        this.dataHandler?.setProps(this._props);
    }

    updateEqGains(gains) {
        if (!this._eqInitialized) {
            this._eqInitialized = true;
            const presetId = Object.entries(this._modelData.eq?.presets ?? {}).find(([, preset]) =>
                preset.length === gains.length &&
                preset.every((g, i) => g === gains[i]))?.[0] ?? 'custom';

            this._devInfo?.updateUI('eq-preset', presetId);
        }

        this._devInfo?.updateUI('eq-custom', gains);
    }

    _setEqPreset() {
        // 'custom' has no gains of its own, it keeps the current ones
        const gains = this._modelData.eq.presets[this._devInfo.getValue('eq-preset')];
        if (!gains)
            return;

        this._devInfo.updateUI('eq-custom', gains);
        this._socket?.setEqGains(gains);
    }

    _setCustomEq() {
        this._socket?.setEqGains(this._devInfo.getValue('eq-custom'));
    }

    updateSidetone(enabled) {
        this._devInfo?.updateUI('sidetone', enabled);
    }

    _setSidetone() {
        this._socket?.setSidetone(this._devInfo.getValue('sidetone'));
    }

    updateButtonAction(action) {
        if (Object.values(ButtonAction).includes(action))
            this._devInfo?.updateUI('button-action', action);
        else
            this._log.info(`Unknown button action ${hexBytes(action)}`);
    }

    _setButtonAction() {
        this._socket?.setButtonAction(this._devInfo.getValue('button-action'));
    }

    _settingsButtonClicked() {
        if (!this._configureWindow) {
            this._configureWindow = new ConfigureWindow(this._devInfo, this._modelData);
            this._configureWindow.connect('close-request', () => {
                this._configureWindow = null;
                return false;
            });
        }
        this._configureWindow.present();
    }

    destroy() {
        this._configureWindow?.close();
        this._configureWindow = null;

        this._socket?.destroy();
        this._socket = null;

        if (this._dataHandlerId)
            this.dataHandler?.disconnect(this._dataHandlerId);
        this._dataHandlerId = null;
        this.dataHandler = null;

        if (this._devInfoSignalId)
            this._devInfo?.disconnect(this._devInfoSignalId);
        this._devInfoSignalId = null;
        this._devInfo = null;

        this._settings = null;
    }
});
