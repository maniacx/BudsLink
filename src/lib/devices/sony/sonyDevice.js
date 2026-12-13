'use strict';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {createLogger, getDeviceIdentifier} from '../logger.js';
import {getBluezDeviceProxy} from '../../bluezDeviceProxy.js';
import {buds2to1BatteryLevel} from '../deviceUtils.js';
import {DeviceInfo} from '../../deviceInfo.js';
import {createConfig, createProperties, DataHandler} from '../../dataHandler.js';
import {SonySocketV1} from './sonySocketV1.js';
import {SonySocketV2} from './sonySocketV2.js';
import {
    SonyConfiguration, AmbientSoundMode, AutoAsmSensitivity, ListeningMode,
    AudioCodec, DseeType
} from './sonyConfig.js';
import {BtDeviceState, DeviceManagementAction} from '../commonEmuns.js';

import {ConfigureWindow} from '../../../preferences/devices/sony/configureWindow.js';

const SonyUUIDv1 = '96cc203e-5068-46ad-b32d-e316f5e069ba';
const SonyUUIDv2 = '956c7b26-d49a-4ba8-b03f-b17d393cb6e2';
export const DeviceTypeSonyV1 = 'sonyV1';
export const DeviceTypeSonyV2 = 'sonyV2';

function isSony(dev, uuid) {
    if (!dev.uuids.includes(uuid))
        return false;

    return SonyConfiguration.some(model =>
        model.modaliasPrefix && dev.modalias?.includes(model.modaliasPrefix) ||
        model.pattern && model.pattern.test(dev.name)
    );
}

export function isSonyV1(dev) {
    return isSony(dev, SonyUUIDv1);
}

export function isSonyV2(dev) {
    return isSony(dev, SonyUUIDv2);
}

