'use strict';
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {DropDownRowWidget} from './../../widgets/dropDownRowWidget.js';
import {SliderRowWidget} from './../../widgets/sliderRowWidget.js';
import {CheckBoxesRowWidget} from './../../widgets/checkBoxesRowWidget.js';
import {RadioButtonRowWidget} from './../../widgets/radioButtonRowWidget.js';
import {IconSelectorWidget} from './../../widgets/iconSelectorWidget.js';
import {RingMyBudsRow} from './../../widgets/ringMyBudsRow.js';
import {EqPresets} from '../../../lib/devices/galaxyBuds/galaxyBudsConfig.js';

export const ConfigureWindow = GObject.registerClass({
    GTypeName: 'BudsLink_GalaxyBudsConfigureWindow',
}, class ConfigureWindow extends Adw.Window {
    constructor(devInfo, modelData) {
        super({
            default_width: 650,
            default_height: 650,
            width_request: 320,
            height_request: 100,
        });

        this._devInfo = devInfo;
        this._features = modelData.features;
        this._touchOptions = modelData.touchOptions;

        this._isCompactMode = false;

        this._breakpointCompact = new Adw.Breakpoint({
            condition: Adw.BreakpointCondition.parse('max-width: 510px'),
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
        this._page = new Adw.PreferencesPage();

        toolViewBar.add_top_bar(headerBar);
        toolViewBar.set_content(this._page);
        this.set_content(toolViewBar);

        const iconSelector = new IconSelectorWidget({
            hasMultiple: true,
            initialIcon: this._devInfo.getValue('icon'),
            hasCase: this._features.caseBattery,
            initialCaseIcon: this._features.caseBattery ? this._devInfo.getValue('case') : '',
            mac: this._devInfo.mac,
            fw: this._devInfo.getValue('fw-version'),
            lSn: this._devInfo.getValue('lsn'),
            rSn: this._devInfo.getValue('rsn'),
            caseSn: this._devInfo.getValue('csn'),
        });

        iconSelector.connect('notify::selected-icon', () => {
            this._devInfo.updateDevice('icon', iconSelector.selected_icon);
        });

        if (this._features.caseBattery) {
            iconSelector.connect('notify::selected-case-icon', () => {
                this._devInfo.updateDevice('case', iconSelector.selected_case_icon);
            });
        }

        this._page.add(iconSelector);

        const inEarSettingsGroup = new Adw.PreferencesGroup({
            title: _('Playback Behavior'),
        });

        const inEarOptions =  [
            _('Default behavior'),
            _('Resume with both earbuds, Pause if any removed'),
            _('Resume with any earbud, Pause if both removed'),
        ];

        this._inEarDropdown = new RadioButtonRowWidget({
            title: _('Choose Playback Behavior for Ear Detection'),
            subtitle: _('Automatically pause or resume playback ' +
                'based on wearing detection.'),
            options: inEarOptions,
            initialValue: this._devInfo.getValue('wear-detection-mode'),
        });

        this._inEarDropdown.connect('notify::toggled-value', () => {
            this._devInfo.updateDevice('wear-detection-mode', this._inEarDropdown.toggled_value);
        });

        inEarSettingsGroup.add(this._inEarDropdown);

        this._page.add(inEarSettingsGroup);

        this._addDetectConversations();
        this._addEqPreset();
        this._addTouchLock();
        this._addTouchAdvanceControl();
        this._addAdvancedTouchLockForCalls();
        this._addLightingControl();
        this._addAmbientCustomization();
        this._addAdditionalSetting();
        this._addNCCycleCheckBox();
        this._addTouchAndHoldFnChange();

        this._devInfoSignalId = this._devInfo.connect('update-ui', (info, feature) => {
            const value = info.getValue(feature);

            switch (feature) {
                case 'alias':
                    this.title = value;
                    break;

                case 's2c-time':
                    if (this._durationDropdown)
                        this._durationDropdown.selected_item = value;
                    break;

                case 'eq-preset':
                    if (this._eqPresetDropdown)
                        this._eqPresetDropdown.selected_item = value;
                    break;

                case 'stereo-bal':
                    if (this._stereoBal)
                        this._stereoBal.value = value;
                    break;

                case 'tp-enabled':
                    if (this._touchControlLockSwitch)
                        this._touchControlLockSwitch.active = value;
                    break;

                case 'tp-adv-single':
                    if (this._touchControlSingleTapSwitch)
                        this._touchControlSingleTapSwitch.active = value;
                    break;

                case 'tp-adv-double':
                    if (this._touchControlDoubleTapSwitch)
                        this._touchControlDoubleTapSwitch.active = value;
                    break;

                case 'tp-adv-triple':
                    if (this._touchControlTripleTapSwitch)
                        this._touchControlTripleTapSwitch.active = value;
                    break;

                case 'tp-adv-hold':
                    if (this._touchControlTouchHoldSwitch)
                        this._touchControlTouchHoldSwitch.active = value;
                    break;

                case 'tp-adv-call-double':
                    if (this._touchControlDoubleCall)
                        this._touchControlDoubleCall.active = value;
                    break;

                case 'tp-adv-call-hold':
                    if (this._touchControlHoldCall)
                        this._touchControlHoldCall.active = value;
                    break;

                case 'tp-lighting':
                    if (this._lightingModeDD)
                        this._lightingModeDD.selected_item = value;
                    break;

                case 'th-left':
                    if (this._touchAndHoldLeftDD)
                        this._touchAndHoldLeftDD.selected_item = value;
                    break;

                case 'th-right':
                    if (this._touchAndHoldRightDD)
                        this._touchAndHoldRightDD.selected_item = value;
                    break;

                case 'nc-cycle-right':
                    if (this._ncCycleRight)
                        this._ncCycleRight.toggled_value = value;
                    break;

                case 'nc-cycle-left':
                    if (this._ncCycleLeft)
                        this._ncCycleLeft.toggled_value = value;
                    break;

                case 'sidetone':
                    if (this._sideToneSwitch)
                        this._sideToneSwitch.active = value;
                    break;

                case 'nc-one':
                    if (this._noiseControlsOneEarbudSwitch)
                        this._noiseControlsOneEarbudSwitch.active = value;
                    break;

                case '2tap-vol':
                    if (this._outsideDoubleTapSwitch)
                        this._outsideDoubleTapSwitch.active = value;
                    break;

                case 'amb-enable':
                    if (this._customAmbientSwitch)
                        this._customAmbientSwitch.active = value;
                    break;

                case 'amb-left':
                    if (this._ambCustomLeft)
                        this._ambCustomLeft.value = value;
                    break;

                case 'amb-right':
                    if (this._ambCustomRight)
                        this._ambCustomRight.value = value;
                    break;

                case 'amb-tone':
                    if (this._ambCustomTone)
                        this._ambCustomTone.value = value;
                    break;
            }
        });

        this.connect('close-request', () => {
            const ringState = this._devInfo?.getValue('ring-state');
            if (ringState === 'playing')
                this._devInfo.updateDevice('ring-state', 'stopped');

            this._stereoBal?.destroy();
            this._stereoBal = null;
            this._ambCustomLeft?.destroy();
            this._ambCustomLeft = null;
            this._ambCustomRight?.destroy();
            this._ambCustomRight = null;
            this._ambCustomTone?.destroy();
            this._ambCustomTone = null;

            if (this._devInfoSignalId)
                this._devInfo?.disconnect(this._devInfoSignalId);
            this._devInfoSignalId = null;
            this._devInfo = null;

            return false;
        });
    }

    _addDetectConversations() {
        if (!this._features.detectConversations)
            return;

        const voiceDetectionGrp = new Adw.PreferencesGroup({title: _('Voice detection')});
        this._page.add(voiceDetectionGrp);

        const durationOptions = [_('5 seconds'), _('10 seconds'), _('15 seconds')];
        const durationValues = [0, 1, 2];
        this._durationDropdown = new DropDownRowWidget({
            title: _('Duration'),
            options: durationOptions,
            values: durationValues,
            initialValue: this._devInfo.getValue('s2c-time'),
        });

        this._durationDropdown.connect('notify::selected-item', () => {
            const val = this._durationDropdown.selected_item;
            this._devInfo.updateDevice('s2c-time', val);
        });

        voiceDetectionGrp.add(this._durationDropdown);
    }

    _addEqPreset() {
        const eqGroup = new Adw.PreferencesGroup({title: _('Equalizer')});
        this._page.add(eqGroup);

        const eqPresets =  [
            _('Off'),
            _('Bass Boost'),
            _('Soft'),
            _('Dynamic'),
            _('Clear'),
            _('Treble Boost'),

        ];

        const eqPresetValues = [
            EqPresets.Off,
            EqPresets.BassBoost,
            EqPresets.Soft,
            EqPresets.Dynamic,
            EqPresets.Clear,
            EqPresets.TrebleBoost,
        ];

        this._eqPresetDropdown = new DropDownRowWidget({
            title: _('Equalizer Preset'),
            subtitle: _('Change the sound signature'),
            options: eqPresets,
            values: eqPresetValues,
            initialValue: EqPresets.Off,
        });

        this._eqPresetDropdown.connect('notify::selected-item', () => {
            this._devInfo.updateDevice('eq-preset', this._eqPresetDropdown.selected_item);
        });

        eqGroup.add(this._eqPresetDropdown);

        if (!this._features.stereoPan)
            return;

        this._stereoBal = new SliderRowWidget({
            rowTitle: _('Balance'),
            rowSubtitle: '',
            initialValue: 16,
            marks: [
                {mark: 0, label: _('Left')},
                {mark: 16, label: _('Center')},
                {mark: 32, label: _('Right')},
            ],
            range: [0, 32, 1],
            snapOnStep: true,
        });

        this._stereoBal.compact_mode = this._isCompactMode;

        this._stereoBal.connect('notify::value', () => {
            this._devInfo.updateDevice('stereo-bal', this._stereoBal.value);
        });


        eqGroup.add(this._stereoBal);
    }

    _addTouchLock() {
        this._touchControlGroup = new Adw.PreferencesGroup({
            title: _('Earbuds Controls'),
        });
        this._page.add(this._touchControlGroup);

        this._touchControlLockSwitch = new Adw.SwitchRow({
            title: this._features.advancedTouchIsPinch
                ? _('Media Controls (Pinch And Swipe)') : _('Enable Touch Controls '),
        });

        this._touchControlLockSwitch.active = this._devInfo.getValue('tp-enabled');

        this._touchControlGroup.add(this._touchControlLockSwitch);

        this._touchControlLockSwitch.connect('notify::active', () => {
            this._devInfo.updateDevice('tp-enabled', this._touchControlLockSwitch.active);
        });
    }

    _addTouchAdvanceControl() {
        if (!this._features.advancedTouchLock)
            return;

        if (!this._features.advancedTouchLockUseMediaControl) {
            this._touchControlSingleTapSwitch = new Adw.SwitchRow({
                title: _('Single Tap'),
            });

            this._touchControlSingleTapSwitch.active = this._devInfo.getValue('tp-adv-single');

            this._touchControlSingleTapSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('tp-adv-single',
                    this._touchControlSingleTapSwitch.active);
            });

            this._touchControlGroup.add(this._touchControlSingleTapSwitch);

            this._touchControlDoubleTapSwitch = new Adw.SwitchRow({
                title: _('Double Tap'),
            });

            this._touchControlDoubleTapSwitch.active = this._devInfo.getValue('tp-adv-double');

            this._touchControlDoubleTapSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('tp-adv-double',
                    this._touchControlDoubleTapSwitch.active);
            });

            this._touchControlGroup.add(this._touchControlDoubleTapSwitch);

            this._touchControlTripleTapSwitch = new Adw.SwitchRow({
                title: _('Triple Tap'),
            });

            this._touchControlTripleTapSwitch.active = this._devInfo.getValue('tp-adv-triple');

            this._touchControlTripleTapSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('tp-adv-triple',
                    this._touchControlTripleTapSwitch.active);
            });

            this._touchControlGroup.add(this._touchControlTripleTapSwitch);
        }

        this._touchControlTouchHoldSwitch = new Adw.SwitchRow({
            title: _('Touch and Hold'),
        });

        this._touchControlTouchHoldSwitch.active = this._devInfo.getValue('tp-adv-hold');

        this._touchControlTouchHoldSwitch.connect('notify::active', () => {
            this._devInfo.updateDevice('tp-adv-hold',
                this._touchControlTouchHoldSwitch.active);
        });

        this._touchControlGroup.add(this._touchControlTouchHoldSwitch);
    }

    _addAdvancedTouchLockForCalls() {
        if (!this._features.advancedTouchLockForCalls)
            return;

        this._touchControlDoubleCall = new Adw.SwitchRow({
            title: this._features.advancedTouchIsPinch
                ? _('Pinch to Answer Call or End Call')
                : _('Double Tap to Answer Call or End Call'),
        });

        this._touchControlDoubleCall.active = this._devInfo.getValue('tp-adv-call-double');

        this._touchControlDoubleCall.connect('notify::active', () => {
            this._devInfo.updateDevice('tp-adv-call-double',
                this._touchControlDoubleCall.active);
        });

        this._touchControlGroup.add(this._touchControlDoubleCall);

        this._touchControlHoldCall = new Adw.SwitchRow({
            title: this._features.advancedTouchIsPinch
                ? _('Pinch and Hold to Decline Call')
                : _('Touch and Hold to Decline Call'),
        });

        this._touchControlHoldCall.active = this._devInfo.getValue('tp-adv-call-hold');

        this._touchControlHoldCall.connect('notify::active', () => {
            this._devInfo.updateDevice('tp-adv-call-hold',
                this._touchControlHoldCall.active);
        });

        this._touchControlGroup.add(this._touchControlHoldCall);
    }

    _addLightingControl() {
        if (!this._features.lightingControl)
            return;

        const lightingModesOptions = ['Blinking', 'Fade in and out', 'Steady'];
        const lightingValues = [2, 3, 1];
        this._lightingModeDD = new DropDownRowWidget({
            title: 'Earbuds Lighting Controls',
            options: lightingModesOptions,
            values: lightingValues,
            initialValue: 2,
        });

        this._lightingModeDD.connect('notify::selected-item', () => {
            this._devInfo.updateDevice('tp-lighting', this._lightingModeDD.selected_item);
        });

        this._touchControlGroup.add(this._lightingModeDD);
    }

    _addTouchAndHoldFnChange() {
        const readableNames = {
            voiceAssistant: _('Voice Assistant'),
            quickAmbientSound: _('Quick Ambient Sound'),
            volume: _('Volume Control'),
            ambientSound: _('Ambient Sound'),
            spotifySpotOn: _('Spotify'),
            noiseControl: _('Noise Control'),
            anc: _('ANC'),
        };

        const options = [];
        const values = [];

        for (const [key, value] of Object.entries(this._touchOptions)) {
            if (key === 'otherL' || key === 'otherR')
                continue;

            const label = readableNames[key] ?? key;
            options.push(label);
            values.push(value);
        }

        const leftTitle = this._features.advancedTouchIsPinch
            ? _('Left Earbud Pinch and Hold Function')
            : _('Left Earbud Touch and Hold Function');

        const rightTitle = this._features.advancedTouchIsPinch
            ? _('Right Earbud Pinch and Hold Function')
            : _('Right Earbud Touch and Hold Function');

        this._touchAndHoldLeftDD = new DropDownRowWidget({
            title: leftTitle,
            options,
            values,
            initialValue: 2,
        });

        this._touchAndHoldLeftDD.connect('notify::selected-item', () => {
            this._devInfo.updateDevice('th-left', this._touchAndHoldLeftDD.selected_item);
        });

        this._touchControlGroup.add(this._touchAndHoldLeftDD);

        this._touchAndHoldRightDD = new DropDownRowWidget({
            title: rightTitle,
            options,
            values,
            initialValue: 2,
        });

        this._touchAndHoldRightDD.connect('notify::selected-item', () => {
            this._devInfo.updateDevice('th-right', this._touchAndHoldRightDD.selected_item);
        });

        this._touchControlGroup.add(this._touchAndHoldRightDD);
    }

    _addNCCycleCheckBox() {
        if (!this._features.noiseControl)
            return;

        const items = [
            {name: _('Off'), icon: 'bbm-anc-off-symbolic'},
            {name: _('Ambient'), icon: 'bbm-transperancy-symbolic'},
            {name: _('Noise Cancellation'), icon: 'bbm-anc-on-symbolic'},
        ];

        if (this._features.adaptiveNoiseControl)
            items.push({name: _('Adaptive'), icon: 'bbm-adaptive-symbolic'});

        let groupTitle = '';
        let rowTitle = '';
        let groupTitleL = '';
        let rowTitleL = '';
        const rowSubtitle = '';

        if (this._features.noiseControlModeDualSide) {
            if (this._features.advancedTouchIsPinch) {
                groupTitleL = _('Pinch and Hold Cycle for Left Earbud');
                rowTitleL = _('Pinch and hold cycles between modes (Left)');
                groupTitle = _('Pinch and Hold Cycle for Right Earbud');
                rowTitle = _('Pinch and hold cycles between modes (Right)');
            } else {
                groupTitleL = _('Touch and Hold Cycle for Left Earbud');
                rowTitleL = _('Touch and hold cycles between modes (Left)');
                groupTitle = _('Touch and Hold Cycle for Right Earbud');
                rowTitle = _('Touch and hold cycles between modes (Right)');
            }
        } else if (this._features.advancedTouchIsPinch) {
            groupTitle = _('Pinch and Hold Cycle');
            rowTitle = _('Pinch and hold cycles between modes');
        } else {
            groupTitle = _('Touch and Hold Cycle');
            rowTitle = _('Touch and hold cycles between modes');
        }

        if (this._features.noiseControlModeDualSide) {
            const ncCycleLeftGrp = new Adw.PreferencesGroup({title: groupTitleL});

            this._ncCycleLeft = new CheckBoxesRowWidget({
                rowTitle: rowTitleL,
                rowSubtitle,
                items,
                applyBtnName: _('Apply'),
                initialValue: this._devInfo.getValue('nc-cycle-left'),
                minRequired: 2,
            });

            this._ncCycleLeft.compact_mode = this._isCompactMode;

            this._ncCycleLeft.connect('notify::toggled-value', () => {
                this._devInfo.updateDevice('nc-cycle-left',
                    this._ncCycleLeft.toggled_value);
            });

            ncCycleLeftGrp.add(this._ncCycleLeft);
            this._page.add(ncCycleLeftGrp);
        }

        const ncCycleRightGrp = new Adw.PreferencesGroup({title: groupTitle});

        this._ncCycleRight = new CheckBoxesRowWidget({
            rowTitle,
            rowSubtitle,
            items,
            applyBtnName: _('Apply'),
            initialValue: this._devInfo.getValue('nc-cycle-right'),
            minRequired: 2,
        });

        this._ncCycleRight.compact_mode = this._isCompactMode;

        this._ncCycleRight.connect('notify::toggled-value', () => {
            this._devInfo.updateDevice('nc-cycle-right',
                this._ncCycleRight.toggled_value);
        });

        ncCycleRightGrp.add(this._ncCycleRight);
        this._page.add(ncCycleRightGrp);
    }

    _addAdditionalSetting() {
        const moreSettings = new Adw.PreferencesGroup({
            title: _('Additional Settings'),
        });
        this._page.add(moreSettings);

        if (this._features.ambientSidetone) {
            this._sideToneSwitch = new Adw.SwitchRow({
                title: _('Ambient Sound During Calls'),
            });

            this._sideToneSwitch.active = this._devInfo.getValue('sidetone');

            this._sideToneSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('sidetone', this._sideToneSwitch.active);
            });

            moreSettings.add(this._sideToneSwitch);
        }

        if (this._features.noiseControlsWithOneEarbud) {
            this._noiseControlsOneEarbudSwitch = new Adw.SwitchRow({
                title: _('Noise Controls With One Earbud'),
            });

            this._noiseControlsOneEarbudSwitch.active = this._devInfo.getValue('nc-one');

            this._noiseControlsOneEarbudSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('nc-one', this._noiseControlsOneEarbudSwitch.active);
            });

            moreSettings.add(this._noiseControlsOneEarbudSwitch);
        }

        if (this._features.doubleTapVolume) {
            this._outsideDoubleTapSwitch = new Adw.SwitchRow({
                title: _('Double Tap Outside Edge For Volume Controls'),
            });

            this._outsideDoubleTapSwitch.active = this._devInfo.getValue('2tap-vol');

            this._outsideDoubleTapSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('2tap-vol', this._outsideDoubleTapSwitch.active);
            });

            moreSettings.add(this._outsideDoubleTapSwitch);
        }

        this._ringBudsRow = new RingMyBudsRow();

        this._ringBudsRow.connect('notify::status', () => {
            this._devInfo.updateDevice('ring-state', this._ringBudsRow.status);
        });

        moreSettings.add(this._ringBudsRow);
    }

    _addAmbientCustomization() {
        if (!this._features.ambientCustomize)
            return;

        const ambientCustomizeGroup = new Adw.PreferencesGroup({
            title: 'Customize Ambient Sound',
        });
        this._page.add(ambientCustomizeGroup);

        this._customAmbientSwitch = new Adw.SwitchRow({title: 'Customize Ambient Sound'});

        this._customAmbientSwitch.active = this._devInfo.getValue('amb-enable');

        this._customAmbientSwitch.connect('notify::active', () => {
            this._devInfo.updateDevice('amb-enable', this._customAmbientSwitch.active);
        });

        ambientCustomizeGroup.add(this._customAmbientSwitch);

        const max = this._features.ambientCustomizeVolume;

        this._ambCustomLeft = new SliderRowWidget({
            rowTitle: _('Left Ambient Sound Volume'),
            rowSubtitle: '',
            initialValue: this._devInfo.getValue('amb-left'),
            marks: [
                {mark: 0, label: ''},
                {mark: max / 2, label: ''},
                {mark: max, label: ''},
            ],
            range: [0, max, 1],
            snapOnStep: true,
        });

        this._ambCustomLeft.compact_mode = this._isCompactMode;

        this._ambCustomLeft.connect('notify::value', () => {
            this._devInfo.updateDevice('amb-left', this._ambCustomLeft.value);
        });

        ambientCustomizeGroup.add(this._ambCustomLeft);

        this._ambCustomRight = new SliderRowWidget({
            rowTitle: _('Right Ambient Sound Volume'),
            rowSubtitle: '',
            initialValue: this._devInfo.getValue('amb-right'),
            marks: [
                {mark: 0, label: ''},
                {mark: max / 2, label: ''},
                {mark: max, label: ''},
            ],
            range: [0, max, 1],
            snapOnStep: true,
        });

        this._ambCustomRight.compact_mode = this._isCompactMode;

        this._ambCustomRight.connect('notify::value', () => {
            this._devInfo.updateDevice('amb-right', this._ambCustomRight.value);
        });

        ambientCustomizeGroup.add(this._ambCustomRight);

        this._ambCustomTone = new SliderRowWidget({
            rowTitle: _('Ambient Sound Tone'),
            rowSubtitle: '',
            initialValue: this._devInfo.getValue('amb-tone'),
            marks: [
                {mark: 0, label: ''},
                {mark: 2, label: ''},
                {mark: 4, label: ''},
            ],
            range: [0, 4, 1],
            snapOnStep: true,
        });

        this._ambCustomTone.compact_mode = this._isCompactMode;

        this._ambCustomTone.connect('notify::value', () => {
            this._devInfo.updateDevice('amb-tone', this._ambCustomTone.value);
        });

        ambientCustomizeGroup.add(this._ambCustomTone);
    }

    _updateCompactStatus() {
        this._ncCycleLeft?.set_property('compact-mode', this._isCompactMode);
        this._ncCycleRight?.set_property('compact-mode', this._isCompactMode);
        this._stereoBal?.set_property('compact-mode', this._isCompactMode);
        this._ambCustomLeft?.set_property('compact-mode', this._isCompactMode);
        this._ambCustomRight?.set_property('compact-mode', this._isCompactMode);
        this._ambCustomTone?.set_property('compact-mode', this._isCompactMode);
    }
});
