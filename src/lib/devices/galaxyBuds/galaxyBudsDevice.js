'use strict';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier} from '../logger.js';
import {getBluezDeviceProxy} from '../../bluezDeviceProxy.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {buds2to1BatteryLevel, SppUUidType, SppUUid} from '../deviceUtils.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {MediaController} from '../mediaController.js';
import {GalaxyBudsSocket} from './galaxyBudsSocket.js';
import {checkForSamsungBuds} from './galaxyBudsDetector.js';
import {
    GalaxyBudsModel, GalaxyBudsModelList, GalaxyBudsAnc, BudsLegacyUUID,
    SamsungMepSppUUID, GalaxyBudsEarDetectionState
} from './galaxyBudsConfig.js';

import {ConfigureWindow} from '../../../preferences/devices/galaxyBuds/configureWindow.js';

export const DeviceTypeGalaxyBuds = 'galaxyBuds';
export const DeviceTypeGalaxyLegacy = 'galaxybudslegacy';

export function isGalaxyLegacy(dev) {
    return dev.uuids.includes(SamsungMepSppUUID) &&
        dev.uuids.includes(BudsLegacyUUID);
}

export function isGalaxyBuds(dev) {
    return dev.uuids.includes(SamsungMepSppUUID) &&
        dev.uuids.includes(SppUUid) &&
        checkForSamsungBuds(dev.uuids, dev.name);
}