export const SonyDevice = GObject.registerClass({
    GTypeName: 'BudsLink_SonyDevice',
}, class SonyDevice extends GObject.Object {
    constructor(settings, devicePath, alias, extPath, profileManager, updateDeviceMapCb) {
        super();
        const identifier = getDeviceIdentifier(devicePath);
        const tag = `SonyDevice-${identifier}`;
        this._log = createLogger(tag);
        this._log.info('------------------- SonyDevice init -------------------');
        this._settings = settings;
        this._devicePath = devicePath;
        this._alias = alias;
        this._extPath = extPath;
        this._profileManager = profileManager;
        this.updateDeviceMapCb = updateDeviceMapCb;
        this._usesProtocolV2 = false;
        this._ignoreGsettingsChange = false;
        this._deviceListInfo = [];
        this._pendingBTOperations = new Map();

        this._initialize(profileManager);
    }

    _initialize(profileManager) {
        this._bluezDeviceProxy = getBluezDeviceProxy(this._devicePath);
        const uuids = this._bluezDeviceProxy.UUIDs;
        const modalias = this._bluezDeviceProxy.Modalias;

        if (uuids.includes(SonyUUIDv2))
            this._usesProtocolV2 = true;

        const modelData = SonyConfiguration.find(model =>
            model.modaliasPrefix && modalias.includes(model.modaliasPrefix)
        );

        if (!modelData)
            return;

        this._log.info(`Configuration: ${JSON.stringify(modelData, null, 2)}`);

        this._config = createConfig();
        this._props = createProperties();
        this._ambientMode = AmbientSoundMode.ANC_OFF;
        this._focusOnVoiceState = false;
        this._ambientLevel = 10;
        this._naMode = true;
        this._naSensitivity = AutoAsmSensitivity.STANDARD;
        this._fwVersion = '';

        this._callbacks = {
            updateFirmwareVersion: this.updateFirmwareVersion.bind(this),
            updateCapabilities: this.updateCapabilities.bind(this),
            updateBatteryProps: this.updateBatteryProps.bind(this),
            updateCodecIndicator: this.updateCodecIndicator.bind(this),
            updateUpscalingIndicator: this.updateUpscalingIndicator.bind(this),
            updateAmbientSoundControl: this.updateAmbientSoundControl.bind(this),
            updateSpeakToChatEnable: this.updateSpeakToChatEnable.bind(this),
            updateSpeakToChatConfig: this.updateSpeakToChatConfig.bind(this),
            updateEqualizer: this.updateEqualizer.bind(this),
            updateBgmMode: this.updateBgmMode.bind(this),
            updateCinemaMode: this.updateCinemaMode.bind(this),
            updateAudioSampling: this.updateAudioSampling.bind(this),
            updateButtonModesLeftRight: this.updateButtonModesLeftRight.bind(this),
            updateAmbientSoundButton: this.updateAmbientSoundButton.bind(this),
            updateVoiceNotifications: this.updateVoiceNotifications.bind(this),
            updateVoiceNotificationsVolume: this.updateVoiceNotificationsVolume.bind(this),
            updatePauseWhenTakenOff: this.updatePauseWhenTakenOff.bind(this),
            updateAutomaticPowerOff: this.updateAutomaticPowerOff.bind(this),
            updatePairingMode: this.updatePairingMode.bind(this),
            updateDeviceList: this.updateDeviceList.bind(this),
            updatePlaybackDevice: this.updatePlaybackDevice.bind(this),
            updateDeviceActionStatus: this.updateDeviceActionStatus.bind(this),
            updateSourceSwitchFixed: this.updateSourceSwitchFixed.bind(this),
        };

        this._batteryDualSupported = modelData.batteryDual ?? false;
        this._batteryCaseSupported = modelData.batteryCase ?? false;
        this._batterySingleSupported = modelData.batterySingle ?? false;

        this._noNoiseCancellingSupported = modelData.noNoiseCancelling ?? false;
        this._ambientSoundControlSupported = modelData.ambientSoundControl ?? false;
        this._windNoiseReductionSupported = modelData.windNoiseReduction ?? false;
        this._ambientSoundControlNASupported = modelData.ambientSoundControlNA ?? false;

        this._speakToChatEnabledSupported = modelData.speakToChatEnabled ?? false;
        this._speakToChatConfigSupported = modelData.speakToChatConfig ?? false;

        this._equalizerSixBandsSupported = modelData.equalizerSixBands ?? false;
        this._equalizerTenBandsSupported = modelData.equalizerTenBands ?? false;
        this._listeningModeSupported = modelData.listeningMode ?? false;
        this._audioUpsamplingSupported = modelData.audioUpsampling ?? false;

        this._buttonModesLeftRight = modelData.buttonModesLeftRight ?? false;
        this._ambientSoundControlButtonMode = modelData.ambientSoundControlButtonMode ?? false;

        this._voiceNotificationsSupported = modelData.voiceNotifications ?? false;
        this._voiceNotificationsVolumeSupported = modelData.voiceNotificationsVolume ?? false;

        this._pauseWhenTakenOffSupported = modelData.pauseWhenTakenOff ?? false;
        this._automaticPowerOffWhenTakenOffSupported =
            modelData.automaticPowerOffWhenTakenOff ?? false;

        this._automaticPowerOffByTimeSupported =
            modelData.automaticPowerOffByTime ?? false;

        this._dualConnection = modelData.dualConnection ?? false;
        this._hasRoutingIndicator = modelData.dualConnection?.hasRoutingIndicator ?? false;
        this._hasRoutingControl = modelData.dualConnection?.hasRoutingControl ?? false;
        this._hasActiveFix = modelData.dualConnection?.hasActiveFix ?? false;

        this._modelData = modelData;
        this._config.showSettingsButton = true;

        if (this._ambientSoundControlSupported) {
            this._config.toggle1Title = _('Noise Control');
            this._config.toggle1Button1Icon = 'bbm-anc-off-symbolic';
            this._config.toggle1Button1Name = _('Off');
            this._config.toggle1Button2Icon = 'bbm-transperancy-symbolic';
            this._config.toggle1Button2Name = _('Ambient');
            if (!this._noNoiseCancellingSupported) {
                this._config.toggle1Button3Icon = 'bbm-anc-on-symbolic';
                this._config.toggle1Button3Name = _('Noise Cancellation');
            }
            this._config.optionsBox1 = ['check-button', 'slider'];
            this._config.box1SliderTitle = _('Ambient Level');

            if (this._ambientSoundControlNASupported) {
                this._config.box1CheckButton = [_('Auto Ambient'), _('Focus on Voice')];
                this._config.optionsBox2 = ['check-button', 'radio-button'];
                this._config.box2CheckButton = [_('Auto Ambient'), _('Focus on Voice')];
                this._config.box2RadioTitle = _('Auto Ambient Sensitivity');
                this._config.box2RadioButton = [_('Standard'), _('High'), _('Low')];
            } else {
                this._config.box1CheckButton = [_('Focus on Voice')];
            }

            /*
            if (this._windNoiseReductionSupported) {
                this._config.optionsBox3 = ['check-button'];
                this._config.box3CheckButton = [_('Wind Noise Reduction')];
            }
*/
        }

        if (this._speakToChatEnabledSupported) {
            this._config.toggle2Title = _('Conversation Awareness');
            this._config.toggle2Button1Icon = 'bbm-ca-on-symbolic';
            this._config.toggle2Button1Name = _('On');
            this._config.toggle2Button2Icon = 'bbm-ca-off-symbolic';
            this._config.toggle2Button2Name = _('Off');
        }

        const bandCount = this._equalizerTenBandsSupported ? 10 : 6;
        const initialCustomEqValues = Array(bandCount).fill(0);

        this._initializeDeviceInfo(modelData.name, initialCustomEqValues);
        this._updateIcons();

        const type = this._usesProtocolV2 ? DeviceTypeSonyV2 : DeviceTypeSonyV1;
        const uuid = this._usesProtocolV2 ? SonyUUIDv2 : SonyUUIDv1;
        const SocketClass = this._usesProtocolV2 ? SonySocketV2 : SonySocketV1;
        const profile = {type, uuid};

        this._sonySocket = new SocketClass(
            this._devicePath,
            profileManager,
            profile,
            modelData,
            this._callbacks
        );
    }

    _initializeDeviceInfo() {
        const features = [
            {key: 'alias', default: this._alias, persist: true},
            {key: 'icon', default: this._modelData.budsIcon, persist: true},
            {key: 'fw-version', default: this._fwVersion, persist: true},
        ];

        if (this._batteryCaseSupported)
            features.push({key: 'case', default: this._modelData.case, persist: true});

        if (this._speakToChatConfigSupported) {
            features.push({key: 's2c-sensitivity', default: 0, persist: true});
            features.push({key: 's2c-duration', default: 0, persist: true});
        }

        if (this._listeningModeSupported) {
            features.push({key: 'bgm-mode', default: 1, persist: true});
            features.push({key: 'bgm-distance', default: 0, persist: true});
        }

        if (this._equalizerSixBandsSupported || this._equalizerTenBandsSupported) {
            const bandCount = this._equalizerTenBandsSupported ? 10 : 6;
            const initialCustomEqValues = Array(bandCount).fill(0);
            features.push({key: 'eq-preset', default: 0, persist: true});
            features.push({key: 'eq-custom', default: initialCustomEqValues, persist: true});
        }

        if (this._audioUpsamplingSupported)
            features.push({key: 'dsee', default: 0, persist: true});

        if (this._buttonModesLeftRight) {
            features.push({key: 'btn-left', default: 0, persist: true});
            features.push({key: 'btn-right', default: 0, persist: true});
        }

        if (this._ambientSoundControlButtonMode)
            features.push({key: 'amb-btn-mode', default: 1, persist: true});

        if (this._voiceNotificationsSupported)
            features.push({key: 'voice-noti', default: true, persist: true});

        if (this._voiceNotificationsVolumeSupported)
            features.push({key: 'voice-vol', default: 0, persist: true});

        if (this._pauseWhenTakenOffSupported)
            features.push({key: 'pause-takeoff', default: true, persist: true});

        if (this._automaticPowerOffWhenTakenOffSupported)
            features.push({key: 'auto-power', default: true, persist: true});

        if (this._automaticPowerOffByTimeSupported)
            features.push({key: 'auto-power-time', default: 0, persist: true});

        if (this._dualConnection) {
            features.push({key: 'dev-mgmt', default: [], persist: true});
            features.push({key: 'pairing-mode', default: false, persist: true});
            features.push({key: 'dev-mgmt-action', default: {action: 0, id: ''}, relay: true});
        }

        if (this._hasRoutingIndicator || this._hasRoutingControl)
            features.push({key: 'active-dev', default: '', persist: true});

        if (this._hasActiveFix)
            features.push({key: 'active-fix', default: false, persist: true});

        this._devInfo = new DeviceInfo({
            settings: this._settings,
            settingsKey: 'sony-list',
            devicePath: this._devicePath,
            features,
        });

        if (this._alias)
            this._devInfo.updateUI('alias', this._alias);

        if (this._fwVersion)
            this._devInfo.updateUI('fw-version', this._fwVersion);

        this._audioUpsampling = this._devInfo.getValue('dsee');

        const featureCallbacks = {
            'icon': () => this._updateIcons(),
            'case': () => this._updateIcons(),
            's2c-sensitivity': () => this._setSpeakToChatConfig(),
            's2c-duration': () => this._setSpeakToChatConfig(),
            'bgm-mode': () => this._setBgmMode(),
            'bgm-distance': () => this._setBgmMode(),
            'eq-preset': () => this._setEqualizerPreset(),
            'eq-custom': () => this._setEqualizerCustomBands(),
            'dsee': () => this._setAudioUpsampling(),
            'btn-left': () => this._setButtonModes(),
            'btn-right': () => this._setButtonModes(),
            'amb-btn-mode': () => this._setAmbientButtonMode(),
            'voice-noti': () => this._setVoiceNotifications(),
            'voice-vol': () => this._setVoiceNotificationsVolume(),
            'pause-takeoff': () => this._setPauseWhenTakenOff(),
            'auto-power': () => this._setAutoPowerOff(),
            'auto-power-time': () => this._setAutoPowerOff(),
            'pairing-mode': () => this._setPairingMode(),
            'active-fix': () => this._setSourceSwitchFixed(),
            'dev-mgmt-action': () => {
                const action = this._devInfo.getValue('dev-mgmt-action');

                switch (action.action) {
                    case DeviceManagementAction.Connect:
                        this._connectBTDevice(action.id);
                        break;

                    case DeviceManagementAction.Disconnect:
                        this._disconnectBTDevice(action.id);
                        break;

                    case DeviceManagementAction.Remove:
                        this._removeBTDevice(action.id);
                        break;

                    case DeviceManagementAction.Routing:
                        if (this._hasRoutingControl)
                            this._setRoutingBTDevice(action.id);
                        break;
                }
            },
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
        if (this._batteryDualSupported) {
            this._config.battery2ShowOnDisconnect = true;
            this._config.battery1Icon = `${commonIcon}-left`;
            this._config.battery2Icon = `${commonIcon}-right`;
        } else {
            this._config.battery1Icon = this._devInfo.getValue('icon');
        }

        if (this._batteryCaseSupported)
            this._config.battery3Icon = this._devInfo.getValue('case');

        this.dataHandler?.setConfig(this._config);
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

        this._props.toggle1Visible = this._ambientSoundControlSupported;
        this._props.toggle2Visible = this._speakToChatEnabledSupported;

        this._dataHandlerId = this.dataHandler.connect(
            'ui-action', (o, command, value) => {
                if (command === 'toggle1State')
                    this._toggle1ButtonClicked(value);

                if (command === 'toggle2State')
                    this._toggle2ButtonClicked(value);

                if (command === 'box1SliderValue')
                    this._box1SliderValueChanged(value);

                if (command === 'box1CheckButton1State')
                    this._box1CheckButton1StateChanged(value);

                if (command === 'box2CheckButton1State')
                    this._box2CheckButton1StateChanged(value);

                if (command === 'box1CheckButton2State')
                    this._box1CheckButton2StateChanged(value);

                if (command === 'box2CheckButton2State')
                    this._box2CheckButton2StateChanged(value);

                if (command === 'box2RadioButtonState')
                    this._box2RadioButtonStateChanged(value);

                if (command === 'settingsButtonClicked')
                    this._settingsButtonClicked();
            }
        );
    }


    updateFirmwareVersion(fwVersion) {
        this._fwVersion = fwVersion;
        this._devInfo?.updateUI('fw-version', fwVersion);
    }

    updateCapabilities(supportsCodecIndicator, supportsUpscalingIndicator) {
        this._supportsCodecIndicator = supportsCodecIndicator;
        this._supportsUpscalingIndicator =
                supportsUpscalingIndicator && this._audioUpsamplingSupported;

        this._label1IsUpscaling = false;

        if (supportsCodecIndicator && this._supportsUpscalingIndicator) {
            this._config.labelIndicatorEnabled = 2;
            this._label1IsUpscaling = false;
        } else if (supportsCodecIndicator || this._supportsUpscalingIndicator) {
            this._config.labelIndicatorEnabled = 1;
            this._label1IsUpscaling = !supportsCodecIndicator;
        } else {
            this._config.labelIndicatorEnabled = 0;
        }
        this.dataHandler?.setConfig(this._config);
    }

    updateCodecIndicator(codec) {
        if (!this._supportsCodecIndicator)
            return;

        let text = '';

        switch (codec) {
            case AudioCodec.SBC:
                text = 'SBC';
                break;
            case AudioCodec.AAC:
                text = 'AAC';
                break;
            case AudioCodec.LDAC:
                text = 'LDAC';
                break;
            case AudioCodec.APT_X:
                text = 'aptX';
                break;
            case AudioCodec.APT_X_HD:
                text = 'aptX HD';
                break;
            case AudioCodec.LC3:
                text = 'LC3';
                break;
            default:
                text = '';
                break;
        }

        if (!this._label1IsUpscaling)
            this._props.labelIndicator1 = text;

        this.dataHandler?.setProps(this._props);
    }

    updateUpscalingIndicator(type) {
        if (!this._supportsUpscalingIndicator)
            return;

        let text = '';

        switch (type) {
            case DseeType.DSEE_HX:
                text = 'DSEE HX';
                break;
            case DseeType.DSEE:
                text = 'DSEE';
                break;
            case DseeType.DSEE_HX_AI:
                text = 'DSEE EX';
                break;
            case DseeType.DSEE_ULTIMATE:
                text = 'DSEE EX';
                break;
            default:
                text = '';
                break;
        }

        if (!this._audioUpsampling)
            text = '';

        if (this._label1IsUpscaling)
            this._props.labelIndicator1 = text;
        else
            this._props.labelIndicator2 = text;

        this.dataHandler?.setProps(this._props);
    }

    updateBatteryProps(props) {
        this._props = {...this._props, ...props};
        if (!this._battInfoRecieved)
            this._startConfiguration(props);

        if (this._batteryDualSupported)
            this._props.computedBatteryLevel = buds2to1BatteryLevel(props);
        else
            this._props.computedBatteryLevel = props.battery1Level;


        this.dataHandler?.setProps(this._props);
    }

    updateAmbientSoundControl(mode, focusOnVoiceState, level, naMode, naSensitivity) {
        if (!this._ambientSoundControlSupported)
            return;

        this._ambientMode = mode;
        this._focusOnVoiceState = focusOnVoiceState;
        this._ambientLevel = level;
        this._naMode = naMode;
        this._naSensitivity = naSensitivity;

        if (mode === AmbientSoundMode.ANC_OFF) {
            this._props.toggle1State = 1;
            this._props.optionsBoxVisible = 0;
        } else if (mode === AmbientSoundMode.AMBIENT) {
            this._props.toggle1State = 2;
            this._props.optionsBoxVisible = this._ambientSoundControlNASupported && naMode ? 2 : 1;
        } else if (mode === AmbientSoundMode.ANC_ON && !this._noNoiseCancellingSupported) {
            this._props.toggle1State = 3;
            this._props.optionsBoxVisible = 0;
        }

        if (this._ambientSoundControlNASupported) {
            this._props.box1CheckButton1State = naMode ? 1 : 0;
            this._props.box1CheckButton2State = focusOnVoiceState ? 1 : 0;
            this._props.box2CheckButton1State = naMode ? 1 : 0;
            this._props.box2CheckButton2State = focusOnVoiceState ? 1 : 0;
            this._props.box2RadioButtonState = naSensitivity + 1;
        } else {
            this._props.box1CheckButton1State = focusOnVoiceState ? 1 : 0;
        }

        this._props.box1SliderValue = level * 100 / 20;

        this.dataHandler?.setProps(this._props);
    }

    _toggle1ButtonClicked(index) {
        if (!this._ambientSoundControlSupported)
            return;

        if (index === 1) {
            this._ambientMode = AmbientSoundMode.ANC_OFF;
            this._props.optionsBoxVisible = 0;
            this._props.toggle1State = 1;
        } else if (index === 2) {
            this._ambientMode = AmbientSoundMode.AMBIENT;
            this._props.optionsBoxVisible = this._ambientSoundControlNASupported &&
                this._naMode ? 2 : 1;
            this._props.toggle1State = 2;
        } else if (index === 3) {
            this._ambientMode = AmbientSoundMode.ANC_ON;
            this._props.optionsBoxVisible = 0;
            this._props.toggle1State = 3;
        }
        this.dataHandler?.setProps(this._props);
        this._sonySocket.setAmbientSoundControl(this._ambientMode, this._focusOnVoiceState,
            this._ambientLevel, this._naMode, this._naSensitivity);
    }

    _box1SliderValueChanged(value) {
        if (!this._ambientSoundControlSupported)
            return;

        this._props.box1SliderValue = value;
        this.dataHandler?.setProps(this._props);

        const ambientLevel = Math.round(value / 100 * 20);
        if (this._ambientLevel !== ambientLevel) {
            this._ambientLevel = ambientLevel;
            this._sonySocket.setAmbientSoundControl(this._ambientMode, this._focusOnVoiceState,
                this._ambientLevel, this._naMode, this._naSensitivity);
        }
    }

    _box1CheckButton1StateChanged(value) {
        if (!this._ambientSoundControlSupported)
            return;

        let sendPacket = false;
        if (this._ambientSoundControlNASupported) {
            this._props.optionsBoxVisible = value === 1 ? 2 : 1;
            this._props.box1CheckButton1State  = value;
            this._props.box2CheckButton1State  = value;
            this.dataHandler?.setProps(this._props);

            const naMode = value === 1;
            if (naMode !== this._naMode) {
                this._naMode = naMode;
                sendPacket = true;
            }
        } else {
            const focusOnVoice = value === 1;
            if (focusOnVoice !== this._focusOnVoiceState) {
                this._focusOnVoiceState = focusOnVoice;
                sendPacket = true;
            }
        }

        if (sendPacket) {
            this._sonySocket.setAmbientSoundControl(this._ambientMode, this._focusOnVoiceState,
                this._ambientLevel, this._naMode, this._naSensitivity);
        }
    }

    _box2CheckButton1StateChanged(value) {
        if (!this._ambientSoundControlSupported)
            return;

        let sendPacket = false;
        this._props.optionsBoxVisible = value === 1 ? 2 : 1;
        this._props.box1CheckButton1State  = value;
        this._props.box2CheckButton1State  = value;
        this.dataHandler?.setProps(this._props);

        const naMode = value === 1;
        if (naMode !== this._naMode) {
            this._naMode = naMode;
            sendPacket = true;
        }

        if (sendPacket) {
            this._sonySocket.setAmbientSoundControl(this._ambientMode, this._focusOnVoiceState,
                this._ambientLevel, this._naMode, this._naSensitivity);
        }
    }

    _box1CheckButton2StateChanged(value) {
        if (!this._ambientSoundControlSupported)
            return;

        let sendPacket = false;
        this._props.box1CheckButton2State  = value;
        this._props.box2CheckButton2State  = value;
        this.dataHandler?.setProps(this._props);

        const focusOnVoice = value === 1;
        if (focusOnVoice !== this._focusOnVoiceState) {
            this._focusOnVoiceState = focusOnVoice;
            sendPacket = true;
        }

        if (sendPacket) {
            this._sonySocket.setAmbientSoundControl(this._ambientMode, this._focusOnVoiceState,
                this._ambientLevel, this._naMode, this._naSensitivity);
        }
    }

    _box2CheckButton2StateChanged(value) {
        if (!this._ambientSoundControlSupported)
            return;

        let sendPacket = false;
        this._props.box1CheckButton2State  = value;
        this._props.box2CheckButton2State  = value;
        this.dataHandler?.setProps(this._props);

        const focusOnVoice = value === 1;
        if (focusOnVoice !== this._focusOnVoiceState) {
            this._focusOnVoiceState = focusOnVoice;
            sendPacket = true;
        }

        if (sendPacket) {
            this._sonySocket.setAmbientSoundControl(this._ambientMode, this._focusOnVoiceState,
                this._ambientLevel, this._naMode, this._naSensitivity);
        }
    }

    _box2RadioButtonStateChanged(value) {
        if (!this._ambientSoundControlSupported)
            return;

        const naSensitivity = value - 1;
        this._props.box2RadioButtonState = value;
        this.dataHandler?.setProps(this._props);

        if (naSensitivity !== this._naSensitivity) {
            this._naSensitivity = naSensitivity;
            this._sonySocket.setAmbientSoundControl(this._ambientMode, this._focusOnVoiceState,
                this._ambientLevel, this._naMode, this._naSensitivity);
        }
    }

    updateSpeakToChatEnable(enabled) {
        if (!this._speakToChatEnabledSupported)
            return;

        this._props.toggle2State = enabled ? 1 : 2;
        this.dataHandler?.setProps(this._props);
    }

    _toggle2ButtonClicked(index) {
        if (!this._speakToChatEnabledSupported)
            return;

        this._props.toggle2State = index;
        this.dataHandler?.setProps(this._props);

        if (index === 1)
            this._sonySocket.setSpeakToChatEnabled(true);
        else if (index === 2)
            this._sonySocket.setSpeakToChatEnabled(false);
    }

    updateSpeakToChatConfig(speak2ChatSensitivity, speak2ChatTimeout) {
        if (!this._speakToChatConfigSupported)
            return;

        this._devInfo?.updateUI('s2c-sensitivity', speak2ChatSensitivity);
        this._devInfo?.updateUI('s2c-duration', speak2ChatTimeout);
    }

    _setSpeakToChatConfig() {
        if (!this._speakToChatConfigSupported)
            return;

        const speak2ChatSensitivity = this._devInfo.getValue('s2c-sensitivity');
        const speak2ChatTimeout = this._devInfo.getValue('s2c-duration');
        this._sonySocket.setSpeakToChatConfig(speak2ChatSensitivity, speak2ChatTimeout);
    }

    updateBgmMode(enable, distance) {
        if (!this._listeningModeSupported)
            return;

        const mode = enable ? ListeningMode.BGM : ListeningMode.STANDARD;
        this._devInfo?.updateUI('bgm-mode', mode);
        this._devInfo?.updateUI('bgm-distance', distance);
    }

    updateCinemaMode(enable) {
        if (!this._listeningModeSupported && !enable)
            return;

        const mode = ListeningMode.CINEMA;
        this._devInfo?.updateUI('bgm-mode', mode);
    }

    _setBgmMode() {
        if (!this._listeningModeSupported)
            return;

        const mode = this._devInfo.getValue('bgm-mode');
        const distance = this._devInfo.getValue('bgm-distance');
        this._sonySocket.setListeningMode(mode, distance);
    }

    updateEqualizer(presetCode, customBands) {
        if (!this._equalizerSixBandsSupported && !this._equalizerTenBandsSupported)
            return;

        this._devInfo?.updateUI('eq-preset', presetCode);
        this._devInfo?.updateUI('eq-custom', customBands);
    }

    _setEqualizerPreset() {
        if (!this._equalizerSixBandsSupported && !this._equalizerTenBandsSupported)
            return;

        const eqPreset = this._devInfo.getValue('eq-preset');
        this._sonySocket.setEqualizerPreset(eqPreset);
    }

    _setEqualizerCustomBands() {
        const eqPreset = this._devInfo.getValue('eq-preset');
        const eqCustom = this._devInfo.getValue('eq-custom');
        if (this._equalizerSixBandsSupported && eqCustom.length === 6 ||
            this._equalizerTenBandsSupported && eqCustom.length === 10)
            this._sonySocket.setEqualizer(eqPreset, eqCustom);
    }

    updateAudioSampling(enabled) {
        if (!this._audioUpsamplingSupported)
            return;

        this._audioUpsampling = enabled ? 1 : 0;
        this._devInfo?.updateUI('dsee', this._audioUpsampling);
    }

    _setAudioUpsampling() {
        if (!this._audioUpsamplingSupported)
            return;

        this._audioUpsampling = this._devInfo.getValue('dsee');
        const enabled = this._audioUpsampling === 1;
        this._sonySocket.setAudioUpsampling(enabled);
    }

    updateButtonModesLeftRight(leftMode, rightMode) {
        if (!this._buttonModesLeftRight)
            return;

        this._devInfo?.updateUI('btn-left', leftMode);
        this._devInfo?.updateUI('btn-right', rightMode);
    }

    _setButtonModes() {
        if (!this._buttonModesLeftRight)
            return;

        const leftMode = this._devInfo.getValue('btn-left');
        const rightMode = this._devInfo.getValue('btn-right');
        this._sonySocket.setButtonModesLeftRight(leftMode, rightMode);
    }

    updateAmbientSoundButton(mode) {
        if (!this._ambientSoundControlButtonMode)
            return;

        this._devInfo?.updateUI('amb-btn-mode', mode);
    }

    _setAmbientButtonMode() {
        if (!this._ambientSoundControlButtonMode)
            return;

        const mode = this._devInfo.getValue('amb-btn-mode');
        this._sonySocket.setAmbientSoundButton(mode);
    }

    updateVoiceNotifications(enabled) {
        if (!this._voiceNotificationsSupported)
            return;

        this._devInfo?.updateUI('voice-noti', enabled);
    }

    _setVoiceNotifications() {
        if (!this._voiceNotificationsSupported)
            return;

        const enabled = this._devInfo.getValue('voice-noti');
        this._sonySocket.setVoiceNotifications(enabled);
    }


    updateVoiceNotificationsVolume(vol) {
        if (!this._voiceNotificationsVolumeSupported)
            return;

        this._devInfo?.updateUI('voice-vol', vol);
    }

    _setVoiceNotificationsVolume() {
        if (!this._voiceNotificationsVolumeSupported)
            return;

        const vol = this._devInfo.getValue('voice-vol');
        this._sonySocket.setVoiceNotificationsVolume(vol);
    }

    updatePauseWhenTakenOff(enabled) {
        if (!this._pauseWhenTakenOffSupported)
            return;

        this._devInfo?.updateUI('pause-takeoff', enabled);
    }

    _setPauseWhenTakenOff() {
        if (!this._pauseWhenTakenOffSupported)
            return;

        const enabled = this._devInfo.getValue('pause-takeoff');
        this._sonySocket.setPauseWhenTakenOff(enabled);
    }

    updateAutomaticPowerOff(enabled, time) {
        if (!this._automaticPowerOffWhenTakenOffSupported)
            return;

        this._devInfo?.updateUI('auto-power', enabled);
        if (this._automaticPowerOffByTimeSupported)
            this._devInfo?.updateUI('auto-power-time', time);
    }

    _setAutoPowerOff() {
        if (!this._automaticPowerOffWhenTakenOffSupported)
            return;

        const enabled = this._devInfo.getValue('auto-power');
        let time = 0;
        if (this._automaticPowerOffByTimeSupported)
            time = this._devInfo.getValue('auto-power-time');

        this._sonySocket.setAutomaticPowerOff(enabled, time);
    }

    updatePairingMode(enabled) {
        this._log.info(`updatePairingMode enabled: ${enabled}`);
        this._devInfo?.updateUI('pairing-mode', enabled);
    }

    _setPairingMode() {
        const enabled = this._devInfo.getValue('pairing-mode');
        this._sonySocket?.setPairingMode(enabled);
    }

    updateDeviceList(devices, routingMac) {
        this._deviceListInfo = devices.map(device => ({
            id: device.mac,
            name: device.name,
            connected: device.connected,
            state: BtDeviceState.Ready,
        }));

        this._devInfo?.updateUI('dev-mgmt', this._deviceListInfo);
        this._devInfo?.updateUI('active-dev', routingMac);
    }

    _startBTTimeout(id, operation) {
        const timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => {
            const pending = this._pendingBTOperations.get(id);

            if (!pending)
                return GLib.SOURCE_REMOVE;

            const device = this._deviceListInfo.find(info => info.id === id);

            if (device) {
                device.state = BtDeviceState.Ready;
                this._devInfo?.updateUI('dev-mgmt', this._deviceListInfo);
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

    updateDeviceActionStatus(action, result, mac) {
        const device = this._deviceListInfo.find(info => info.id === mac);
        if (!device)
            return;

        let inProgress = false;
        let isReady = false;
        if (result === 0x02 || result === 0x12 || result === 0x22 ||
                result === 0x03 || result === 0x13 || result === 0x23)
            inProgress = true;

        if (result === 0x00 || result === 0x10 || result === 0x20)
            isReady = true;

        if (inProgress || isReady) {
            if (action === 0x01) {
                device.connected = true;
                device.state = inProgress ? BtDeviceState.Processing : BtDeviceState.Ready;
            } else if (action === 0x00) {
                device.connected = false;
                device.state = BtDeviceState.Ready;
            } else if (action === 0x02) {
                this._deviceListInfo = this._deviceListInfo.filter(info => info.id !== mac);
            }

            this._devInfo?.updateUI('dev-mgmt', this._deviceListInfo);
            this._stopBTTimeout(mac);
            return;
        }

        if (result === 0x01 || result === 0x03 || result === 0x11 || result === 0x13 ||
                    result === 0x21 || result === 0x23) {
            device.state = BtDeviceState.Ready;
            this._devInfo?.updateUI('dev-mgmt', this._deviceListInfo);
            this._stopBTTimeout(mac);
        }
    }

    _connectBTDevice(id) {
        const device = this._deviceListInfo.find(info => info.id === id);
        if (!device)
            return;

        if (this._pendingBTOperations.has(id))
            return;

        device.state = BtDeviceState.Processing;
        this._devInfo?.updateUI('dev-mgmt', this._deviceListInfo);

        this._startBTTimeout(id, 'connect');
        this._sonySocket?.connectDevice(id);
    }

    _disconnectBTDevice(id) {
        const device = this._deviceListInfo.find(info => info.id === id);
        if (!device)
            return;

        if (this._pendingBTOperations.has(id))
            return;

        device.state = BtDeviceState.Processing;
        this._devInfo?.updateUI('dev-mgmt', this._deviceListInfo);

        this._startBTTimeout(id, 'disconnect');
        this._sonySocket?.disconnectDevice(id);
    }

    _removeBTDevice(id) {
        const device = this._deviceListInfo.find(info => info.id === id);
        if (!device)
            return;

        if (this._pendingBTOperations.has(id))
            return;

        device.state = BtDeviceState.Processing;
        this._devInfo?.updateUI('dev-mgmt', this._deviceListInfo);

        this._startBTTimeout(id, 'remove');
        this._sonySocket?.unpairDevice(id);
    }

    updatePlaybackDevice(id) {
        this._devInfo?.updateUI('active-dev', id);
    }

    _setRoutingBTDevice(id) {
        this._sonySocket?.setSourceSwitch(id);
    }

    updateSourceSwitchFixed(enabled) {
        this._devInfo?.updateUI('active-fix', enabled);
    }

    _setSourceSwitchFixed() {
        const enabled = this._devInfo.getValue('active-fix');
        this._sonySocket?.setSourceSwitchFixed(enabled);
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

        this._bluezDeviceProxy = null;
        this._sonySocket?.destroy();
        this._sonySocket = null;

        for (const {timeoutId} of this._pendingBTOperations.values())
            GLib.Source.remove(timeoutId);

        this._pendingBTOperations.clear();

        if (this._dataHandlerId)
            this.dataHandler?.disconnect(this._dataHandlerId);
        this._dataHandlerId = null;
        this.dataHandler = null;
        if (this._settingsHandlerId)
            this._settings?.disconnect(this._settingsHandlerId);
        this._settingsHandlerId = null;
        this._settings = null;
        this._battInfoRecieved = false;
    }
});
