'use strict';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier, hexBytes} from '../logger.js';
import {buds2to1BatteryLevel, isArrayEqual} from '../deviceUtils.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {MediaController} from '../mediaController.js';
import {SenhBudsSocket} from './senhBudsSocket.js';
import {CodecMap, PeqFilterType} from './senhBudsConfig.js';
import {BtDeviceState, DeviceManagementAction} from '../commonEmuns.js';

import {ConfigureWindow} from '../../../preferences/devices/senhBuds/configureWindow.js';

export const DeviceTypeSenhBuds = 'senhBuds';

const SenhBudsUUID = 'a2129ff3-081b-4c45-8afe-469d9c4842ec';

export function isSenhBuds(dev) {
    return dev.uuids.includes(SenhBudsUUID);
}

export const SenhBudsDevice = GObject.registerClass({
    GTypeName: 'BudsLink_SenhBudsDevice',
}, class SenhBudsDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, profileManager, updateDeviceMapCb) {
        super();
        const identifier = getDeviceIdentifier(devicePath);
        const tag = `SenhBudsDevice-${identifier}`;
        this._log = createLogger(tag);
        this._log.info('------------------- SenhBudsDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this.updateDeviceMapCb = updateDeviceMapCb;
        this._deviceInfo = [];
        this._pendingBTOperations = new Map();

        this._config = createConfig();
        this._props = createProperties();
        this._modelData = null;
        this._fwVersion = '';
        this._serialNo = '';
        this._bothBudsInEar = null;
        this._budInEar = null;

        this._callbacks = {
            modelIntialized: this.modelIntialized.bind(this),
            updateFirmware: this.updateFirmware.bind(this),
            updateSerial: this.updateSerial.bind(this),
            updateBatteryProps: this.updateBatteryProps.bind(this),
            updateInEarStatus: this.updateInEarStatus.bind(this),
            updateNoiseControl: this.updateNoiseControl.bind(this),
            updateNoiseControlMode: this.updateNoiseControlMode.bind(this),
            updateAncTransparencyLevel: this.updateAncTransparencyLevel.bind(this),
            updateAudioMode: this.updateAudioMode.bind(this),
            updateEqBand: this.updateEqBand.bind(this),
            updateBassBoost: this.updateBassBoost.bind(this),
            updatePeqFreq: this.updatePeqFreq.bind(this),
            updatePeqGain: this.updatePeqGain.bind(this),
            updatePeqQ: this.updatePeqQ.bind(this),
            updatePeqFilter: this.updatePeqFilter.bind(this),
            updatePeqPreGain: this.updatePeqPreGain.bind(this),
            updateCrossfeed: this.updateCrossfeed.bind(this),
            updateSideTone: this.updateSideTone.bind(this),
            updateComfortCall: this.updateComfortCall.bind(this),
            updateTransPause: this.updateTransPause.bind(this),
            updateInEarSetting: this.updateInEarSetting.bind(this),
            updateSmartPause: this.updateSmartPause.bind(this),
            updateAutoAnswer: this.updateAutoAnswer.bind(this),
            updateAutoPowerOff: this.updateAutoPowerOff.bind(this),
            updateCodec: this.updateCodec.bind(this),
            updatePairedDevMax: this.updatePairedDevMax.bind(this),
            updatePairedDevOwn: this.updatePairedDevOwn.bind(this),
            updatePairedDevList: this.updatePairedDevList.bind(this),
            updatePairedDevInfo: this.updatePairedDevInfo.bind(this),
            updatePairedDevStatus: this.updatePairedDevStatus.bind(this),
            updatePairedDevConnectErr: this.updatePairedDevConnectErr.bind(this),
            updatePairedDevDisconnectErr: this.updatePairedDevDisconnectErr.bind(this),
            updatePairedDevRemoveErr: this.updatePairedDevRemoveErr.bind(this),
        };

        const profile = {type: DeviceTypeSenhBuds, uuid: SenhBudsUUID};

        this._senhBudsSocket = new SenhBudsSocket(
            this._devicePath,
            profileManager,
            profile,
            this._callbacks
        );
    }

    modelIntialized(modelData, modelId) {
        this._modelData = modelData;

        this._log.info(`Configuration: ${JSON.stringify(this._modelData, null, 2)}`);

        this._config.battery1ShowOnDisconnect = true;
        this._config.showSettingsButton = true;
        this._initializeDeviceInfo(modelId);
        this._updateIcons();
        this._setupNoiseControlConfig();
        this._updateCodecLabel();

        if (this._modelData.ring)
            this._devInfo?.updateUI('ring-state', 'stopped');
    }

    _initializeDeviceInfo(modelId) {
        const features = [
            {key: 'modelId', default: modelId, persist: true},
            {key: 'alias', default: this._alias, persist: true},
            {key: 'icon', default: this._modelData.budsIcon, persist: true},
            {key: 'fw-version', default: '', persist: true},
            {key: 'serial', default: '', persist: true},
        ];

        if (this._modelData.batteryCase)
            features.push({key: 'case', default: this._modelData.case, persist: true});

        if (this._modelData.audioMode)
            features.push({key: 'audio-mode', default: 0, persist: true});

        if (this._modelData.eq)
            features.push({key: 'eq-preset', default: 'flat', persist: true});

        if (this._modelData.eq?.displayedBand !== undefined) {
            const def = new Array(this._modelData.eq.displayedBand.length).fill(0);
            features.push({key: 'eq-custom', default: def, persist: true});
        }

        if (this._modelData.eq?.bassBoost)
            features.push({key: 'bass-boost', default: false, persist: true});

        if (this._modelData.peq) {
            const def = this._modelData.peq.defaultBands.map(freq => ({
                freq,
                gain: 0,
                q: this._modelData.peq.q.bell.min,
                filter: 'bell',
                bypass: false,
            }));

            features.push(
                {key: 'peq-bands', default: def, persist: true},
                {key: 'pre-gain', default: 0, persist: true}
            );
        }

        if (this._modelData.crossfeed)
            features.push({key: 'crossfeed', default: 0, persist: true});

        if (this._modelData.sideTone)
            features.push({key: 'side-tone', default: 0, persist: true});

        if (this._modelData.comfortCalls)
            features.push({key: 'comfort-call', default: false, persist: true});

        if (this._modelData.transPause)
            features.push({key: 'trans-pause', default: false, persist: true});

        if (this._modelData.inEarDetection) {
            features.push(
                {key: 'in-ear-setting', default: false, persist: true},
                {key: 'wear-detection-mode', default: 1, persist: true}
            );
        }

        if (this._modelData.smartPause)
            features.push({key: 'smart-pause', default: false, persist: true});

        if (this._modelData.autoAnswer)
            features.push({key: 'autoanswer', default: false, persist: true});

        if (this._modelData.autoPowerOff)
            features.push({key: 'auto-power', default: 0, persist: true});

        if (this._modelData.ring)
            features.push({key: 'ring-state', default: 'stopped', persist: true});

        if (this._modelData.dualConnection) {
            features.push(
                {key: 'dev-mgmt', default: [], persist: true},
                {key: 'dev-mgmt-action', default: {action: 0, id: ''}, relay: true},
                {key: 'own-dev', default: '', persist: true},
                {key: 'max-dev', default: 2, persist: true}
            );
        }

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: 'senh-buds-list',
            devicePath: this._devicePath,
            features,
        });

        if (this._alias)
            this._devInfo?.updateUI('alias', this._alias);

        if (this._fwVersion)
            this._devInfo?.updateUI('fw-version', this._fwVersion);

        if (this._serialNo)
            this._devInfo?.updateUI('serial', this._serialNo);

        if (this._modelData.eq?.displayedBand !== undefined)
            this._customEq = this._devInfo.getValue('eq-custom');

        if (this._modelData.peq)
            this._peqBands = this._devInfo.getValue('peq-bands');

        if (this._modelData.dualConnection)
            this._deviceInfo = this._devInfo.getValue('dev-mgmt');

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'case': () => this._updateIcons(),
            'audio-mode': () => this._setAudioMode(),
            'eq-custom': () => this._setCustomEq(),
            'bass-boost': () => this._setBassBoost(),
            'peq-bands': () => this._setPeqBands(),
            'pre-gain': () => this._setPeqPreGain(),
            'crossfeed': () => this._setCrossfeed(),
            'side-tone': () => this._setSideTone(),
            'comfort-call': () => this._setComfortCall(),
            'trans-pause': () => this._setTransPause(),
            'in-ear-setting': () => {
                this._setInEarSetting();
                this._configureMediaController();
            },
            'wear-detection-mode': () => this._configureMediaController(),
            'smart-pause': () => this._setSmartPause(),
            'autoanswer': () => this._setAutoAnswer(),
            'auto-power': () => this._setAutoPowerOff(),
            'dev-mgmt-action': () => this._setDeviceManagementAction(),
            'ring-state': () => this._setRingMyBuds(),
        };

        this._devInfoSignalId = this._devInfo.connect('update-device', (info, feature) => {
            featureCallbacks[feature]?.();
        });
    }

    _configureMediaController() {
        const wearDetectionMode = this._devInfo.getValue('wear-detection-mode');
        const inEarSetting = this._devInfo.getValue('in-ear-setting');

        const enableMediaController = wearDetectionMode !== 0 && inEarSetting;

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
            this._bothBudsInEar = null;
            this._budInEar = null;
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
            this._config.battery3Icon = this._devInfo.getValue('case');
        } else {
            this._config.battery1Icon = commonIcon;
        }

        this.dataHandler?.setConfig(this._config);
    }

    updateFirmware(fwVersion) {
        this._fwVersion = fwVersion;
        this._devInfo?.updateUI('fw-version', fwVersion);
    }

    updateSerial(serial) {
        this._serialNo = serial;
        this._devInfo?.updateUI('serial', serial);
    }

    _setupNoiseControlConfig() {
        if (this._modelData.noiseControl?.type === 1)
            this._setupNoiseControlType1Config();
        else if (this._modelData.noiseControl?.type === 2)
            this._setupNoiseControlType2Config();
    }

    _setupNoiseControlType1Config() {
        this._log.info('Noise Control Type1 Not Implemented');
    }

    _setupNoiseControlType2Config() {
        const data = this._modelData.noiseControl;
        if (!data)
            return;

        this._config.toggle1Title = _('Noise Control');
        this._props.toggle1Visible = true;

        const modes = ['off', 'nc'];

        if (data.adaptive)
            modes.push('adaptive');

        this._toggle1Modes = modes;

        const labels = {
            off: _('Off'),
            nc: _('Noise Cancellation'),
            adaptive: _('Adaptive'),
        };

        const icons = {
            off: 'bbm-anc-off-symbolic',
            nc: 'bbm-anc-on-symbolic',
            adaptive: 'bbm-adaptive-symbolic',
        };

        for (let i = 1; i <= 4; i++) {
            this._config[`toggle1Button${i}Name`] = '';
            this._config[`toggle1Button${i}Icon`] = null;
        }

        modes.forEach((mode, index) => {
            const button = index + 1;
            this._config[`toggle1Button${button}Name`] = labels[mode];
            this._config[`toggle1Button${button}Icon`] = icons[mode];
        });

        this._config.optionsBox1.push('slider');
        this._config.box1SliderTitle = _('Noise Level');

        if (data.wind) {
            const labels = [];
            this._windModes = [];

            const windLabels = {
                off: _('Off'),
                max: _('Max'),
                auto: _('Auto'),
            };

            Object.keys(data.wind).forEach(mode => {
                this._windModes.push(mode);
                labels.push(windLabels[mode] ?? mode);
            });

            if (labels.length >= 2) {
                this._config.optionsBox1.push('radio-button');
                this._config.box1RadioTitle = _('Anti Wind');
                this._config.box1RadioButton = labels;
            }
        }
    }

    _startConfiguration(battInfo) {
        const bat1level = battInfo.battery1Level  ?? 0;
        const bat2level = battInfo.battery2Level  ?? 0;
        const bat3level = battInfo.battery3Level  ?? 0;

        if (bat1level <= 0 && bat2level <= 0 && bat3level <= 0)
            return;

        this._battInfoRecieved = true;

        this.dataHandler = new DataHandler(this._config, this._props);

        this.updateDeviceMapCb(this._devicePath, this.dataHandler);

        this._dataHandlerId = this.dataHandler.connect(
            'ui-action', (o, command, value) => {
                if (command === 'toggle1State')
                    this._toggle1ButtonClicked(value);

                if (command === 'box1SliderValue')
                    this._box1SliderValueChanged(value);

                if (command === 'box1RadioButtonState')
                    this._box1RadioButtonStateChanged(value);

                if (command === 'settingsButtonClicked')
                    this._settingsButtonClicked();
            }
        );
    }

    updateBatteryProps(props) {
        this._props = {...this._props, ...props};

        if (!this._modelData)
            return;

        if (!this._modelData?.batteryMultiple)
            this._props.computedBatteryLevel = props.battery1Level;
        else
            this._props.computedBatteryLevel = buds2to1BatteryLevel(props);

        this._log.info(`Battery INFO: ${JSON.stringify(props)}`);
        if (!this._battInfoRecieved &&
                (props.battery1Level > 0 && props.battery1Status !== 'disconnected') ||
                props.battery2Level > 0 && props.battery2Status !== 'disconnected')
            this._startConfiguration(props);


        this.dataHandler?.setProps(this._props);
    }

    updateInEarStatus(bud1Status, bud2Status) {
        const bothBudsInEar = bud1Status === 'ON_HEAD' && bud2Status === 'ON_HEAD';
        const budInEar = bud1Status === 'ON_HEAD' || bud2Status === 'ON_HEAD';

        const bothBudsInEarChanged = this._bothBudsInEar !== bothBudsInEar;
        const budInEarChanged = this._budInEar !== budInEar;

        this._bothBudsInEar = bothBudsInEar;
        this._budInEar = budInEar;

        const wearDetectionMode = this._devInfo.getValue('wear-detection-mode');

        if (wearDetectionMode !== 0) {
            let playbackMode = null;

            if (wearDetectionMode === 1 && bothBudsInEarChanged)
                playbackMode = this._bothBudsInEar ? 'play' : 'pause';
            else if (wearDetectionMode === 2 && budInEarChanged)
                playbackMode = this._budInEar ? 'play' : 'pause';

            if (playbackMode)
                this._mediaController?.changeActivePlayerState(playbackMode);
        }
    }

    updateNoiseControl(enable) {
        this._log.info(`updateNoiseControl enable: ${enable}`);

        if (!enable) {
            this._props.toggle1State = this._toggle1Modes.indexOf('off') + 1; ;
            this._props.optionsBoxVisible = 0;
            this._currentNoiseControlMode = 'off';
        } else {
            const mode = this._currentNoiseControlMode === 'adaptive' ? 'adaptive' : 'nc';
            const index = this._toggle1Modes.indexOf(mode) + 1;
            this._props.toggle1State = index;

            if (mode === 'nc')
                this._props.optionsBoxVisible = 1;
            else
                this._props.optionsBoxVisible = 0;
        }

        this.dataHandler?.setProps(this._props);
    }

    updateNoiseControlMode(windMode, comfortState, adaptiveState) {
        this._log.info(`updateNoiseControlMode windMode: ${hexBytes(windMode)} ` +
                `comfortState: ${comfortState} adaptiveState: ${adaptiveState}`);

        const offIndex = this._toggle1Modes.indexOf('off') + 1;
        if (adaptiveState && this._toggle1Modes.includes('adaptive')) {
            this._currentNoiseControlMode = 'adaptive';
            if (this._props.toggle1State !==  offIndex) {
                this._props.toggle1State =  this._toggle1Modes.indexOf('adaptive') + 1;
                this._props.optionsBoxVisible = 0;
            }
        } else if (this._currentNoiseControlMode !== 'off') {
            this._currentNoiseControlMode = 'nc';
            if (this._props.toggle1State !== offIndex) {
                this._props.toggle1State = this._toggle1Modes.indexOf('nc') + 1;
                this._props.optionsBoxVisible = 1;
            }
        }

        if (this._modelData.noiseControl.wind && this._windModes) {
            const windData = this._modelData.noiseControl.wind;
            for (let i = 0; i < this._windModes.length; i++) {
                const key = this._windModes[i];
                if (windData[key] === windMode) {
                    this._props.box1RadioButtonState = i + 1;
                    break;
                }
            }
        }

        this.dataHandler?.setProps(this._props);
    }

    updateAncTransparencyLevel(level) {
        this._log.info(`updateAncTransparencyLevel level: ${level}`);

        if (this._props.box1SliderValue === level)
            return;

        this._props.box1SliderValue = level;
        this.dataHandler?.setProps(this._props);
    }

    _toggle1ButtonClicked(index) {
        const mode = this._toggle1Modes?.[index - 1];
        if (!mode)
            return;

        this._currentNoiseControlMode = mode;
        this._props.toggle1State = index;

        if (mode === 'off') {
            this._props.optionsBoxVisible = 0;
            this.dataHandler?.setProps(this._props);
            this._senhBudsSocket?.setNoiseControl(false);
            return;
        }

        const adaptive = mode === 'adaptive';
        this._props.optionsBoxVisible = adaptive ? 0 : 1;
        this.dataHandler?.setProps(this._props);
        this._senhBudsSocket?.setNoiseControl(true);
        this._senhBudsSocket?.setNoiseControlMode(3, adaptive);
    }

    _box1SliderValueChanged(value) {
        this._props.box1SliderValue = value;
        this.dataHandler?.setProps(this._props);
        this._senhBudsSocket?.setAncTransparencyLevel(value);
    }

    _box1RadioButtonStateChanged(index) {
        const key = this._windModes?.[index - 1];
        if (!key)
            return;

        const value = this._modelData.noiseControl.wind[key];
        this._props.box1RadioButtonState = index;
        this.dataHandler?.setProps(this._props);
        this._senhBudsSocket?.setNoiseControlMode(1, value);
    }

    updateAudioMode(mode) {
        this._log.info(`updateAudioMode mode: ${hexBytes(mode)}`);
        this._devInfo?.updateUI('audio-mode', mode);
    }

    _setAudioMode() {
        const mode = this._devInfo.getValue('audio-mode');
        this._senhBudsSocket?.setAudioMode(mode);
    }

    updateEqBand(arr) {
        let preset = 'custom';

        for (const [name, values] of Object.entries(this._modelData.eq.presets ?? {})) {
            if (isArrayEqual(arr, values)) {
                preset = name;
                break;
            }
        }

        this._devInfo?.updateUI('eq-preset', preset);
        this._devInfo?.updateUI('eq-custom', arr);
    }

    _setCustomEq() {
        const newGains = this._devInfo.getValue('eq-custom');
        for (let i = 0; i < this._customEq.length; i++) {
            if (this._customEq[i] !== newGains[i])
                this._senhBudsSocket?.setEqBand(i, newGains[i]);
        }
        this._customEq = newGains;
    }

    updateBassBoost(enable) {
        this._log.info(`updateBassBoost enable: ${enable}`);
        this._devInfo?.updateUI('bass-boost', enable);
    }

    _setBassBoost() {
        const enable = this._devInfo.getValue('bass-boost');
        this._senhBudsSocket?.setBassBoost(enable);
    }

    updatePeqFreq(arr) {
        this._log.info(`updatePeqFreq: ${JSON.stringify(arr)}`);

        let changed = false;

        for (const {stage, freq} of arr) {
            if (this._peqBands[stage]?.freq !== freq) {
                this._peqBands[stage].freq = freq;
                changed = true;
            }
        }

        if (changed)
            this._devInfo?.updateUI('peq-bands', this._peqBands);
    }

    updatePeqGain(arr) {
        this._log.info(`updatePeqGain: ${JSON.stringify(arr)}`);

        let changed = false;

        for (const {stage, gain} of arr) {
            if (this._peqBands[stage]?.gain !== gain) {
                this._peqBands[stage].gain = gain;
                changed = true;
            }
        }

        if (changed)
            this._devInfo?.updateUI('peq-bands', this._peqBands);
    }

    updatePeqQ(arr) {
        this._log.info(`updatePeqQ: ${JSON.stringify(arr)}`);

        let changed = false;

        for (const {stage, q} of arr) {
            if (this._peqBands[stage]?.q !== q) {
                this._peqBands[stage].q = q;
                changed = true;
            }
        }

        if (changed)
            this._devInfo?.updateUI('peq-bands', this._peqBands);
    }

    updatePeqFilter(arr) {
        this._log.info(`updatePeqFilter: ${JSON.stringify(arr)}`);

        let changed = false;

        for (const {stage, filter} of arr) {
            const band = this._peqBands[stage];

            if (!band)
                continue;

            if (filter === PeqFilterType.bypass) {
                if (!band.bypass) {
                    band.bypass = true;
                    changed = true;
                }

                continue;
            }

            const filterName = Object.keys(PeqFilterType)
                    .find(key => PeqFilterType[key] === filter);

            if (!filterName)
                continue;

            if (band.bypass) {
                band.bypass = false;
                changed = true;
            }

            if (band.filter !== filterName) {
                band.filter = filterName;
                changed = true;
            }
        }

        if (changed)
            this._devInfo?.updateUI('peq-bands', this._peqBands);
    }

    _setPeqBands() {
        const oldBands = this._peqBands;
        const newBands = this._devInfo.getValue('peq-bands');
        const bandCount = Math.min(oldBands.length, newBands.length);

        for (let i = 0; i < bandCount; i++) {
            const oldBand = oldBands[i];
            const newBand = newBands[i];

            if (oldBand.freq !== newBand.freq)
                this._senhBudsSocket?.setPeqFreq(i, newBand.freq);

            if (oldBand.gain !== newBand.gain)
                this._senhBudsSocket?.setPeqGain(i, newBand.gain);

            if (oldBand.q !== newBand.q)
                this._senhBudsSocket?.setPeqQ(i, newBand.q);

            if (oldBand.filter !== newBand.filter || oldBand.bypass !== newBand.bypass) {
                let filterByte;

                if (newBand.bypass) {
                    filterByte = PeqFilterType.bypass;
                } else {
                    filterByte = PeqFilterType[newBand.filter];

                    if (filterByte === undefined) {
                        this._log.warning(
                            `Unknown PEQ filter "${newBand.filter}" for band ${i}`
                        );
                        continue;
                    }
                }

                this._senhBudsSocket?.setPeqFilter(i, filterByte);
            }
        }
    }

    updatePeqPreGain(gain) {
        this._log.info(`updatePeqPreGain level: ${gain}`);
        this._devInfo?.updateUI('pre-gain', gain);
    }

    _setPeqPreGain() {
        const gain = this._devInfo.getValue('pre-gain');
        this._senhBudsSocket?.setPeqPreGain(gain);
    }

    updateCrossfeed(level) {
        this._log.info(`updateCrossfeed level: ${level}`);
        this._devInfo?.updateUI('crossfeed', level);
    }

    _setCrossfeed() {
        const level = this._devInfo.getValue('crossfeed');
        this._senhBudsSocket?.setCrossfeed(level);
    }

    updateSideTone(level) {
        this._log.info(`updateSideTone level: ${level}`);
        this._devInfo?.updateUI('side-tone', level);
    }

    _setSideTone() {
        const level = this._devInfo.getValue('side-tone');
        this._senhBudsSocket?.setSideTone(level);
    }

    updateComfortCall(enable) {
        this._log.info(`updateComfortCall enable: ${enable}`);
        this._devInfo?.updateUI('comfort-call', enable);
    }

    _setComfortCall() {
        const enable = this._devInfo.getValue('comfort-call');
        this._senhBudsSocket?.setComfortCall(enable);
    }

    updateTransPause(enable) {
        this._log.info(`updateTransPause enable: ${enable}`);
        this._devInfo?.updateUI('trans-pause', enable);
    }

    _setTransPause() {
        const enable = this._devInfo.getValue('trans-pause');
        this._senhBudsSocket?.setTransPause(enable);
    }

    updateInEarSetting(enable) {
        this._log.info(`updateInEarSetting enable: ${enable}`);
        this._devInfo?.updateUI('in-ear-setting', enable);
    }

    _setInEarSetting() {
        const enable = this._devInfo.getValue('in-ear-setting');
        this._senhBudsSocket?.setInEarSetting(enable);
    }

    updateSmartPause(enable) {
        this._log.info(`updateSmartPause enable: ${enable}`);
        this._devInfo?.updateUI('smart-pause', enable);
    }

    _setSmartPause() {
        const enable = this._devInfo.getValue('smart-pause');
        this._senhBudsSocket?.setSmartPause(enable);
    }

    updateAutoAnswer(enable) {
        this._log.info(`updateAutoAnswer enable: ${enable}`);
        this._devInfo?.updateUI('autoanswer', enable);
    }

    _setAutoAnswer() {
        const enable = this._devInfo.getValue('autoanswer');
        this._senhBudsSocket?.setAutoAnswer(enable);
    }

    updateAutoPowerOff(time) {
        this._log.info(`updateAutoPowerOff enable: ${time}`);
        this._devInfo?.updateUI('auto-power', time);
    }

    _setAutoPowerOff() {
        const time = this._devInfo.getValue('auto-power');
        this._senhBudsSocket?.setAutoPowerOff(time);
    }

    _updateCodecLabel() {
        if (this._modelData.reportsCodec)
            this._config.labelIndicatorEnabled = 1;
    }

    updateCodec(codec) {
        const text = CodecMap.hasOwnProperty(codec) ? CodecMap[codec] : '';
        this._props.labelIndicator1 = text;
        this.dataHandler?.setProps(this._props);
    }

    updatePairedDevMax(max) {
        this._log.info(`updatePairedDevMax max: ${max}`);
        this._devInfo?.updateUI('max-dev', max);
    }

    updatePairedDevOwn(id) {
        this._log.info(`updatePairedDevOwn id: ${id}`);
        this._devInfo?.updateUI('own-dev', id);
    }

    updatePairedDevList(size) {
        this._log.info(`updatePairedDevList size: ${size}`);

        while (this._deviceInfo.length > size)
            this._deviceInfo.pop();

        while (this._deviceInfo.length < size) {
            const id = String(this._deviceInfo.length);

            this._deviceInfo.push({
                id,
                name: '',
                connected: false,
                state: BtDeviceState.NotInitialized,
            });
        }

        this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
    }

    updatePairedDevInfo(id, name, connected) {
        this._log.info(`updatePairedDevInfo id: ${id}, name: ${name}, connected: ${connected}`);

        this._stopBTTimeout(id);

        const device = this._deviceInfo.find(info => info.id === id);

        if (!device)
            return;

        let changed = false;

        if (device.name !== name) {
            device.name = name;
            changed = true;
        }

        if (device.connected !== connected) {
            device.connected = connected;
            changed = true;
        }

        if (device.state !== BtDeviceState.Ready) {
            device.state = BtDeviceState.Ready;
            changed = true;
        }

        if (changed)
            this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
    }

    updatePairedDevStatus(id, connected) {
        this._log.info(`updatePairedDevStatus id: ${id}, connected: ${connected}`);

        const device = this._deviceInfo.find(device => device.id === id);

        if (!device)
            return;

        device.connected = connected !== 0;
        device.state = BtDeviceState.Ready;

        this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);

        this._stopBTTimeout(id);
    }

    _startBTTimeout(id, operation) {
        const timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => {
            const pending = this._pendingBTOperations.get(id);

            if (!pending)
                return GLib.SOURCE_REMOVE;

            const device = this._deviceInfo.find(info => info.id === id);

            if (device) {
                device.state = BtDeviceState.Ready;
                this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
            }

            this._pendingBTOperations.delete(id);

            return GLib.SOURCE_REMOVE;
        });

        this._pendingBTOperations.set(id, {operation, timeoutId});
    }

    _stopBTTimeout(id) {
        const pending = this._pendingBTOperations.get(id);
        if (!pending)
            return;

        if (pending.timeoutId)
            GLib.Source.remove(pending.timeoutId);

        this._pendingBTOperations.delete(id);
    }

    updatePairedDevConnectErr() {
        const pending = [...this._pendingBTOperations.entries()]
                .find(([, pending]) => pending.operation === 'connect');

        if (!pending)
            return;

        const [id] = pending;
        const device = this._deviceInfo.find(device => device.id === id);

        if (device) {
            device.state = BtDeviceState.Ready;
            this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
        }

        this._stopBTTimeout(id);
    }

    _connectPairedDev(id) {
        const device = this._deviceInfo.find(info => info.id === id);
        if (!device)
            return;

        if (this._pendingBTOperations.has(id))
            return;

        device.state = BtDeviceState.Processing;
        this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
        this._startBTTimeout(id, 'connect');
        this._senhBudsSocket?.connectPairedDev(id);
    }

    updatePairedDevDisconnectErr() {
        const pending = [...this._pendingBTOperations.entries()]
        .find(([, pending]) => pending.operation === 'disconnect');

        if (!pending)
            return;

        const [id] = pending;
        const device = this._deviceInfo.find(device => device.id === id);

        if (device) {
            device.state = BtDeviceState.Ready;
            this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
        }

        this._stopBTTimeout(id);
    }

    _disconnectPairedDev(id) {
        const device = this._deviceInfo.find(info => info.id === id);
        if (!device)
            return;

        if (this._pendingBTOperations.has(id))
            return;

        device.state = BtDeviceState.Processing;
        this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
        this._startBTTimeout(id, 'disconnect');
        this._senhBudsSocket?.disconnectPairedDev(id);
    }

    updatePairedDevRemoveErr() {
        const pending = [...this._pendingBTOperations.entries()]
                .find(([, pending]) => pending.operation === 'remove');

        if (!pending)
            return;

        const [id] = pending;
        const device = this._deviceInfo.find(device => device.id === id);

        if (device) {
            device.state = BtDeviceState.Ready;
            this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
        }

        this._stopBTTimeout(id);
    }

    _removePairedDev(id) {
        const device = this._deviceInfo.find(info => info.id === id);
        if (!device)
            return;

        if (this._pendingBTOperations.has(id))
            return;

        device.state = BtDeviceState.Processing;
        this._devInfo?.updateUI('dev-mgmt', this._deviceInfo);
        this._startBTTimeout(id, 'remove');
        this._senhBudsSocket?.removePairedDev(id);
    }

    _setDeviceManagementAction() {
        const devMgmtAction = this._devInfo.getValue('dev-mgmt-action');

        switch (devMgmtAction.action) {
            case DeviceManagementAction.Connect:
                this._connectPairedDev(devMgmtAction.id);
                break;

            case DeviceManagementAction.Disconnect:
                this._disconnectPairedDev(devMgmtAction.id);
                break;

            case DeviceManagementAction.Remove:
                this._removePairedDev(devMgmtAction.id);
                break;
        }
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

        this._senhBudsSocket?.destroy();
        this._senhBudsSocket = null;

        for (const {timeoutId} of this._pendingBTOperations.values())
            GLib.Source.remove(timeoutId);

        this._pendingBTOperations.clear();

        if (this._devInfoSignalId)
            this._devInfo?.disconnect(this._devInfoSignalId);
        this._devInfoSignalId = null;
        this._devInfo = null;

        if (this._dataHandlerId)
            this.dataHandler?.disconnect(this._dataHandlerId);
        this._dataHandlerId = null;
        this.dataHandler = null;

        if (this._mediaHandlerId)
            this._mediaController?.disconnect(this._mediaHandlerId);
        this._mediaHandlerId = null;
        this._mediaController?.destroy();
        this._mediaController = null;
        this._settings = null;
        this._battInfoRecieved = false;
    }
});

