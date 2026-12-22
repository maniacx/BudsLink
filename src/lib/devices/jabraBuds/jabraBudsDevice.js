'use strict';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier, hexBytes} from '../logger.js';
import {
    buds2to1BatteryLevel, validateProperties, launchConfigureWindow, SppUUidType, SppUUid,
    isArrayEqual
} from '../deviceUtils.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {getBluezDeviceProxy} from '../../bluezDeviceProxy.js';
import {JabraBudsSocket} from './jabraBudsSocket.js';
import {JabraBudsModelList, HearThrough, ButtonAction} from './jabraBudsConfig.js';

export const DeviceTypeJabraBuds = 'jabraBuds';

const SettingsKey = 'jabra-buds-list';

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
        this._ignoreGsettingsChange = false;

        this._config = createConfig();
        this._props = createProperties();
        this._fwVersion = '';
        this._state = {};
        this._eqInitialized = false;

        const name = getBluezDeviceProxy(devicePath).Name;
        this._modelData = findModel(name) ?? findModel(alias) ?? JabraBudsModelList[0];
        this._log.info(`Model: ${this._modelData.name}`);

        this._initSettings();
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

    _initSettings() {
        const m = this._modelData;
        this._commonIcon = m.budsIcon;

        const defaults = {
            path: this._devicePath,
            modelId: m.name,
            alias: this._alias,
            icon: this._commonIcon,
            'fw-version': this._fwVersion,
            ...m.eq?.presets && {'eq-preset': 'neutral'},
            ...m.eq?.custom && {
                'eq-custom':
                    new Array(this._modelData.eq.bands).fill(0),
            },
            ...m.sidetone && {sidetone: true},
            ...m.buttonAction && {'button-action': ButtonAction.VOICE_ASSISTANT},
        };
        this._defaultsDeviceSettings = defaults;

        const devicesList = this._settings.get_strv(SettingsKey).map(JSON.parse);
        if (!devicesList.some(d => d.path === this._devicePath)) {
            devicesList.push(defaults);
            this._settings.set_strv(SettingsKey, devicesList.map(JSON.stringify));
        } else {
            validateProperties(this._settings, SettingsKey, devicesList, defaults,
                this._devicePath);
        }

        this._settingsItems = this._readSettingsItems();
        this._commonIcon = this._settingsItems['icon'];

        this._settingsHandlerId = this._settings.connect(`changed::${SettingsKey}`, () => {
            if (!this._ignoreGsettingsChange)
                this._onGsettingsChanged();
        });
    }

    _readSettingsItems() {
        const devicesList = this._settings.get_strv(SettingsKey).map(JSON.parse);
        return devicesList.find(d => d.path === this._devicePath) ?? null;
    }

    _writeSetting(key, value) {
        if (!this._settingsItems || this._settingsItems[key] === value)
            return;

        this._settingsItems[key] = value;
        this._ignoreGsettingsChange = true;
        const devicesList = this._settings.get_strv(SettingsKey).map(JSON.parse);
        const index = devicesList.findIndex(d => d.path === this._devicePath);
        if (index !== -1) {
            devicesList[index] = this._settingsItems;
            this._settings.set_strv(SettingsKey, devicesList.map(JSON.stringify));
        }
        this._ignoreGsettingsChange = false;
    }

    _onGsettingsChanged() {
        const items = this._readSettingsItems();
        if (!items)
            return;
        this._settingsItems = items;

        if (items['icon'] !== this._commonIcon) {
            this._commonIcon = items['icon'];
            this._updateIcons();
        }

        if ('eq-preset' in items && this._state['eq-preset'] !== undefined &&
                items['eq-preset'] !== this._state['eq-preset']) {
            const gains = this._modelData.eq?.presets?.[items['eq-preset']];
            if (gains) {
                this._state['eq-preset'] = items['eq-preset'];
                this._state['eq-custom'] = gains;
                this._socket?.setEqGains(gains);
            } else if (items['eq-preset'] === 'custom' && this._modelData.eq?.custom) {
                this._state['eq-preset'] = 'custom';
            }
        }

        if ('eq-custom' in items && this._state['eq-custom'] !== undefined &&
                !isArrayEqual(items['eq-custom'], this._state['eq-custom'])) {
            const gains = items['eq-custom'];
            this._state['eq-custom'] = items['eq-custom'];
            this._socket?.setEqGains(gains);
        }

        if ('sidetone' in items && this._state['sidetone'] !== undefined &&
                items['sidetone'] !== this._state['sidetone']) {
            this._state['sidetone'] = items['sidetone'];
            this._socket?.setSidetone(items['sidetone']);
        }

        if ('button-action' in items && this._state['button-action'] !== undefined &&
                items['button-action'] !== this._state['button-action']) {
            this._state['button-action'] = items['button-action'];
            this._socket?.setButtonAction(items['button-action']);
        }
    }

    _reportState(key, value) {
        if (!(key in this._defaultsDeviceSettings))
            return;

        this._state[key] = value;
        this._writeSetting(key, value);
    }

    _updateIcons() {
        this._config.commonIcon = this._commonIcon;
        this._config.albumArtIcon = this._commonIcon;
        this._config.battery1ShowOnDisconnect = true;
        this._config.showSettingsButton = true;

        if (this._modelData.batteryMultiple) {
            this._config.battery1Icon = `${this._commonIcon}-left`;
            this._config.battery2Icon = `${this._commonIcon}-right`;
            this._config.battery2ShowOnDisconnect = true;
        } else {
            this._config.battery1Icon = this._commonIcon;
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
                launchConfigureWindow(this._devicePath, DeviceTypeJabraBuds);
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
        this._fwVersion = version;
        this._writeSetting('fw-version', version);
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

            this._reportState('eq-preset', presetId);
        }

        this._reportState('eq-custom', gains);
    }

    updateSidetone(enabled) {
        this._reportState('sidetone', enabled);
    }

    updateButtonAction(action) {
        if (Object.values(ButtonAction).includes(action))
            this._reportState('button-action', action);
        else
            this._log.info(`Unknown button action ${hexBytes(action)}`);
    }

    destroy() {
        this._socket?.destroy();
        this._socket = null;

        if (this._dataHandlerId)
            this.dataHandler?.disconnect(this._dataHandlerId);
        this._dataHandlerId = null;
        this.dataHandler = null;

        if (this._settingsHandlerId)
            this._settings?.disconnect(this._settingsHandlerId);
        this._settingsHandlerId = null;
        this._settings = null;
    }
});
