'use strict';
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {DropDownRowWidget} from './../../widgets/dropDownRowWidget.js';
import {SliderRowWidget} from './../../widgets/sliderRowWidget.js';
import {EqualizerWidget} from './../../widgets/equalizerWidget.js';
import {CheckBoxesRowWidget} from './../../widgets/checkBoxesRowWidget.js';
import {IconSelectorWidget} from './../../widgets/iconSelectorWidget.js';
import {DeviceManagementRow} from './../../widgets/deviceMgmtRowWidget.js';
import {
    EqualizerPreset, ListeningMode, BgmDistance, ButtonModes, AutoPowerOffTime
} from '../../../lib/devices/sony/sonyConfig.js';

export const ConfigureWindow = GObject.registerClass({
    GTypeName: 'BudsLink_SonyConfigureWindow',
}, class ConfigureWindow extends Adw.Window {
    constructor(devInfo, modelData) {
        super({
            default_width: 650,
            default_height: 650,
            width_request: 320,
            height_request: 100,
        });

        this._isCompactMode = false;

        this._devInfo = devInfo;
        this._modelData = modelData;

        this._breakpointCompact = new Adw.Breakpoint({
            condition: Adw.BreakpointCondition.parse('max-width: 500px'),
        });

        this._breakpointExpanded = new Adw.Breakpoint({
            condition: Adw.BreakpointCondition.parse('min-width: 550px'),
        });

        this.add_breakpoint(this._breakpointCompact);
        this.add_breakpoint(this._breakpointExpanded);

        this._breakpointCompact.connect('apply', () => {
            this._isCompactMode = true;
            this._updateCompactStatus();
        });

        this._breakpointExpanded.connect('apply', () => {
            this._isCompactMode = false;
            this._updateCompactStatus();
        });

        this.title = this._devInfo.getValue('alias');

        const toolViewBar = new Adw.ToolbarView();
        const headerBar = new Adw.HeaderBar();
        const page = new Adw.PreferencesPage();

        toolViewBar.add_top_bar(headerBar);
        toolViewBar.set_content(page);
        this.set_content(toolViewBar);

        const iconSelector = new IconSelectorWidget({
            hasMultiple: this._modelData.batteryDual,
            initialIcon: this._devInfo.getValue('icon'),
            hasCase: this._modelData.batteryCase,
            initialCaseIcon: this._modelData.batteryCase ? this._devInfo.getValue('case') : '',
            mac: this._devInfo.mac,
            fw: this._devInfo.getValue('fw-version'),
        });

        iconSelector.connect('notify::selected-icon', () => {
            this._devInfo.updateDevice('icon', iconSelector.selected_icon);
        });

        if (this._modelData.batteryCase) {
            iconSelector.connect('notify::selected-case-icon', () => {
                this._devInfo.updateDevice('case', iconSelector.selected_case_icon);
            });
        }

        page.add(iconSelector);

        if (this._modelData.speakToChatConfig) {
            const speak2ChatGroup = new Adw.PreferencesGroup({title: _('Conversation Awareness')});

            const sensitivityOptions = [_('Auto'), _('High'), _('Low')];
            const sensitivityValues = [0, 1, 2];
            this._sensitivityDropdown = new DropDownRowWidget({
                title: _('Voice Detection Sensitivity'),
                options: sensitivityOptions,
                values: sensitivityValues,
                initialValue: this._devInfo.getValue('s2c-sensitivity'),
            });

            this._sensitivityDropdown.connect('notify::selected-item', () => {
                const val = this._sensitivityDropdown.selected_item;
                this._devInfo.updateDevice('s2c-sensitivity', val);
            });

            speak2ChatGroup.add(this._sensitivityDropdown);

            const durationOptions = [_('Short'), _('Standard'), _('Long'), _('Off')];
            const durationValues = [0, 1, 2, 3];
            this._durationDropdown = new DropDownRowWidget({
                title: _('Duration'),
                options: durationOptions,
                values: durationValues,
                initialValue: this._devInfo.getValue('s2c-duration'),
            });

            this._durationDropdown.connect('notify::selected-item', () => {
                const val = this._durationDropdown.selected_item;
                this._devInfo.updateDevice('s2c-duration', val);
            });

            speak2ChatGroup.add(this._durationDropdown);
            page.add(speak2ChatGroup);
        }

        if (this._modelData.listeningMode) {
            const listeningModeGroup = new Adw.PreferencesGroup({
                title: _('Listening Mode'),
            });

            const listeningModes =  [
                _('Standard'),
                _('Background Music'),
                _('Cinema'),
            ];

            this._listeningModesValues = [
                ListeningMode.STANDARD,
                ListeningMode.BGM,
                ListeningMode.CINEMA,
            ];

            this._bgmModeDropdown = new DropDownRowWidget({
                title: _('Listening Mode'),
                options: listeningModes,
                values: this._listeningModesValues,
                initialValue: this._devInfo.getValue('bgm-mode'),
            });

            this._bgmModeDropdown.connect('notify::selected-item', () => {
                const val = this._bgmModeDropdown.selected_item;
                this._devInfo.updateDevice('bgm-mode', val);
                this._updateMenuSensitivity();
            });

            listeningModeGroup.add(this._bgmModeDropdown);

            const bgmDistance =  [
                _('My Room'),
                _('Living Room'),
                _('Cafe'),
            ];

            this._bgmDistanceValues = [
                BgmDistance.MY_ROOM,
                BgmDistance.LIVING_ROOM,
                BgmDistance.CAFE,
            ];

            this._bgmDistanceDropdown = new DropDownRowWidget({
                title: _('Background Music Effects'),
                options: bgmDistance,
                values: this._bgmDistanceValues,
                initialValue: this._devInfo.getValue('bgm-distance'),
            });

            this._bgmDistanceDropdown.connect('notify::selected-item', () => {
                const val = this._bgmDistanceDropdown.selected_item;
                this._devInfo.updateDevice('bgm-distance', val);
            });

            listeningModeGroup.add(this._bgmDistanceDropdown);
            page.add(listeningModeGroup);
        }

        if (this._modelData.equalizerSixBands || this._modelData.equalizerTenBands) {
            const equalizerGroup = new Adw.PreferencesGroup({title: _('Equalizer')});

            const eqPresets =  [
                _('Off'),
                _('Bright'),
                _('Excited'),
                _('Mellow'),
                _('Relaxed'),
                _('Vocals'),
                _('Treble Boost'),
                _('Bass Boost'),
                _('Speech'),
                _('Manual'),
                _('Custom 1'),
                _('Custom 2'),
            ];

            this._eqPresetValues = [
                EqualizerPreset.OFF,
                EqualizerPreset.BRIGHT,
                EqualizerPreset.EXCITED,
                EqualizerPreset.MELLOW,
                EqualizerPreset.RELAXED,
                EqualizerPreset.VOCAL,
                EqualizerPreset.TREBLE_BOOST,
                EqualizerPreset.BASS_BOOST,
                EqualizerPreset.SPEECH,
                EqualizerPreset.MANUAL,
                EqualizerPreset.CUSTOM_1,
                EqualizerPreset.CUSTOM_2,
            ];

            this._eqPresetDropdown = new DropDownRowWidget({
                title: _('Equalizer Preset'),
                subtitle: _('Change the sound signature'),
                options: eqPresets,
                values: this._eqPresetValues,
                initialValue: this._devInfo.getValue('eq-preset'),
                hasButton: true,
                buttonIcon: 'bbm-eq-symbolic',
                buttonTooltip: _('Custom Equalizer'),
                buttonVisibleFor: [EqualizerPreset.MANUAL, EqualizerPreset.CUSTOM_1,
                    EqualizerPreset.CUSTOM_2],
            });

            this._eqPresetDropdown.connect('notify::selected-item', () => {
                this._devInfo.updateDevice('eq-preset', this._eqPresetDropdown.selected_item);
            });

            equalizerGroup.add(this._eqPresetDropdown);

            const sixBandFreqs = [_('Bass'), _('400'), _('1k'), _('2.5k'), _('6.3k'), _('16k')];
            const tenBandFreqs = [_('31'), _('63'), _('125'), _('250'), _('500'),
                _('1k'), _('2k'), _('4k'), _('8k'), _('16k')];
            const freqs = this._modelData.equalizerTenBands ? tenBandFreqs : sixBandFreqs;
            const range = this._modelData.equalizerTenBands ? 6 : 10;
            const initialValues = this._devInfo.getValue('eq-custom');

            this._eq = new EqualizerWidget({
                freqs,
                initialValues,
                range,
                topBarTitle: _('Frequency (Hz)'),
                bottomBarTitle: _('Gain (dB)'),
            });

            this._eq.connect('eq-changed', (_w, arr) => {
                this._devInfo.updateDevice('eq-custom', arr);
            });

            this._eqPresetDropdown.connect('button-clicked', () => this._eq.present(this));

            page.add(equalizerGroup);

            if (this._modelData.listeningMode)
                this._updateMenuSensitivity();
        }

        if (this._modelData.audioUpsampling) {
            const upscalingGrp = new Adw.PreferencesGroup({title: _('DSEE')});
            page.add(upscalingGrp);

            this._upscalingSwitchRow = new DropDownRowWidget({
                title: _('Enable DSEE enhancement'),
                options: [_('Auto'), _('Off')],
                values: [1, 0],
                initialValue: this._devInfo.getValue('dsee'),
            });

            this._upscalingSwitchRow.connect('notify::selected-item', () => {
                const val = this._upscalingSwitchRow.selected_item;
                this._devInfo.updateDevice('dsee', val);
            });
            upscalingGrp.add(this._upscalingSwitchRow);
        }

        if (this._modelData.buttonModesLeftRight) {
            this._btnTchGroup = new Adw.PreferencesGroup({title: _('Button/Touch Settings')});
            page.add(this._btnTchGroup);

            const buttonModeMap = {
                amb: [_('Ambient Sound Control'), ButtonModes.AMBIENT_SOUND_CONTROL],
                ambqa: [_('Ambient Sound Control / Quick Access'),
                    ButtonModes.AMBIENT_SOUND_CONTROL_QA],
                pb: [_('Playback Control'), ButtonModes.PLAYBACK_CONTROL],
                pbwl: [_('Playback Control'), ButtonModes.PLAYBACK_CONTROL_W_LIMITATION],
                vol: [_('Volume Control'), ButtonModes.VOLUME_CONTROL],
                na: [_('Not Assigned'), ButtonModes.NO_FUNCTION],
            };

            const options = [];
            const values = [];

            for (const key of this._modelData.buttonModesLeftRight) {
                const entry = buttonModeMap[key];
                if (!entry)
                    continue;
                const [label, value] = entry;
                options.push(label);
                values.push(value);
            }

            this._leftBtnTchDropdown = new DropDownRowWidget({
                title: _('Left Bud'),
                options,
                values,
                initialValue: this._devInfo.getValue('btn-left'),
            });

            this._leftBtnTchDropdown.connect('notify::selected-item', () => {
                const val = this._leftBtnTchDropdown.selected_item;
                this._devInfo.updateDevice('btn-left', val);
            });

            this._btnTchGroup.add(this._leftBtnTchDropdown);

            this._rightBtnTchDropdown = new DropDownRowWidget({
                title: _('Right Bud'),
                options,
                values,
                initialValue: this._devInfo.getValue('btn-right'),
            });

            this._rightBtnTchDropdown.connect('notify::selected-item', () => {
                const val = this._rightBtnTchDropdown.selected_item;
                this._devInfo.updateDevice('btn-right', val);
            });

            this._btnTchGroup.add(this._rightBtnTchDropdown);
        }


        if (this._modelData.ambientSoundControlButtonMode) {
            const ancToggleButtonGrp = new Adw.PreferencesGroup({
                title: _('ANC Button Configuration'),
            });
            page.add(ancToggleButtonGrp);

            const items = [
                {name: _('Noise Cancellation'), icon: 'bbm-anc-on-symbolic'},
                {name: _('Ambient'), icon: 'bbm-transperancy-symbolic'},
                {name: _('Off'), icon: 'bbm-anc-off-symbolic'},
            ];

            this._ancToggleButtonWidget = new CheckBoxesRowWidget({
                rowTitle: _('[NC/AMB] Button Settings'),
                rowSubtitle: _('Select the modes to toggle when the button is pressed'),
                items,
                applyBtnName: _('Apply'),
                initialValue: this._devInfo.getValue('amb-btn-mode'),
            });

            this._ancToggleButtonWidget.compact_mode = this._isCompactMode;

            this._ancToggleButtonWidget.connect('notify::toggled-value', () => {
                const val = this._ancToggleButtonWidget.toggled_value;
                this._devInfo.updateDevice('amb-btn-mode', val);
            });

            ancToggleButtonGrp.add(this._ancToggleButtonWidget);
        }

        if (this._modelData.voiceNotifications) {
            const voiceNotificationsGroup = new Adw.PreferencesGroup({
                title: _('Voice Prompt Settings'),
            });

            this._voiceNotificationsSwitchRow = new Adw.SwitchRow({
                title: _('Voice Prompt'),
                subtitle: _('Enable voice prompts for guidance and status updates'),
            });

            this._voiceNotificationsSwitchRow.active = this._devInfo.getValue('voice-noti');

            this._voiceNotificationsSwitchRow.connect('notify::active', () => {
                this._devInfo.updateDevice('voice-noti', this._voiceNotificationsSwitchRow.active);
                if (this._voiceNotificationsVolume) {
                    this._voiceNotificationsVolume.sensitive =
                        this._voiceNotificationsSwitchRow.active;
                }
            });

            voiceNotificationsGroup.add(this._voiceNotificationsSwitchRow);
            page.add(voiceNotificationsGroup);

            if (this._modelData.voiceNotificationsVolume) {
                this._voiceNotificationsVolume = new SliderRowWidget({
                    rowTitle: _('Voice Prompt Volume'),
                    rowSubtitle: _('Adjust the volume of voice prompts'),
                    marks: [
                        {mark: -2, label: _('-2')},
                        {mark: -1, label: _('-1')},
                        {mark: 0, label: _('0')},
                        {mark: 1, label: _('+1')},
                        {mark: 2, label: _('+2')},
                    ],
                    initialValue: this._devInfo.getValue('voice-vol'),
                    range: [-2, 2, 1],
                    snapOnStep: true,
                });

                this._voiceNotificationsVolume.compact_mode = this._isCompactMode;

                this._voiceNotificationsVolume.sensitive = this._voiceNotificationsSwitchRow.active;
                this._voiceNotificationsVolume.connect('notify::value', () => {
                    this._devInfo.updateDevice('voice-vol', this._voiceNotificationsVolume.value);
                });
                voiceNotificationsGroup.add(this._voiceNotificationsVolume);
            }
        }

        if (this._modelData.pauseWhenTakenOff || this._modelData.automaticPowerOffWhenTakenOff) {
            this._headsetTakenOffGroup = new Adw.PreferencesGroup({
                title: _('Headset Take Off'),
            });
            page.add(this._headsetTakenOffGroup);
        }

        if (this._modelData.pauseWhenTakenOff) {
            this._pauseWhenTakenOff = new Adw.SwitchRow({
                title: _('Pause when taken off'),
            });

            this._pauseWhenTakenOff.connect('notify::active', () => {
                this._devInfo.updateDevice('pause-takeoff', this._pauseWhenTakenOff.active);
            });

            this._pauseWhenTakenOff.active = this._devInfo.getValue('pause-takeoff');

            this._headsetTakenOffGroup.add(this._pauseWhenTakenOff);
        }

        if (this._modelData.automaticPowerOffWhenTakenOff) {
            this._autoPowerOffSwitch = new Adw.SwitchRow({
                title: _('Automatic Power Off'),
                subtitle: _('Automatically power off when not worn'),
            });

            this._autoPowerOffSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('auto-power', this._autoPowerOffSwitch.active);
                if (this._autoPowerOffDropdown)
                    this._autoPowerOffDropdown.sensitive = this._autoPowerOffSwitch.active;
            });

            this._autoPowerOffSwitch.active = this._devInfo.getValue('auto-power');

            this._headsetTakenOffGroup.add(this._autoPowerOffSwitch);

            if (this._modelData.automaticPowerOffByTime) {
                this._autoPowerOffLabels = [
                    _('After 5 minutes'),
                    _('After 30 minutes'),
                    _('After 1 hour'),
                    _('After 3 hours'),
                ];

                this._autoPowerOffValues = [
                    AutoPowerOffTime.AFTER_5_MIN,
                    AutoPowerOffTime.AFTER_30_MIN,
                    AutoPowerOffTime.AFTER_1_HOUR,
                    AutoPowerOffTime.AFTER_3_HOUR,
                ];

                this._autoPowerOffDropdown = new DropDownRowWidget({
                    title: _('Automatic Power Off Duration'),
                    options: this._autoPowerOffLabels,
                    values: this._autoPowerOffValues,
                    initialValue: this._devInfo.getValue('auto-power-time'),
                });

                this._autoPowerOffDropdown.sensitive = this._autoPowerOffSwitch.active;
                this._autoPowerOffDropdown.connect('notify::selected-item', () => {
                    const selectedVal = this._autoPowerOffDropdown.selected_item;
                    this._devInfo.updateDevice('auto-power-time', selectedVal);
                });
                this._headsetTakenOffGroup.add(this._autoPowerOffDropdown);
            }
        }

        this._addDevMgmtSetting(page);

        this._devInfoSignalId = this._devInfo.connect('update-ui', (info, feature) => {
            const value = info.getValue(feature);

            switch (feature) {
                case 'alias':
                    this.title = value;
                    break;

                case 's2c-sensitivity':
                    if (this._sensitivityDropdown)
                        this._sensitivityDropdown.selected_item = value;
                    break;

                case 's2c-duration':
                    if (this._durationDropdown)
                        this._durationDropdown.selected_item = value;
                    break;

                case 'bgm-mode':
                    if (this._bgmModeDropdown) {
                        this._bgmModeDropdown.selected_item = value;
                        this._updateMenuSensitivity();
                    }
                    break;

                case 'bgm-distance':
                    if (this._bgmDistanceDropdown)
                        this._bgmDistanceDropdown.selected_item = value;
                    break;

                case 'eq-preset':
                    if (this._eqPresetDropdown)
                        this._eqPresetDropdown.selected_item = value;
                    break;

                case 'eq-custom':
                    if (this._eq)
                        this._eq.setValues(value);
                    break;

                case 'dsee':
                    if (this._upscalingSwitchRow)
                        this._upscalingSwitchRow.selected_item = value;
                    break;

                case 'btn-left':
                    if (this._leftBtnTchDropdown)
                        this._leftBtnTchDropdown.selected_item = value;
                    break;

                case 'btn-right':
                    if (this._rightBtnTchDropdown)
                        this._rightBtnTchDropdown.selected_item = value;
                    break;

                case 'amb-btn-mode':
                    if (this._ancToggleButtonWidget)
                        this._ancToggleButtonWidget.toggled_value = value;
                    break;

                case 'voice-noti':
                    if (this._voiceNotificationsSwitchRow)
                        this._voiceNotificationsSwitchRow.active = value;
                    break;

                case 'voice-vol':
                    if (this._voiceNotificationsVolume)
                        this._voiceNotificationsVolume.value = value;
                    break;

                case 'pause-takeoff':
                    if (this._pauseWhenTakenOff)
                        this._pauseWhenTakenOff.active = value;
                    break;

                case 'auto-power':
                    if (this._autoPowerOffSwitch)
                        this._autoPowerOffSwitch.active = value;
                    break;

                case 'auto-power-time':
                    if (this._autoPowerOffDropdown)
                        this._autoPowerOffDropdown.selected_item = value;
                    break;

                case 'pairing-mode':
                    if (this._dualConnSwitch)
                        this._dualConnSwitch.pair_mode = value;
                    break;

                case 'dev-mgmt':
                    if (this._dualConnSwitch)
                        this._dualConnSwitch.updateDevices(value);
                    break;

                case 'active-dev':
                    if (this._dualConnSwitch)
                        this._dualConnSwitch.updateRouteDevice(value);
                    break;

                case 'active-fix':
                    if (this._dualConnSwitch)
                        this._dualConnSwitch.active_fixed = value;
                    break;
            }
        });

        this.connect('close-request', () => {
            this._eq?.destroy();
            this._eq = null;
            this._voiceNotificationsVolume?.destroy();
            this._voiceNotificationsVolume = null;

            if (this._devInfoSignalId)
                this._devInfo?.disconnect(this._devInfoSignalId);
            this._devInfoSignalId = null;
            this._devInfo = null;

            return false;
        });
    }

    _updateMenuSensitivity()  {
        if (!this._bgmModeDropdown || !this._bgmDistanceDropdown)
            return;

        const isBGMMode = this._bgmModeDropdown.selected_item === ListeningMode.BGM;
        this._bgmDistanceDropdown.sensitive = isBGMMode;

        const isStdMode = this._bgmModeDropdown.selected_item === ListeningMode.STANDARD;

        if (this._eqPresetDropdown)
            this._eqPresetDropdown.sensitive = isStdMode;
    }

    _addDevMgmtSetting(page) {
        if (!this._modelData.dualConnection)
            return;

        const devMgmtGroup = new Adw.PreferencesGroup({title: _('Connection Management')});
        page.add(devMgmtGroup);

        const hasRoutingIndicator = this._modelData.dualConnection?.hasRoutingIndicator ?? false;
        const hasRoutingControl = this._modelData.dualConnection?.hasRoutingControl ?? false;
        const hasActiveFix = this._modelData.dualConnection?.hasActiveFix ?? false;

        const deviceInfo = this._devInfo.getValue('dev-mgmt');

        const currentActiveRoute = hasRoutingIndicator || hasRoutingControl
            ? this._devInfo.getValue('active-dev') : '';

        const deviceManagementConfig = {
            maxConnected: this._modelData.maxConnected ?? 2,
            hasMultipointSwitch: false,
            hasPairMode: true,
            hasRoutingIndicator,
            hasRoutingControl,
            hasActiveFix,
            showMac: true,
        };

        this._dualConnSwitch = new DeviceManagementRow(this, deviceInfo,
            '', currentActiveRoute, deviceManagementConfig);

        this._dualConnSwitch.pair_mode = this._devInfo.getValue('pairing-mode');

        this._dualConnSwitch.connect('notify::pair-mode', () => {
            this._devInfo.updateDevice('pairing-mode', this._dualConnSwitch.pair_mode);
        });


        if (hasActiveFix) {
            this._dualConnSwitch.active_fixed = this._devInfo.getValue('active-fix');

            this._dualConnSwitch.connect('notify::active-fixed', () => {
                this._devInfo.updateDevice('active-fix', this._dualConnSwitch.active_fixed);
            });
        }

        this._dualConnSwitch.connect('device-action', (_row, action, id) => {
            const data = {action, id};
            this._devInfo.updateDevice('dev-mgmt-action', data);
        });

        devMgmtGroup.add(this._dualConnSwitch);
    }

    _updateCompactStatus() {
        this._ancToggleButtonWidget?.set_property('compact-mode', this._isCompactMode);
        this._voiceNotificationsVolume?.set_property('compact-mode', this._isCompactMode);
    }
});