export const GalaxyBudsDevice = GObject.registerClass({
    GTypeName: 'BudsLink_GalaxyBudsDevice',
}, class GalaxyBudsDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, profileManager, updateDeviceMapCb) {
        super();
        const identifier = getDeviceIdentifier(devicePath);
        const tag = `GalaxyBudsDevice-${identifier}`;
        this._log = createLogger(tag);
        this._log.info('------------------- GalaxyBudsDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this.updateDeviceMapCb = updateDeviceMapCb;
        this._battInfoRecieved = false;
        this._toggle1Enabled = false;
        this._toggle2Enabled = false;
        this._bothInEars = null;
        this._budInEar = null;
        this._ancMode = 0;
        this._ambientLevel = 0;
        this._ncLevel = 0;
        this._focusOnVoice = false;
        this._fwVersion = '';
        this._leftSerial = '';
        this._rightSerial = '';
        this._caseSerial = '';

        this._config = createConfig();
        this._props = createProperties();

        this._initialize(profileManager);
    }

    _initialize(profileManager) {
        const bluezDeviceProxy = getBluezDeviceProxy(this._devicePath);
        const uuids = bluezDeviceProxy.UUIDs;
        const name = bluezDeviceProxy.Name;

        this._modelId = checkForSamsungBuds(uuids, name);
        if (!this._modelId) {
            this._log.info('No valid modelId found');
            return;
        }
        this._log.info(`Model id: ${this._modelId}`);

        const modelData = GalaxyBudsModelList.find(m => m.modelId === this._modelId);

        if (!modelData) {
            this._log.info(`No matching modelData found for name: ${name}`);
            return;
        }

        this._log.info(`Configuration: ${JSON.stringify(modelData, null, 2)}`);

        this._features = modelData.features;
        this._touchOptions = modelData.touchOptions;
        this._modelData = modelData;

        this._callbacks = {
            updateFirmwareInfo: this.updateFirmwareInfo.bind(this),
            updateLRSerial: this.updateLRSerial.bind(this),
            updateCaseSerial: this.updateCaseSerial.bind(this),
            updateBatteryProps: this.updateBatteryProps.bind(this),
            updateInEarState: this.updateInEarState.bind(this),

            updateFocusOnVoice: this.updateFocusOnVoice.bind(this),
            updateAmbientVolume: this.updateAmbientVolume.bind(this),
            updateNCModes: this.updateNCModes.bind(this),

            updateEqPresets: this.updateEqPresets.bind(this),
            updateTouchpadLock: this.updateTouchpadLock.bind(this),
            updateTouchpadOptionL: this.updateTouchpadOptionL.bind(this),
            updateTouchpadOptionR: this.updateTouchpadOptionR.bind(this),
            updateAdvanceTouchpadLock: this.updateAdvanceTouchpadLock.bind(this),
            updateSideToneEnabled: this.updateSideToneEnabled.bind(this),
            updateStereoBal: this.updateStereoBal.bind(this),
            updateNoiseReductionLevel: this.updateNoiseReductionLevel.bind(this),
            updateNoiseControlCycle: this.updateNoiseControlCycle.bind(this),
            updateDetectConversations: this.updateDetectConversations.bind(this),
            updateDetectConversationsDuration: this.updateDetectConversationsDuration.bind(this),
            updateNoiseControlsWithOneEarbud: this.updateNoiseControlsWithOneEarbud.bind(this),
            updateOutsideDoubleTap: this.updateOutsideDoubleTap.bind(this),
            updateLightingMode: this.updateLightingMode.bind(this),
            updateAmbientCustomization: this.updateAmbientCustomization.bind(this),
        };

        this._initializeDeviceInfo(modelData);
        this._updateIcons();

        this._configureANC();
        this._configureDetectConversations();
        this._config.showSettingsButton = true;

        this._devInfo?.updateUI('ring-state', 'stopped');

        const type = this._modelId === GalaxyBudsModel.GalaxyBuds
            ? DeviceTypeGalaxyLegacy : SppUUidType;

        const uuid = type === DeviceTypeGalaxyLegacy ? BudsLegacyUUID : SppUUid;

        const profile = {type, uuid};

        this._galaxyBudsSocket = new GalaxyBudsSocket(
            this._devicePath,
            profileManager,
            profile,
            modelData,
            this._callbacks
        );
    }

    _initializeDeviceInfo(modelData) {
        const features = [
            {key: 'modelId', default: this._modelId, persist: true},
            {key: 'alias', default: this._alias, persist: true},
            {key: 'icon', default: modelData.budsIcon, persist: true},
            {key: 'fw-version', default: this._fwVersion, persist: true},
            {key: 'lsn', default: this._leftSerial, persist: true},
            {key: 'rsn', default: this._rightSerial, persist: true},
            {key: 'csn', default: this._caseSerial, persist: true},

            {key: 'wear-detection-mode', default: 1, persist: true},
            {key: 'eq-preset', default: 0, persist: true},
            {key: 'tp-enabled', default: false, persist: true},
            {key: 'th-left', default: 0, persist: true},
            {key: 'th-right', default: 0, persist: true},
            {key: 'ring-state', default: 'stopped', relay: true},
        ];

        if (this._features.caseBattery)
            features.push({key: 'case', default: modelData.case, persist: true});

        if (this._features.detectConversations)
            features.push({key: 's2c-time', default: 0, persist: true});

        if (this._features.stereoPan)
            features.push({key: 'stereo-bal', default: 0, persist: true});

        if (this._features.advancedTouchLock) {
            features.push(
                {key: 'tp-adv-single', default: false, persist: true},
                {key: 'tp-adv-double', default: false, persist: true},
                {key: 'tp-adv-triple', default: false, persist: true},
                {key: 'tp-adv-hold', default: false, persist: true}
            );
        }

        if (this._features.advancedTouchLockForCalls) {
            features.push(
                {key: 'tp-adv-call-double', default: false, persist: true},
                {key: 'tp-adv-call-hold', default: false, persist: true}
            );
        }

        if (this._features.lightingControl)
            features.push({key: 'tp-lighting', default: 0, persist: true});

        if (this._features.noiseControl) {
            features.push({key: 'nc-cycle-right', default: 0, persist: true});

            if (this._features.noiseControlModeDualSide)
                features.push({key: 'nc-cycle-left', default: 0, persist: true});
        }


        if (this._features.ambientSidetone)
            features.push({key: 'sidetone', default: false, persist: true});

        if (this._features.noiseControlsWithOneEarbud)
            features.push({key: 'nc-one', default: false, persist: true});

        if (this._features.doubleTapVolume)
            features.push({key: '2tap-vol', default: false, persist: true});

        if (this._features.ambientCustomize) {
            features.push(
                {key: 'amb-enable', default: false, persist: true},
                {key: 'amb-left', default: 0, persist: true},
                {key: 'amb-right', default: 0, persist: true},
                {key: 'amb-tone', default: 0, persist: true}
            );
        }

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: 'galaxy-buds-list',
            devicePath: this._devicePath,
            features,
        });

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'case': () => this._updateIcons(),
            'wear-detection-mode': () => this._configureMediaController(),
            's2c-time': () => this._setDetectConversationConfig(),
            'eq-preset': () => this._setEqPreset(),
            'stereo-bal': () => this._setStereoBalance(),
            'tp-enabled': () => this._setTouchpadLck(),
            'tp-adv-single': () => this._setAdvancedTouchConfig(),
            'tp-adv-double': () => this._setAdvancedTouchConfig(),
            'tp-adv-triple': () => this._setAdvancedTouchConfig(),
            'tp-adv-hold': () => this._setAdvancedTouchConfig(),
            'tp-adv-call-double': () => this._setAdvancedTouchConfig(),
            'tp-adv-call-hold': () => this._setAdvancedTouchConfig(),
            'tp-lighting': () => this._setAdvancedTouchConfig(),
            'th-left': () => this._setTouchAndHold(),
            'th-right': () => this._setTouchAndHold(),
            'sidetone': () => this._setAmbientSidetone(),
            'nc-one': () => this._setNcOne(),
            '2tap-vol': () => this._setDoubleTapVolume(),
            'amb-enable': () => this._setAmbientCustomize(),
            'amb-left': () => this._setAmbientCustomize(),
            'amb-right': () => this._setAmbientCustomize(),
            'amb-tone': () => this._setAmbientCustomize(),
            'ring-state': () => this._setRingMyBuds(),
            'nc-cycle-left': () => this._setNoiseControlConfig(),
            'nc-cycle-right': () => this._setNoiseControlConfig(),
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
        this._config.battery1ShowOnDisconnect = true;
        this._config.battery2ShowOnDisconnect = true;

        if (this._features.caseBattery)
            this._config.battery3Icon = this._devInfo.getValue('case');

        this.dataHandler?.setConfig(this._config);
    }

    _configureANC() {
        if (!this._features.ambientSound && !this._features.noiseCancellation)
            return;

        this._toggle1Enabled = true;

        this._config.toggle1Title = _('Noise Control');

        let showAnc = false;
        if (this._features.noiseCancellation) {
            showAnc = this._features.noiseControlsWithOneEarbud
                ? this._ncOne || this._bothInEars : true;
        }

        let showAdaptive = false;
        if (this._features.adaptiveNoiseControl) {
            showAdaptive = this._features.noiseControlsWithOneEarbud
                ? this._ncOne || this._bothInEars : true;
        }

        const modes = ['off'];

        if (this._features.ambientSound)
            modes.push('transparency');

        if (showAdaptive)
            modes.push('adaptive');

        if (showAnc)
            modes.push('anc');

        this._toggle1Modes = modes;

        const icons = {
            off: 'bbm-anc-off-symbolic',
            transparency: 'bbm-transperancy-symbolic',
            adaptive: 'bbm-adaptive-symbolic',
            anc: 'bbm-anc-on-symbolic',
        };

        const labels = {
            off: _('Off'),
            transparency: _('Transparency'),
            adaptive: _('Adaptive'),
            anc: _('Noise Cancellation'),
        };

        const ncModes = {
            off: GalaxyBudsAnc.Off,
            transparency: GalaxyBudsAnc.AmbientSound,
            adaptive: GalaxyBudsAnc.Adaptive,
            anc: GalaxyBudsAnc.NoiseReduction,
        };

        this._toggle1ButtonToAncMode = [];

        for (let i = 1; i <= 4; i++) {
            this._config[`toggle1Button${i}Icon`] = '';
            this._config[`toggle1Button${i}Name`] = '';
            this._toggle1ButtonToAncMode[i] = null;
        }

        modes.forEach((mode, index) => {
            const button = index + 1;

            this._config[`toggle1Button${button}Icon`] = icons[mode];
            this._config[`toggle1Button${button}Name`] = labels[mode];

            this._toggle1ButtonToAncMode[button] = ncModes[mode];
        });

        this._featuresAmbientVolume = this._features.ambientSoundVolume &&
            this._features.ambientVolumeMax;

        this._featuresNCVolume = this._features.noiseReductionAdjustments &&
            this._features.noiseReductionLevels;

        if (this._featuresAmbientVolume && this._featuresNCVolume) {
            this._config.optionsBox1 = ['slider'];
            this._config.box1SliderTitle = _('Ambient Level');
            this._config.optionsBox2 = ['slider'];
            this._config.box2SliderTitle = _('Noise Cancellation Level');
        } else if (this._featuresAmbientVolume) {
            if (this._features.ambientVoiceFocus) {
                this._config.optionsBox1 = ['check-button', 'slider'];
                this._config.box1CheckButton = [_('Focus on Voice')];
            } else {
                this._config.optionsBox1 = ['slider'];
            }
            this._config.box1SliderTitle = _('Ambient Level');
        } else if (this._featuresNCVolume) {
            this._config.optionsBox1 = ['slider'];
            this._config.box1SliderTitle = _('Noise Cancellation Level');
        }

        this.dataHandler?.setConfig(this._config);
    }

    _configureDetectConversations() {
        if (!this._features.detectConversations)
            return;

        this._toggle2Enabled = true;
        this._config.toggle2Title = _('Conversation Awareness');
        this._config.toggle2Button1Icon = 'bbm-ca-on-symbolic';
        this._config.toggle2Button1Name = _('On');
        this._config.toggle2Button2Icon = 'bbm-ca-off-symbolic';
        this._config.toggle2Button2Name = _('Off');
    }

    _startConfiguration(battInfo) {
        const bat1level = battInfo.battery1Level  ?? 0;
        const bat2level = battInfo.battery2Level  ?? 0;
        const bat3level = battInfo.battery3Level  ?? 0;

        if (bat1level <= 0 && bat2level <= 0 && bat3level <= 0)
            return;

        this._battInfoRecieved = true;

        this._configureMediaController();

        this.dataHandler = new DataHandler(this._config, this._props);

        this.updateDeviceMapCb(this._devicePath, this.dataHandler);

        this._dataHandlerId = this.dataHandler.connect(
            'ui-action', (o, command, value) => {
                if (command === 'toggle1State')
                    this._toggle1ButtonClicked(value);

                if (command === 'toggle2State')
                    this._toggle2ButtonClicked(value);

                if (command === 'box1SliderValue')
                    this._box1SliderValueChanged(value);

                if (command === 'box2SliderValue')
                    this._box2SliderValueChanged(value);

                if (command === 'box1CheckButton1State')
                    this._box1CheckButton1StateChanged(value);

                if (command === 'settingsButtonClicked')
                    this._settingsButtonClicked();
            }
        );
    }

    _configureMediaController() {
        const enableMediaController = this._wearDetectionMode !== 0;

        if (enableMediaController && !this._mediaController) {
            this._mediaController = new MediaController(this._settings, this._devicePath, -1);
        } else if (!enableMediaController) {
            this._mediaController?.destroy();
            this._mediaController = null;
            this._bothInEars = null;
            this._budInEar = null;
        }
    }

    updateFirmwareInfo(fwVersion) {
        this._fwVersion = fwVersion;
        this._devInfo?.updateUI('fw-version', fwVersion);
    }

    updateLRSerial(left, right) {
        this._leftSerial = left;
        this._rightSerial = right;
        this._devInfo?.updateUI('lsn', left);
        this._devInfo?.updateUI('rsn', right);
    }

    updateCaseSerial(caseSn) {
        this._caseSerial = caseSn;
        this._devInfo?.updateUI('csn', caseSn);
    }

    updateBatteryProps(props) {
        this._props = {...this._props, ...props};
        if (!this._battInfoRecieved)
            this._startConfiguration(props);

        this._props.computedBatteryLevel = buds2to1BatteryLevel(props);
        this.dataHandler?.setProps(this._props);
    }

    updateInEarState(left, right) {
        let bothInEarChanged = false;
        let budsInEarChanged = false;
        const bothInEars = left === GalaxyBudsEarDetectionState.Wearing &&
            right === GalaxyBudsEarDetectionState.Wearing;

        const budInEar = left === GalaxyBudsEarDetectionState.Wearing ||
            right === GalaxyBudsEarDetectionState.Wearing;

        if (this._bothInEars !== bothInEars) {
            this._bothInEars = bothInEars;
            bothInEarChanged = true;
        }

        if (this._budInEar !== budInEar) {
            this._budInEar = budInEar;
            budsInEarChanged = true;
        }

        if (budsInEarChanged || bothInEarChanged) {
            let toggle1Visible = false;
            if (this._features.noiseControlsWithOneEarbud)
                toggle1Visible = this._budInEar;
            else
                toggle1Visible = this._bothInEars;


            this._props.toggle1Visible = this._toggle1Enabled && toggle1Visible;
            this._props.toggle2Visible = this._toggle2Enabled && this._bothInEars;
            this.dataHandler?.setProps(this._props);

            if (this._features.noiseControlsWithOneEarbud && !this._ncOne && bothInEarChanged)
                this._configureANC();
        }

        if (this._wearDetectionMode !== 0) {
            let playbackMode = null;

            if (this._wearDetectionMode === 1 && bothInEarChanged)
                playbackMode = bothInEars ? 'play' : 'pause';
            else if (this._wearDetectionMode === 2 && budsInEarChanged)
                playbackMode = budInEar ? 'play' : 'pause';

            if (playbackMode)
                this._mediaController?.changeActivePlayerState(playbackMode);
        }
    }

    _updateOptionBox(mode) {
        if (mode === GalaxyBudsAnc.Off) {
            this._props.optionsBoxVisible = 0;
        } else if (mode === GalaxyBudsAnc.AmbientSound) {
            if (this._featuresAmbientVolume)
                this._props.optionsBoxVisible = 1;
        } else if (mode === GalaxyBudsAnc.NoiseReduction) {
            if (this._featuresNCVolume)
                this._props.optionsBoxVisible = this._featuresAmbientVolume ? 2 : 1;
        } else if (mode === GalaxyBudsAnc.Adaptive) {
            this._props.optionsBoxVisible = 0;
        }
    }

    updateNCModes(mode) {
        this._ancMode = mode;

        let index = this._toggle1ButtonToAncMode?.findIndex(v => v === mode);

        if (index < 0)
            index = 0;

        this._props.toggle1State = index;
        this._updateOptionBox(mode);
        this.dataHandler?.setProps(this._props);
    }

    _toggle1ButtonClicked(index) {
        const ancMode = this._toggle1ButtonToAncMode?.[index];
        if (ancMode == null)
            return;

        this._updateOptionBox(ancMode);

        this._props.toggle1State = index;
        this.dataHandler?.setProps(this._props);

        if (this._features.noiseControl)
            this._galaxyBudsSocket.setNCModes(ancMode);
        else if (this._features.ambientSound)
            this._galaxyBudsSocket.setAmbientSoundOnOff(ancMode);
        else if (this._features.noiseCancellation)
            this._galaxyBudsSocket.setNCOnOff(ancMode);
    }

    updateFocusOnVoice(enabled) {
        if (!this._features.ambientVoiceFocus)
            return;

        if (this._focusOnVoice !== enabled) {
            this._focusOnVoice = enabled;
            const value = enabled ? 1 : 0;
            this._props.box1CheckButton1State = value;
            this.dataHandler?.setProps(this._props);
        }
    }

    _box1CheckButton1StateChanged(value) {
        if (!this._features.ambientVoiceFocus)
            return;

        const enabled = value === 1;

        if (this._focusOnVoice !== enabled) {
            this._focusOnVoice = enabled;
            this._galaxyBudsSocket.setFocusOnVoice(enabled);
        };
    }

    updateAmbientVolume(level) {
        if (!this._featuresAmbientVolume)
            return;

        if (this._ambientLevel !== level) {
            this._ambientLevel = level;
            const maxVolume = this._features.ambientVolumeMax;
            this._props.box1SliderValue = Math.round(level * 100 / maxVolume);
            this.dataHandler?.setProps(this._props);
        }
    }

    updateNoiseReductionLevel(level) {
        if (!this._featuresNCVolume)
            return;

        if (this._ncLevel !== level) {
            this._ncLevel = level;
            const maxVolume = this._features.noiseReductionLevels;
            const value = Math.round(level * 100 / maxVolume);
            if (this._featuresAmbientVolume)
                this._props.box2SliderValue = value;
            else
                this._props.box1SliderValue = value;
            this.dataHandler?.setProps(this._props);
        }
    }

    _box1SliderValueChanged(value) {
        if (this._featuresAmbientVolume) {
            const maxVolume = this._features.ambientVolumeMax;
            const level = Math.round(value * maxVolume / 100);
            if (this._ambientLevel !== level) {
                this._ambientLevel = level;
                this._galaxyBudsSocket.setAmbientVolume(level);
            }
        } else if (this._featuresNCVolume) {
            const maxVolume = this._features.noiseReductionLevels;
            const level = Math.round(value * maxVolume / 100);
            if (this._ncLevel !== level) {
                this._ncLevel = level;
                this._galaxyBudsSocket.setNoiseCancellationLevel(level);
            }
        }
    }

    _box2SliderValueChanged(value) {
        if (this._featuresNCVolume && this._featuresAmbientVolume) {
            const maxVolume = this._features.noiseReductionLevels;
            const level = Math.round(value * maxVolume / 100);
            if (this._ncLevel !== level) {
                this._ncLevel = level;
                this._galaxyBudsSocket.setNoiseCancellationLevel(level);
            }
        }
    }

    updateDetectConversations(enabled) {
        if (!this._features.detectConversations)
            return;

        if (this._s2cenable !== enabled) {
            this._s2cenable = enabled;
            this._props.toggle1State = enabled ? 1 : 2;
            this.dataHandler?.setProps(this._props);
        }
    }

    _toggle2ButtonClicked(value) {
        if (!this._features.detectConversations)
            return;

        const enabled = value === 1;
        if (this._s2cenable !== enabled) {
            this._s2cenable = enabled;
            this._galaxyBudsSocket.setDetectConversations(enabled);
        }
        this._props.toggle2State = value;
        this.dataHandler?.setProps(this._props);
    }

    updateDetectConversationsDuration(duration) {
        if (!this._features.detectConversations)
            return;

        this._devInfo?.updateUI('s2c-time', duration);
    }

    _setDetectConversationConfig() {
        if (!this._features.detectConversations)
            return;

        const duration = this._devInfo.getValue('s2c-time');
        this._galaxyBudsSocket.setDetectConversationsDuration(duration);
    }

    updateEqPresets(presetCode) {
        this._devInfo?.updateUI('eq-preset', presetCode);
    }

    _setEqPreset() {
        const presetCode = this._devInfo.getValue('eq-preset');
        this._galaxyBudsSocket.setEqPresets(presetCode);
    }

    updateStereoBal(level) {
        if (!this._features.stereoPan)
            return;

        this._devInfo?.updateUI('stereo-bal', level);
    }

    _setStereoBalance() {
        if (!this._features.stereoPan)
            return;

        const level = this._devInfo.getValue('stereo-bal');
        this._galaxyBudsSocket.setStereoBalance(level);
    }

    updateTouchpadLock(lockEnabled) {
        const touchEnabled = !lockEnabled;
        this._devInfo?.updateUI('tp-enabled', touchEnabled);
    }

    _setTouchpadLock() {
        const touchEnabled = this._devInfo.getValue('tp-enabled');
        const lockEnabled = !touchEnabled;
        this._galaxyBudsSocket.setTouchPadLock(lockEnabled);
    }

    updateAdvanceTouchpadLock(touchProps) {
        if (!this._features.advancedTouchLock && !this._features.advancedTouchIsPinch)
            return;

        if (this._features.advancedTouchLock) {
            const touchEnabled = !touchProps.touchpadLock;
            const single = touchProps.singleTapOn;
            const dbl = touchProps.doubleTapOn;
            const triple = touchProps.tripleTapOn;
            const hold = touchProps.touchHoldOn;

            this._devInfo?.updateUI('tp-enabled', touchEnabled);
            this._devInfo?.updateUI('tp-adv-single', single);
            this._devInfo?.updateUI('tp-adv-double', dbl);
            this._devInfo?.updateUI('tp-adv-triple', triple);
            this._devInfo?.updateUI('tp-adv-hold', hold);
        } else {
            const single = touchProps.singleTapOn;
            const dbl = touchProps.doubleTapOn;
            const triple = touchProps.tripleTapOn;

            const mediaEnabled = single && dbl && triple;
            this._devInfo?.updateUI('tp-enabled', mediaEnabled);
        }

        if (this._features.advancedTouchLockForCalls) {
            const callDouble = touchProps.doubleTapForCallOn;
            const callHold = touchProps.touchHoldOnForCallOff;

            this._devInfo?.updateUI('tp-adv-call-double', callDouble);
            this._devInfo?.updateUI('tp-adv-call-hold', callHold);
        }

        if (this._features.lightingControl && touchProps.lightingMode) {
            const lighting = touchProps.lightingMode;

            this._devInfo?.updateUI('tp-lighting', lighting);
        }
    }

    updateLightingMode(lighting) {
        if (this._features.lightingControl)
            this._devInfo?.updateUI('tp-lighting', lighting);
    }

    _setTouchpadLck() {
        if (this._features.advancedTouchLock || this._features.advancedTouchIsPinch)
            this._setAdvancedTouchConfig();
        else
            this._setTouchpadLock();
    }

    _setAdvancedTouchConfig() {
        if (!this._features.advancedTouchLock && !this._features.advancedTouchIsPinch)
            return;

        const props = {};
        if (this._features.advancedTouchLock) {
            props.touchpadLock = !this._devInfo.getValue('tp-enabled');
            props.singleTapOn = this._devInfo.getValue('tp-adv-single');
            props.doubleTapOn = this._devInfo.getValue('tp-adv-double');
            props.tripleTapOn = this._devInfo.getValue('tp-adv-triple');
            props.touchHoldOn = this._devInfo.getValue('tp-adv-hold');
        } else {
            const touchEnabled = this._devInfo.getValue('tp-enabled');
            props.touchpadLock = true;
            props.singleTapOn = touchEnabled;
            props.doubleTapOn = touchEnabled;
            props.tripleTapOn = touchEnabled;
            props.touchHoldOn = true;
        }

        if (this._features.advancedTouchLockForCalls) {
            props.doubleTapForCallOn = this._devInfo.getValue('tp-adv-call-double');
            props.touchHoldOnForCallOff = this._devInfo.getValue('tp-adv-call-hold');
        }

        if (this._features.lightingControl)
            props.lightingMode = this._devInfo.getValue('tp-lighting');

        this._galaxyBudsSocket.setTouchPadAdvance(props);
    }

    updateTouchpadOptionL(leftMode) {
        this._devInfo?.updateUI('th-left', leftMode);
    }

    updateTouchpadOptionR(rightMode) {
        this._devInfo?.updateUI('th-right', rightMode);
    }

    _setTouchAndHold() {
        const left = this._devInfo.getValue('th-left');
        const right = this._devInfo.getValue('th-right');
        const props = {left, right};
        this._galaxyBudsSocket.setTouchAndHoldLRModes(props);
    }

    updateNoiseControlCycle(props) {
        if (!this._features.noiseControl)
            return;

        const rightVal = (props.off ? 1 : 0) << 0 | (props.ambient ? 1 : 0) << 1 |
            (props.anc ? 1 : 0) << 2 |
            (this._features.adaptiveNoiseControl ? (props.adaptive ? 1 : 0) << 3 : 0);

        const leftVal =
            !this._features.noiseControlModeDualSide ? rightVal : (props.leftOff ? 1 : 0) << 0 |
                (props.leftAmbient ? 1 : 0) << 1 | (props.leftAnc ? 1 : 0) << 2 |
                (this._features.adaptiveNoiseControl ? (props.leftAdaptive ? 1 : 0) << 3 : 0);

        this._devInfo?.updateUI('nc-cycle-right', rightVal);

        if (this._features.noiseControlModeDualSide)
            this._devInfo?.updateUI('nc-cycle-left', leftVal);
    }

    _setNoiseControlConfig() {
        if (!this._features.noiseControl)
            return;

        const rightVal = this._devInfo.getValue('nc-cycle-right');
        const leftVal = this._features.noiseControlModeDualSide
            ? this._devInfo.getValue('nc-cycle-left') : rightVal;

        const right = {
            off: !!(rightVal & 1 << 0),
            ambient: !!(rightVal & 1 << 1),
            anc: !!(rightVal & 1 << 2),
            adaptive: !!(rightVal & 1 << 3),
        };

        const left = {
            off: !!(leftVal & 1 << 0),
            ambient: !!(leftVal & 1 << 1),
            anc: !!(leftVal & 1 << 2),
            adaptive: !!(leftVal & 1 << 3),
        };

        const payload = {right, left};

        if (this._features.noiseTouchAndHoldNewVersion)
            this._galaxyBudsSocket.setNcCycle(payload);
        else
            this._galaxyBudsSocket.setNcCycleLegacy(payload);
    }

    updateSideToneEnabled(level) {
        if (!this._features.ambientSidetone)
            return;

        this._devInfo?.updateUI('sidetone', level);
    }

    _setAmbientSidetone() {
        if (!this._features.ambientSidetone)
            return;

        const level = this._devInfo.getValue('sidetone');
        this._galaxyBudsSocket.setSideTone(level);
    }

    updateNoiseControlsWithOneEarbud(enabled) {
        if (!this._features.noiseControlsWithOneEarbud)
            return;

        this._devInfo?.updateUI('nc-one', enabled);
    }

    _setNcOne() {
        this._configureANC();
        this._setNcOneEarbud();
    }

    _setNcOneEarbud() {
        if (!this._features.noiseControlsWithOneEarbud)
            return;

        const enabled = this._devInfo.getValue('nc-one');
        this._galaxyBudsSocket.setNoiseControlsWithOneEarbud(enabled);
    }



    updateOutsideDoubleTap(enabled) {
        if (!this._features.doubleTapVolume)
            return;

        this._devInfo?.updateUI('2tap-vol', enabled);
    }

    _setDoubleTapVolume() {
        if (!this._features.doubleTapVolume)
            return;

        const enabled = this._devInfo.getValue('2tap-vol');
        this._galaxyBudsSocket.setOutsideDoubleTap(enabled);
    }

    updateAmbientCustomization(props) {
        if (!this._features.ambientCustomize)
            return;

        this._devInfo?.updateUI('amb-enable', props.enable);
        this._devInfo?.updateUI('amb-left', props.leftVolume);
        this._devInfo?.updateUI('amb-right', props.rightVolume);
        this._devInfo?.updateUI('amb-tone', props.soundtone);
    }

    _setAmbientCustomize() {
        if (!this._features.ambientCustomize)
            return;

        const props = {
            enable: this._devInfo.getValue('amb-enable'),
            leftVolume: this._devInfo.getValue('amb-left'),
            rightVolume: this._devInfo.getValue('amb-right'),
            soundtone: this._devInfo.getValue('amb-tone'),
        };

        this._galaxyBudsSocket.setCustomizeAmbientSound(props);
    }

    _setRingMyBuds() {
        const state = this._devInfo.getValue('ring-state');
        this._galaxyBudsSocket?.setRingMyBuds(state);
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

        this._galaxyBudsSocket?.destroy();
        this._galaxyBudsSocket = null;

        if (this._devInfoSignalId)
            this._devInfo?.disconnect(this._devInfoSignalId);
        this._devInfoSignalId = null;
        this._devInfo = null;

        if (this._dataHandlerId)
            this.dataHandler?.disconnect(this._dataHandlerId);
        this._dataHandlerId = null;
        this.dataHandler = null;

        this._mediaController?.destroy();
        this._mediaController = null;
        this._settings = null;
        this._battInfoRecieved = false;
    }
});


