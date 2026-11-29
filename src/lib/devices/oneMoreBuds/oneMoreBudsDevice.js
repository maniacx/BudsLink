'use strict';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier, hexBytes} from '../logger.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {SppUUidType, SppUUid} from '../deviceUtils.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {OneMoreBudsSocket} from './oneMoreBudsSocket.js';
import {OneMoreBudsModelList, ListenMode, EqPreset, ClickAction} from './oneMoreBudsConfig.js';

import {ConfigureWindow} from '../../../preferences/devices/oneMoreBuds/configureWindow.js';

export const DeviceTypeOneMoreBuds = 'oneMoreBuds';
const OneMoreVendorUUID = 'e6781ec0-bce6-11e5-8439-0002a5d5c51b';

/* The standard SPP serial UUID is shared by many vendors; detection must key
   off a 1MORE-specific suffix in the device alias so we do not claim Bose,
   Sony or generic serial devices. */
const OneMoreAliasPatterns = [
    /1MORE\s+Sono[Ff]low/i,
    /1MORE\s+S-31/i,
    /1MORE\s+S70/i,
    /1MORE\s+S51|ES603|EH603/i,
    /1MORE\s+Comfo[Ff]uds/i,
    /1MORE\s+Piston[Bb]uds/i,
    /1MORE\s+S20|S21|S22|S23|S25|S52/i,
    /1MORE\s+NANO/i,
    /1MORE\s+HQ20|HQ36|HQ51|HQ52/i,
    /1MORE\s+Z30/i,
    /1MORE\s+Aero/i,
    /1MORE\s+EVO|EH902/i,
    /1MORE\s+Neo|EO007/i,
];

export function isOneMoreBuds(bluezDeviceProxy, uuids) {
    const bluezProps = ['Name'];
    let supported = 'no';

    const hasUUID = uuid => uuids.some(u => u.toLowerCase() === uuid);

    if (!hasUUID(SppUUid) || !hasUUID(OneMoreVendorUUID))
        return {supported, bluezProps};

    const name = bluezDeviceProxy.Name;
    if (!name) {
        supported = 'pending';
        return {supported, bluezProps};
    }

    if (OneMoreAliasPatterns.some(p => p.test(name)))
        supported = 'yes';

    return {supported, bluezProps};
}

