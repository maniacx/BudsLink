'use strict';

import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier} from '../logger.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {buds2to1BatteryLevel} from '../deviceUtils.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {GfpsSocket} from './gfpsSocket.js';
import {DeviceTypeGfps, GfpsUUID, ANCMode} from './gfpsConfig.js';

import {ConfigureWindow} from '../../../preferences/devices/gfps/configureWindow.js';

export {DeviceTypeGfps};

export function isGfps(dev) {
    // Bypass true Google Pixel Buds so that GoogleBudsDevice (libmaestro) handles them
    if (dev.uuids.includes('25e97ff7-24ce-4c4c-8951-f764a708f7b5'))
        return false;

    return dev.uuids.includes(GfpsUUID);
}

export const GfpsDevice = GObject.registerClass({
    GTypeName: 'BudsLink_GfpsDevice',
}, class GfpsDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, profileManager, updateDeviceMapCb) {
        super();
        const identifier = getDeviceIdentifier(devicePath);
        const tag = `GfpsDevice-${identifier}`;
        this._log = createLogger(tag);
        this._log.info('------------------- GfpsDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this.updateDeviceMapCb = updateDeviceMapCb;
        this._settableToggles = null;

        this._config = createConfig();
        this._props = createProperties();

        this._callbacks = {
            updateInitDevice: this.updateInitDevice.bind(this),
            updateBatteryProps: this.updateBatteryProps.bind(this),
            updateNoiseControl: this.updateNoiseControl.bind(this),
        };

        const profile = {type: DeviceTypeGfps, uuid: GfpsUUID};

        this._gfpsSocket = new GfpsSocket(
            this._devicePath,
            profileManager,
            profile,
            this._callbacks
        );
    }

    updateInitDevice(battType) {
        this._hasMultipleBatteries = battType !== 1;
        this._config.battery1ShowOnDisconnect = true;
        this._config.battery2ShowOnDisconnect = this._hasMultipleBatteries;
        this._config.showSettingsButton = true;
        this._initializeDeviceInfo();
        this._updateIcons();
        this._addToggle1Button();
        this._startConfiguration();
    }

    _initializeDeviceInfo() {
        const features = [
            {key: 'alias', default: this._alias, persist: true},
            {
                key: 'icon', default: this._hasMultipleBatteries ? 'earbuds' : 'headphone1',
                persist: true,
            },
        ];

        if (this._hasMultipleBatteries)
            features.push({key: 'case', default: 'case-normal', persist: true});

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: 'gfps-list',
            devicePath: this._devicePath,
            features,
        });

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'case': () => this._updateIcons(),
        };

        this._devInfoSignalId = this._devInfo.connect('update-device', (info, feature) => {
            featureCallbacks[feature]?.();
        });
    }

    _updateIcons() {
        const commonIcon = this._devInfo.getValue('icon');
        this._config.commonIcon = commonIcon;
        this._config.albumArtIcon = commonIcon;
        if (this._hasMultipleBatteries) {
            this._config.battery1Icon = `${commonIcon}-left`;
            this._config.battery2Icon = `${commonIcon}-right`;
            this._config.battery3Icon = this._devInfo.getValue('case');
        } else {
            this._config.battery1Icon = commonIcon;
        }

        this.dataHandler?.setConfig(this._config);
    }

    _addToggle1Button() {
        this._config.toggle1Title = _('Noise Control');
        this._config.toggle1Button1Icon = 'bbm-anc-off-symbolic';
        this._config.toggle1Button1Name = _('Off');
        this._config.toggle1Button2Icon = 'bbm-anc-on-symbolic';
        this._config.toggle1Button2Name = _('Noise Cancellation');
        this._props.toggle1Visible = false;
    }

    _updateAncConfig(settableToggles) {
        const modes = [
            {
                key: 'off',
                mode: ANCMode.OFF,
                icon: 'bbm-anc-off-symbolic',
                label: _('Off'),
            },
            {
                key: 'transparency',
                mode: ANCMode.TRANSPARENCY,
                icon: 'bbm-transperancy-symbolic',
                label: _('Transparency'),
            },
            {
                key: 'adaptive',
                mode: ANCMode.ADAPTIVE,
                icon: 'bbm-adaptive-symbolic',
                label: _('Adaptive'),
            },
            {
                key: 'anc',
                mode: ANCMode.ANC_ON,
                icon: 'bbm-anc-on-symbolic',
                label: _('Noise Cancellation'),
            },
        ];

        this._toggle1ButtonToAncMode = [];

        for (let i = 1; i <= 4; i++) {
            this._config[`toggle1Button${i}Icon`] = '';
            this._config[`toggle1Button${i}Name`] = '';
            this._toggle1ButtonToAncMode[i] = null;
        }

        let index = 1;

        for (const entry of modes) {
            if (!(settableToggles & entry.mode))
                continue;

            this._config[`toggle1Button${index}Icon`] = entry.icon;
            this._config[`toggle1Button${index}Name`] = entry.label;

            this._toggle1ButtonToAncMode[index] = entry.mode;

            index++;
        }

        this._props.toggle1Visible = index > 2;
    }

    _startConfiguration() {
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

    updateBatteryProps(props) {
        this._props = {...this._props, ...props};
        this._props.computedBatteryLevel = buds2to1BatteryLevel(props);
        this.dataHandler?.setProps(this._props);
    }

    updateNoiseControl(mode, settableToggles) {
        if (this._settableToggles !== settableToggles) {
            this._settableToggles = settableToggles;
            this._updateAncConfig(settableToggles);
            this.dataHandler?.setConfig(this._config);
            this.dataHandler?.setProps(this._props);
        }

        if (mode !== null)
            this._ancMode = mode;

        let toggleIndex =
        this._toggle1ButtonToAncMode?.findIndex(v => v === this._ancMode);

        if (toggleIndex < 0)
            toggleIndex = 0;

        this._props.toggle1State = toggleIndex;

        this.dataHandler?.setProps(this._props);
    }

    _toggle1ButtonClicked(index) {
        const ancMode = this._toggle1ButtonToAncMode?.[index];

        if (ancMode == null)
            return;

        this._props.toggle1State = index;
        this.dataHandler?.setProps(this._props);

        this._gfpsSocket?.sendAncState(ancMode);
    }

    _settingsButtonClicked() {
        if (this._configureWindow) {
            this._configureWindow.present();
        } else {
            this._configureWindow = new ConfigureWindow(this._devInfo, this._hasMultipleBatteries);
            this._configureWindow.connect('close-request', () => {
                this._configureWindow = null;
            });
            this._configureWindow.present();
        }
    }

    destroy() {
        this._configureWindow?.close();
        this._configureWindow = null;

        this._gfpsSocket?.destroy();
        this._gfpsSocket = null;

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
