'use strict';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier, hexBytes} from '../logger.js';
import {buds2to1BatteryLevel} from '../deviceUtils.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {MediaController} from '../mediaController.js';
import {EdifierBudsSocket} from './edifierBudsSocket.js';
import {
    EdifierBudsModelList, EdifierManufacturerId, AncMode
} from './edifierBudsConfig.js';

import {ConfigureWindow} from '../../../preferences/devices/edifierBuds/configureWindow.js';

export const DeviceTypeEdifierBuds = 'edifierBuds';

/* Vendor SPP record present on the classic (audio) device. It is the only
   Edifier marker BlueZ exposes there, so detection keys off it — the actual
   control channel is the LE peer located by EdifierBudsSocket. */
const EdifierSppUUID = 'edf00000-edfe-dfed-fedf-edfedfedfedf';

/* Characteristics of the LE control service (ProductRead/WriteUuid). */
const EdifierGattNotifyUUID = '48090001-1a48-11e9-ab14-d663bd873d93';
const EdifierGattWriteUUID = '48090002-1a48-11e9-ab14-d663bd873d93';

export function isEdifierBuds(dev) {
    return dev.uuids.includes(EdifierSppUUID);
}

export const EdifierBudsDevice = GObject.registerClass({
    GTypeName: 'BudsLink_EdifierBudsDevice',
}, class EdifierBudsDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, _profileManager, updateDeviceMapCb) {
        super();
        const identifier = getDeviceIdentifier(devicePath);
        this._log = createLogger(`EdifierBudsDevice-${identifier}`);
        this._log.info('------------------- EdifierBudsDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this.updateDeviceMapCb = updateDeviceMapCb;

        this._config = createConfig();
        this._props = createProperties();
        this._modelData = null;
        this._fwVersion = '';
        this._noiseControlLevel = 0;

        this._callbacks = {
            modelIntialized: this.modelIntialized.bind(this),
            updateFirmware: this.updateFirmware.bind(this),
            updateBatteryProps: this.updateBatteryProps.bind(this),
            updateNoiseControl: this.updateNoiseControl.bind(this),
            updateInEarSetting: this.updateInEarSetting.bind(this),
            updateGameMode: this.updateGameMode.bind(this),
        };

        const searchUuids = EdifierBudsModelList.flatMap(
            model => model.searchUuids ?? []);

        const gattProfile = {
            type: DeviceTypeEdifierBuds,
            serviceUuids: searchUuids,
            notifyUuids: [EdifierGattNotifyUUID],
            writeUuid: EdifierGattWriteUUID,
            manufacturerId: EdifierManufacturerId,
            peerNamePrefix: 'EDIFIER',
        };

        this._edifierBudsSocket = new EdifierBudsSocket(
            this._devicePath, gattProfile, this._callbacks);
    }

    modelIntialized(modelData, modelId) {
        this._modelData = modelData;

        this._log.info(`Configuration: ${JSON.stringify(this._modelData, null, 2)}`);

        this._config.battery1ShowOnDisconnect = true;
        this._config.showSettingsButton = true;


        this._initializeDeviceInfo(modelId);
        this._updateIcons();
        this._setupNoiseControlConfig();
    }

    _initializeDeviceInfo(modelId) {
        const features = [
            {key: 'modelId', default: modelId, persist: true},
            {key: 'alias', default: this._alias, persist: true},
            {key: 'icon', default: this._modelData.budsIcon, persist: true},
            {key: 'fw-version', default: this._fwVersion, persist: true},
        ];

        if (this._modelData.batteryCase)
            features.push({key: 'case', default: this._modelData.case, persist: true});

        if (this._modelData.inEarDetection) {
            features.push(
                {key: 'in-ear-setting', default: false, persist: true},
                {key: 'wear-detection-mode', default: 1, persist: true}
            );
        }

        if (this._modelData.gameMode)
            features.push({key: 'game-mode', default: false, persist: true});

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: 'edifier-buds-list',
            devicePath: this._devicePath,
            features,
        });

        if (this._fwVersion)
            this._devInfo?.updateUI('fw-version', this._fwVersion);

        if (this._modelData.inEarDetection) {
            this._inEarSetting = this._devInfo.getValue('in-ear-setting');
            this._wearDetectionMode = this._devInfo.getValue('wear-detection-mode');
        }

        if (this._modelData.gameMode)
            this._gameMode = this._devInfo.getValue('game-mode');

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'case': () => this._updateIcons(),
            'in-ear-setting': () => this._setInEarSetting(),
            'wear-detection-mode': () => this._configureMediaController(),
            'game-mode': () => this._setGameMode(),
        };

        this._devInfoSignalId = this._devInfo.connect('update-device', (info, feature) => {
            featureCallbacks[feature]?.();
        });
    }

    _configureMediaController() {
        const wearDetectionMode = this._devInfo.getValue('wear-detection-mode');
        const inEarSettings = this._devInfo.getValue('in-ear');
        const enableMediaController = wearDetectionMode !== 0 && inEarSettings;

        if (enableMediaController && !this._mediaController) {
            this._mediaController = new MediaController(this._settings, this._devicePath);

            this._mediaHandlerId = this._mediaController.connect(
                'notify::output-is-a2dp', () => {
                    this._outputIsA2dp = this._mediaController.output_is_a2dp;
                }
            );
            this._outputIsA2dp = this._mediaController.output_is_a2dp;
        } else if (!enableMediaController) {
            if (this._mediaHandlerId) {
                this._mediaController?.disconnect(this._mediaHandlerId);
                this._mediaHandlerId = null;
            }
            this._mediaController?.destroy();
            this._mediaController = null;
        }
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
        } else {
            this._config.battery1Icon = commonIcon;
        }

        if (this._modelData.batteryCase)
            this._config.battery3Icon = this._devInfo.getValue('case');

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

    _modeToAncValue(mode) {
        switch (mode) {
            case 'nc':
                return AncMode.NOISE_CANCELLING;
            case 'ambient':
                return AncMode.AMBIENT_SOUND;
            default:
                return AncMode.OFF;
        }
    }

    _ancValueToMode(value) {
        switch (value) {
            case AncMode.NOISE_CANCELLING:
                return 'nc';
            case AncMode.AMBIENT_SOUND:
                return 'ambient';
            case AncMode.OFF:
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

    updateBatteryProps(props) {
        this._props = {...this._props, ...props};

        if (!this._modelData)
            return;

        if (!this._modelData.batteryMultiple)
            this._props.computedBatteryLevel = props.battery1Level;
        else
            this._props.computedBatteryLevel = buds2to1BatteryLevel(props);

        this._log.info(`Battery INFO: ${JSON.stringify(props)}`);

        if (!this._battInfoRecieved &&
                (props.battery1Level > 0 && props.battery1Status !== 'disconnected' ||
                 props.battery2Level > 0 && props.battery2Status !== 'disconnected'))
            this._startConfiguration(props);

        this.dataHandler?.setProps(this._props);
    }

    updateFirmware(fwVersion) {
        this._fwVersion = fwVersion;
        this._devInfo?.updateUI('fw-version', fwVersion);
    }

    updateNoiseControl(value, level) {
        this._log.info(`updateNoiseControl value: ${hexBytes(value)} level: ${level}`);

        const mode = this._ancValueToMode(value);
        if (!mode || !this._toggle1Modes)
            return;

        const index = this._toggle1Modes.indexOf(mode);
        if (index === -1)
            return;

        this._noiseControlLevel = level;
        this._props.toggle1State = index + 1;
        this.dataHandler?.setProps(this._props);
    }

    _toggle1ButtonClicked(index) {
        const mode = this._toggle1Modes?.[index - 1];
        if (!mode)
            return;

        this._props.toggle1State = index;
        this.dataHandler?.setProps(this._props);
        this._edifierBudsSocket?.setNoiseControl(this._modeToAncValue(mode));
    }

    updateInEarSetting(enable) {
        this._log.info(`updateInEarSetting enable: ${enable}`);
        this._devInfo?.updateUI('in-ear-setting', enable);
        this._configureMediaController();
    }

    _setInEarSetting() {
        const inEarSetting = this._devInfo.getValue('in-ear-setting');
        this._edifierBudsSocket?.setInEarDetection(inEarSetting);
        this._configureMediaController();
    }

    _setWearDetectionMode() {
        this._configureMediaController();
    }

    updateGameMode(enable) {
        this._log.info(`updateGameMode enable: ${enable}`);
        this._devInfo?.updateUI('game-mode', enable);
    }

    _setGameMode() {
        const gameMode = this._devInfo.getValue('game-mode');
        this._edifierBudsSocket?.setGameMode(gameMode);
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

        this._edifierBudsSocket?.destroy();
        this._edifierBudsSocket = null;

        if (this._dataHandlerId)
            this.dataHandler?.disconnect(this._dataHandlerId);
        this._dataHandlerId = null;
        this.dataHandler = null;

        if (this._devInfoSignalId)
            this._devInfo?.disconnect(this._devInfoSignalId);
        this._devInfoSignalId = null;
        this._devInfo = null;

        if (this._mediaHandlerId)
            this._mediaController?.disconnect(this._mediaHandlerId);
        this._mediaHandlerId = null;
        this._mediaController?.destroy();
        this._mediaController = null;

        this._settings = null;
        this._battInfoRecieved = false;
    }
});