export const OneMoreBudsDevice = GObject.registerClass({
    GTypeName: 'BudsLink_OneMoreBudsDevice',
}, class OneMoreBudsDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, profileManager, updateDeviceMapCb) {
        super();

        const identifier = getDeviceIdentifier(devicePath);
        const tag = `OneMoreBudsDevice-${identifier}`;
        this._log = createLogger(tag);
        this._log.info('------------------- OneMoreBudsDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this.updateDeviceMapCb = updateDeviceMapCb;

        this._config = createConfig();
        this._props = createProperties();
        this._modelData = OneMoreBudsModelList[0];
        this._log.info(`Configuration: ${JSON.stringify(this._modelData, null, 2)}`);
        this._fwVersion = '';

        this._callbacks = {
            updateHandshake: this.updateHandshake.bind(this),
            updateBinauralInfo: this.updateBinauralInfo.bind(this),
            updateNoiseControl: this.updateNoiseControl.bind(this),
            updateEq: this.updateEq.bind(this),
            updateLdacMode: this.updateLdacMode.bind(this),
            updateDualDeviceMode: this.updateDualDeviceMode.bind(this),
            updateDoubleClick: this.updateDoubleClick.bind(this),
            updateTripleClick: this.updateTripleClick.bind(this),
        };

        this._config.showSettingsButton = true;

        this._initializeDeviceInfo();

        this._updateIcons();
        this._setupNoiseControlConfig();

        const profile = {type: SppUUidType, uuid: SppUUid};

        this._oneMoreBudsSocket = new OneMoreBudsSocket(
            this._devicePath,
            profileManager,
            profile,
            this._modelData,
            this._callbacks
        );
    }

    _initializeDeviceInfo() {
        const features = [
            {key: 'alias', default: this._alias, persist: true},
            {key: 'modelId', default: this._modelData.id[0], persist: true},
            {key: 'nome-model-name', default: this._modelData.name, persist: true},
            {key: 'icon', default: this._modelData.budsIcon, persist: true},
            {key: 'fw-version', default: '', persist: true},
        ];

        if (this._modelData.batteryCase)
            features.push({key: 'case', default: this._modelData.case, persist: true});

        if (this._modelData.equalizer)
            features.push({key: 'eq-preset', default: EqPreset.MUSIC, persist: true});

        if (this._modelData.ldac)
            features.push({key: 'ldac-mode', default: false, persist: true});

        if (this._modelData.dualDevice)
            features.push({key: 'dual-device-mode', default: false, persist: true});

        if (this._modelData.gestures) {
            features.push(
                {key: 'double-click', default: ClickAction.OFF, persist: true},
                {key: 'triple-click', default: ClickAction.OFF, persist: true}
            );
        }

        if (this._modelData.findMyBuds) {
            features.push(
                {key: 'ring-state', default: 'stopped', persist: true},
                {key: 'ring-state-left', default: 'stopped', persist: true}
            );
        }

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: 'one-more-buds-list',
            devicePath: this._devicePath,
            features,
        });

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'case': () => this._updateIcons(),
            'eq-preset': () => this._setEqPreset(),
            'ldac-mode': () => this._setLdacMode(),
            'dual-device-mode': () => this._setDualMode(),
            'double-click': () => this._setDoubleClick(),
            'triple-click': () => this._setTripleClick(),
            'ring-state': () => this._setRingMyBuds(),
            'ring-state-left': () => this._setRingMyBudsLeft(),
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

        this._config.toggle1Title = _('Noise Control');
        this._props.toggle1Visible = true;
        this._toggle1Modes = modes;

        const labels = {
            off: _('Off'),
            nc: _('Noise Cancellation'),
            ambient: _('Ambient Sound'),
        };

        const icons = {
            off: 'bbm-anc-off-symbolic.svg',
            nc: 'bbm-anc-on-symbolic.svg',
            ambient: 'bbm-transperancy-symbolic.svg',
        };

        for (let i = 1; i <= 4; i++) {
            this._config[`toggle1Button${i}Name`] = '';
            this._config[`toggle1Button${i}Icon`] = null;
        }

        modes.forEach((mode, index) => {
            const button = index + 1;
            this._config[`toggle1Button${button}Name`] = labels[mode] ?? mode;
            this._config[`toggle1Button${button}Icon`] = icons[mode] ?? null;
        });
    }

    _modeToListenValue(mode) {
        switch (mode) {
            case 'nc':
                return ListenMode.STRONG;
            case 'ambient':
                return ListenMode.TRANSPARENT;
            default:
                return ListenMode.OFF;
        }
    }

    _listenValueToMode(value) {
        switch (value) {
            case ListenMode.STRONG:
                return 'nc';
            case ListenMode.TRANSPARENT:
                return 'ambient';
            case ListenMode.OFF:
                return 'off';
            default:
                return null;
        }
    }

    _startConfiguration(battInfo) {
        const bat1level = battInfo.battery1Level ?? 0;
        const bat2level = battInfo.battery2Level ?? 0;
        const bat3level = battInfo.battery3Level ?? 0;

        if (bat1level <= 0 && bat2level <= 0 && bat3level <= 0)
            return;

        this._battInfoRecieved = true;

        this.dataHandler = new DataHandler(this._config, this._props);

        this.updateDeviceMapCb(this._devicePath, this.dataHandler);

        this._dataHandlerId = this.dataHandler.connect(
            'ui-action', (o, command, value) => {
                if (command === 'toggle1State')
                    this._toggle1ButtonClicked(value);

                if (command === 'settingsButtonClicked')
                    this._settingsButtonClicked();
            }
        );
    }

    /* The battery levels are reported by the 0x4E binaural-info reply rounded
       to the nearest ten by the firmware. The left and right fields mirror the
       same physical pack on over-ear models; prefer the highest sane value.
       Firmware version is embedded as "x.y.z" in payload[1..3]. */
    updateBinauralInfo(payload) {
        if (payload.length < 10)
            return;

        const left = payload[4];
        const right = payload[8];
        const level = Math.max(left, right);

        const status = val => val >= 1 && val <= 100
            ? 'discharging' : 'disconnected';

        this._battInfo = {
            battery1Level: level,
            battery1Status: status(level),
        };

        this.updateBatteryProps(this._battInfo);

        const fwBytes = [payload[1], payload[2], payload[3]];
        if (fwBytes.some(b => b > 0))
            this.updateFirmware(fwBytes.join('.'));
    }

    /* The 0x4D reply carries a 16-byte license string. */
    updateHandshake(payload) {
        if (payload.length < 17)
            return;

        const bytes = payload.slice(1, 17);
        const license = String.fromCharCode(...bytes).replace(/[^\x20-\x7E]/g, '');
        this._log.info(`License: ${license}`);
    }

    updateBatteryProps(props) {
        this._props = {...this._props, ...props};

        if (!this._modelData)
            return;

        if (props.battery1Level >= 1 && props.battery1Level <= 100)
            this._props.computedBatteryLevel = props.battery1Level;

        this._log.info(`Battery INFO: ${JSON.stringify(props)}`);

        if (!this._battInfoRecieved)
            this._startConfiguration(props);

        this.dataHandler?.setProps(this._props);
    }

    updateFirmware(fwVersion) {
        this._devInfo?.updateUI('fw-version', fwVersion);
    }

    updateNoiseControl(value) {
        this._log.info(`updateNoiseControl value: ${hexBytes(value)}`);

        const mode = this._listenValueToMode(value);
        if (!mode || !this._toggle1Modes)
            return;

        const index = this._toggle1Modes.indexOf(mode);
        if (index === -1)
            return;

        this._props.toggle1State = index + 1;
        this.dataHandler?.setProps(this._props);
    }

    updateEq(preset) {
        this._log.info(`updateEq preset: ${hexBytes(preset)}`);
        this._devInfo?.updateUI('eq-preset', preset);
    }

    _setEqPreset() {
        const preset = this._devInfo.getValue('eq-preset');
        this._oneMoreBudsSocket?.setEqPreset(preset);
    }

    updateLdacMode(value) {
        this._log.info(`updateLdacMode value: ${hexBytes(value)}`);
        const enabled = value === 0x02;
        this._devInfo?.updateUI('ldac-mode', enabled);
    }

    _setLdacMode() {
        const enabled =  this._devInfo.getValue('ldac-mode');
        this._oneMoreBudsSocket?.setLdacMode(enabled);
    }

    updateDualDeviceMode(value) {
        this._log.info(`updateDualDeviceMode value: ${hexBytes(value)}`);
        const enabled = value === 0x01;
        this._devInfo?.updateUI('dual-device-mode', enabled);
    }

    _setDualMode() {
        const enabled =  this._devInfo.getValue('dual-device-mode');
        this._oneMoreBudsSocket?.setDualDeviceMode(enabled);
    }

    updateDoubleClick(action) {
        this._log.info(`updateDoubleClick: ${hexBytes(action)}`);
        this._devInfo?.updateUI('double-click', action);
    }

    _setDoubleClick() {
        const action = this._devInfo.getValue('double-click');
        this._oneMoreBudsSocket?.setDoubleClick(action);
    }

    updateTripleClick(action) {
        this._log.info(`updateTripleClick: ${hexBytes(action)}`);
        this._devInfo?.updateUI('triple-click', action);
    }

    _setTripleClick() {
        const action = this._devInfo.getValue('triple-click');
        this._oneMoreBudsSocket?.setTripleClick(action);
    }

    _setRingMyBuds() {
        const state = this._devInfo.getValue('ring-state');

        if (state === 'stopped')
            this._oneMoreBudsSocket?.findStop();
        else if (state === 'playing')
            this._oneMoreBudsSocket?.findRight();
    }

    _setRingMyBudsLeft() {
        const state = this._devInfo.getValue('ring-state-left');

        if (state === 'stopped')
            this._oneMoreBudsSocket?.findStop();
        else if (state === 'playing')
            this._oneMoreBudsSocket?.findLeft();
    }

    _toggle1ButtonClicked(index) {
        const mode = this._toggle1Modes?.[index - 1];
        if (!mode)
            return;

        const value = this._modeToListenValue(mode);
        this._props.toggle1State = index;
        this.dataHandler?.setProps(this._props);
        this._oneMoreBudsSocket?.setNoiseControl(value);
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

        this._oneMoreBudsSocket?.destroy();
        this._oneMoreBudsSocket = null;

        if (this._devInfoSignalId)
            this._devInfo?.disconnect(this._devInfoSignalId);
        this._devInfoSignalId = null;
        this._devInfo = null;

        if (this._dataHandlerId)
            this.dataHandler?.disconnect(this._dataHandlerId);
        this._dataHandlerId = null;
        this.dataHandler = null;

        this._settings = null;
        this._battInfoRecieved = false;
    }
});
