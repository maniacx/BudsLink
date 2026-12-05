'use strict';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier} from '../logger.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {buds2to1BatteryLevel} from '../deviceUtils.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {GoogleBudsSocket} from './googleBudsSocket.js';
import {
    AncState, DeviceTypeGoogleBuds, EqPreset, MaestroUUID, eqPresetForBands
} from './googleBudsConfig.js';

import {ConfigureWindow} from '../../../preferences/devices/googleBuds/configureWindow.js';

export {DeviceTypeGoogleBuds};

export function isGoogleBuds(dev) {
    return dev.uuids.includes(MaestroUUID);
}

export const GoogleBudsDevice = GObject.registerClass({
    GTypeName: 'BudsLink_GoogleBudsDevice',
}, class GoogleBudsDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, profileManager, updateDeviceMapCb) {
        super();
        const identifier = getDeviceIdentifier(devicePath);
        const tag = `GoogleBudsDevice-${identifier}`;
        this._log = createLogger(tag);
        this._log.info('------------------- GoogleBudsDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this.updateDeviceMapCb = updateDeviceMapCb;

        this._battInfoRecieved = false;
        this._config = createConfig();
        this._props = createProperties();

        this._callbacks = {
            updateFirmwareInfo: this.updateFirmwareInfo.bind(this),
            updateBatteryProps: this.updateBatteryProps.bind(this),
            updateAncState: this.updateAncState.bind(this),
            updateAncGestureLoop: this.updateAncGestureLoop.bind(this),
            updateVolumeEqEnable: this.updateVolumeEqEnable.bind(this),
            updateEq: this.updateEq.bind(this),
            updateLastSavedEq: this.updateLastSavedEq.bind(this),
        };

        this._initialize(profileManager);
    }

    _initialize(profileManager) {
        this._commonIcon = 'earbuds';
        this._caseIcon = 'case-oval';

        this._config.battery1ShowOnDisconnect = true;
        this._config.battery2ShowOnDisconnect = true;
        this._config.showSettingsButton = true;
        this._initializeDeviceInfo();
        this._updateAncConfig();
        this._updateIcons();

        const profile = {type: DeviceTypeGoogleBuds, uuid: MaestroUUID};

        this._googleBudsSocket = new GoogleBudsSocket(
            this._devicePath,
            profileManager,
            profile,
            this._callbacks
        );
    }

    _initializeDeviceInfo() {
        const features = [
            {key: 'alias', default: this._alias, persist: true},
            {key: 'name', default: 'Pixel Buds', persist: true},
            {key: 'icon', default: 'earbuds', persist: true},
            {key: 'case', default: 'case-oval', persist: true},
            {key: 'fw-version', default: this._fwVersion, persist: true},
            {key: 'volume-eq', default: false, persist: true},
            {key: 'eq-preset', default: EqPreset.CUSTOM, persist: true},
            {key: 'eq-custom', default: [0, 0, 0, 0, 0], persist: true},
            {key: 'eq-last-saved', default: [0, 0, 0, 0, 0], persist: true},
        ];

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: 'google-buds-list',
            devicePath: this._devicePath,
            features,
        });

        if (this._alias)
            this._devInfo.updateUI('alias', this._alias);

        if (this._fwVersion)
            this._devInfo.updateUI('fw-version', this._fwVersion);

        this._eqPreset = this._devInfo.getValue('eq-preset');
        this._eqCustom = this._devInfo.getValue('eq-custom');
        this._eqLastSaved = this._devInfo.getValue('eq-last-saved');

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'case': () => this._updateIcons(),
            'volume-eq': () => this._setVolumeEqEnable(),
            'eq-custom': () => this._setEq(),
        };

        this._devInfoSignalId = this._devInfo.connect('update-device', (info, feature) => {
            featureCallbacks[feature]?.();
        });
    }

    _updateIcons() {
        const commonIcon = this._devInfo.getValue('icon');
        this._config.commonIcon = commonIcon;
        this._config.albumArtIcon = commonIcon;
        this._config.battery1Icon = `${commonIcon}-left`;
        this._config.battery2Icon = `${commonIcon}-right`;
        this._config.battery3Icon = this._devInfo.getValue('case');
        this.dataHandler?.setConfig(this._config);
    }

    _updateAncConfig(enabledModes = {off: true, aware: true, active: true, adaptive: false}) {
        this._ancEnabledModes = {...enabledModes};
        this._config.toggle1Title = _('Noise Control');

        for (let i = 1; i <= 4; i++) {
            this._config[`toggle1Button${i}Icon`] = null;
            this._config[`toggle1Button${i}Name`] = '';
        }

        const modes = [
            {
                enabled: enabledModes.off,
                state: AncState.OFF,
                icon: 'bbm-anc-off-symbolic',
                name: _('Off'),
            },
            {
                enabled: enabledModes.aware,
                state: AncState.AWARE,
                icon: 'bbm-transperancy-symbolic',
                name: _('Transparency'),
            },
            {
                enabled: enabledModes.active,
                state: AncState.ACTIVE,
                icon: 'bbm-anc-on-symbolic',
                name: _('Noise Cancellation'),
            },
            {
                enabled: enabledModes.adaptive,
                state: AncState.ADAPTIVE,
                icon: 'bbm-adaptive-symbolic',
                name: _('Adaptive'),
            },
        ];

        this._toggle1ButtonToAncState = {};
        let button = 1;

        for (const mode of modes) {
            if (!mode.enabled)
                continue;

            this._config[`toggle1Button${button}Icon`] = mode.icon;
            this._config[`toggle1Button${button}Name`] = mode.name;
            this._toggle1ButtonToAncState[button] = mode.state;
            button++;
        }

        this._ancStateToToggle1Button = Object.fromEntries(
            Object.entries(this._toggle1ButtonToAncState)
                .map(([button, state]) => [state, Number(button)])
        );

        if (this._props.toggle1State &&
                !this._toggle1ButtonToAncState[this._props.toggle1State])
            this._props.toggle1State = 0;

        this.dataHandler?.setConfig(this._config);
    }

    updateAncGestureLoop(gestureLoop) {
        const enabledModes = {
            off: true,
            aware: true,
            active: true,
            adaptive: gestureLoop.adaptive || this._ancState === AncState.ADAPTIVE,
        };
        this._updateAncConfig(enabledModes);
    }

    _startConfiguration(battInfo) {
        const bat1level = battInfo.battery1Level  ?? 0;
        const bat2level = battInfo.battery2Level  ?? 0;
        const bat3level = battInfo.battery3Level  ?? 0;

        if (bat1level <= 0 && bat2level <= 0 && bat3level <= 0)
            return;

        this._battInfoRecieved = true;
        this._props.toggle1Visible = true;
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

    updateFirmwareInfo(fwVersions) {
        const arr = fwVersions ?? [];

        if (arr.length === 0)
            return;


        let best = arr[0];
        let bestCount = 0;

        for (const v of arr) {
            const count = arr.filter(x => x === v).length;

            if (count > bestCount) {
                best = v;
                bestCount = count;
            }
        }

        const allSame = arr.every(v => v === arr[0]);

        this._fwVersion = best;
        this._devInfo?.updateUI('fw-version', best);

        if (allSame)
            this._log.info(`Firmware: ${best}`);
        else
            this._log.info(`Firmware mismatch: ${arr.join(', ')} -> using ${best}`);
    }

    updateBatteryProps(props) {
        this._props = {...this._props, ...props};
        this._props.computedBatteryLevel = buds2to1BatteryLevel(this._props);

        if (!this._battInfoRecieved)
            this._startConfiguration(this._props);

        this.dataHandler?.setProps(this._props);
    }

    updateAncState(ancState) {
        this._ancState = ancState;
        if (ancState === AncState.ADAPTIVE && !this._ancStateToToggle1Button?.[ancState])
            this._updateAncConfig({...this._ancEnabledModes, adaptive: true});

        const toggleState = this._ancStateToToggle1Button?.[ancState] ?? 0;
        this._props.toggle1State = toggleState;
        this.dataHandler?.setProps(this._props);
    }

    updateVolumeEqEnable(enabled) {
        this._devInfo?.updateUI('volume-eq', enabled);
    }

    _setVolumeEqEnable() {
        const enabled = this._devInfo.getValue('volume-eq');
        this._googleBudsSocket?.setVolumeEqEnable(enabled);
    }

    updateEq(eqBands) {
        const roundedBands = eqBands.map(value => Math.round(value));
        const preset = this._eqPresetForBands(roundedBands);
        if (this._eqPreset === preset &&
                JSON.stringify(this._eqCustom) === JSON.stringify(roundedBands))
            return;

        this._eqPreset = preset;
        this._eqCustom = roundedBands;

        this._devInfo?.updateUI('eq-preset', preset);
        this._devInfo?.updateUI('eq-custom', roundedBands);
    }

    updateLastSavedEq(eqBands) {
        const roundedBands = eqBands.map(value => Math.round(value));
        const lastSavedChanged =
            JSON.stringify(this._eqLastSaved) !== JSON.stringify(roundedBands);

        this._eqLastSaved = roundedBands;
        const preset = this._eqPresetForBands(this._eqCustom);

        if (!lastSavedChanged && this._eqPreset === preset)
            return;

        this._eqPreset = preset;

        this._devInfo?.updateUI('eq-last-saved', roundedBands);
        this._devInfo?.updateUI('eq-preset', preset);
    }

    _eqPresetForBands(eqBands) {
        const staticPreset = eqPresetForBands(eqBands);
        if (staticPreset !== EqPreset.CUSTOM)
            return staticPreset;

        if (JSON.stringify(eqBands) === JSON.stringify(this._eqLastSaved))
            return EqPreset.LAST_SAVED;

        return EqPreset.CUSTOM;
    }

    _setEq() {
        const eqCustom = this._devInfo.getValue('eq-custom');
        this._googleBudsSocket?.setEq(eqCustom);
    }

    _toggle1ButtonClicked(index) {
        const ancState = this._toggle1ButtonToAncState?.[index];
        if (!ancState)
            return;

        this._props.toggle1State = index;
        this.dataHandler?.setProps(this._props);
        this._googleBudsSocket?.setAncState(ancState);
    }

    _settingsButtonClicked() {
        if (this._configureWindow) {
            this._configureWindow.present();
        } else {
            this._configureWindow = new ConfigureWindow(this._devInfo);
            this._configureWindow.connect('close-request', () => {
                this._configureWindow = null;
            });
            this._configureWindow.present();
        }
    }

    destroy() {
        this._configureWindow?.close();
        this._configureWindow = null;

        this._googleBudsSocket?.destroy();
        this._googleBudsSocket = null;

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
