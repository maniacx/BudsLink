'use strict';
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {
    supportedAudioSingleIcons, supportedAudioDualIcons, supportedCaseIcons
} from '../../../lib/widgets/iconGroups.js';
import {DropDownRowWidget} from './../../widgets/dropDownRowWidget.js';
import {IconSelectorWidget} from './../../widgets/iconSelectorWidget.js';
import {RingMyBudsRow} from './../../widgets/ringMyBudsRow.js';
import {EqPreset, ClickAction} from '../../../lib/devices/oneMoreBuds/oneMoreBudsConfig.js';

export const ConfigureWindow = GObject.registerClass({
    GTypeName: 'BudsLink_OneMoreBudsConfigureWindow',
}, class ConfigureWindow extends Adw.Window {
    constructor(devInfo, modelData) {
        super({
            default_width: 650,
            default_height: 650,
            width_request: 320,
            height_request: 100,
        });

        const clickOptions = [
            _('Off'),
            _('Next Track'),
            _('Previous Track'),
            _('Volume Down'),
            _('Volume Up'),
            _('Play / Pause'),
            _('Voice Control'),
        ];

        const clickValues = [
            ClickAction.OFF,
            ClickAction.NEXT,
            ClickAction.PREV,
            ClickAction.VOL_DOWN,
            ClickAction.VOL_UP,
            ClickAction.PLAY_PAUSE,
            ClickAction.VOICE_CONTROL,
        ];

        this._devInfo = devInfo;
        this._modelData = modelData;

        this.title = this._devInfo.getValue('alias');

        const toolViewBar = new Adw.ToolbarView();
        const headerBar = new Adw.HeaderBar();
        const page = new Adw.PreferencesPage();

        toolViewBar.add_top_bar(headerBar);
        toolViewBar.set_content(page);
        this.set_content(toolViewBar);

        const iconList = this._modelData.batteryMultiple ? supportedAudioDualIcons
            : supportedAudioSingleIcons;

        let caseIconList = [];
        let initialCaseIcon = '';
        if (this._modelData.batteryCase) {
            caseIconList = supportedCaseIcons;
            initialCaseIcon = this._devInfo.getValue('case');
        }

        const iconSelector = new IconSelectorWidget({
            iconList,
            initialIcon: this._devInfo.getValue('icon'),
            caseIconList,
            initialCaseIcon,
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

        const settingsGroup = new Adw.PreferencesGroup({title: _('Settings')});
        page.add(settingsGroup);

        if (modelData.equalizer) {
            /* Sound-style presets for over-ear models (0x69/0x6A PRESET_SOUND). The
   official app builds this exact list in TestKt#custSoundData() and the
   sound-style picker is fed straight from it; HC905 is not among the models
   given their own list, so these default names apply. */

            const SonoFlowPresets = [
                _('Studio'),             // 0x00
                _('Bass Reducer'),       // 0x01
                _('Bass Boost'),       // 0x02
                _('Acoustic'),           // 0x03
                _('Classical'),          // 0x04
                _('Podcast'),            // 0x05
                _('Deep'),               // 0x06
                _('Electronic'),         // 0x07
                _('Hip Hop'),            // 0x08
                _('Lounge'),             // 0x09
                _('Pop'),                // 0x0A
                _('Vocal'),  // 0x0B
            ];

            const isPresetSound = modelData.eqPresetModel === 'presetSound';

            const options = isPresetSound
                ? SonoFlowPresets
                : [_('Music'), _('Sleep')];

            const values = options.map((_, i) =>
                isPresetSound ? i : [EqPreset.MUSIC, EqPreset.SLEEP][i]
            );

            this._eqDropdown = new DropDownRowWidget({
                title: _('Equalizer Preset'),
                subtitle: _('Change the sound signature'),
                options,
                values,
                initialValue: this._devInfo.getValue('eq-preset'),
            });

            this._eqDropdown.connect('notify::selected-item', () => {
                this._devInfo.updateDevice('eq-preset', this._eqDropdown.selected_item);
            });

            settingsGroup.add(this._eqDropdown);
        }

        if (modelData.ldac) {
            this._ldacSwitch = new Adw.SwitchRow({
                title: _('LDAC'),
                subtitle: _('High resolution codec. The earbuds reconnect when this changes'),
                active: this._devInfo.getValue('ldac-mode'),
            });

            this._ldacSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('ldac-mode', this._ldacSwitch.active);
            });

            settingsGroup.add(this._ldacSwitch);
        }

        if (modelData.dualDevice) {
            this._dualDeviceSwitch = new Adw.SwitchRow({
                title: _('Multipoint Connection'),
                subtitle: _('Allow Connections to Multiple Devices'),
                active: this._devInfo.getValue('dual-device-mode'),
            });

            this._dualDeviceSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('dual-device-mode', this._dualDeviceSwitch.active);
            });

            settingsGroup.add(this._dualDeviceSwitch);
        }

        if (modelData.findMyBuds) {
            this._ringBudsRow = new RingMyBudsRow(_, {dual: true});

            this._ringBudsRow.connect('notify::status', () => {
                this._devInfo.updateDevice('ring-state', this._ringBudsRow.status);
            });

            this._ringBudsRow.connect('notify::status-left', () => {
                this._devInfo.updateDevice('ring-state-left', this._ringBudsRow.statusLeft);
            });

            settingsGroup.add(this._ringBudsRow);
        }

        if (modelData.gestures) {
            const btnGroup = new Adw.PreferencesGroup({title: _('Button Controls')});
            page.add(btnGroup);
            this._doubleClickDropdown = new DropDownRowWidget({
                title: _('Double Tap'),
                options: clickOptions,
                values: clickValues,
                initialValue: this._devInfo.getValue('double-click'),
            });

            this._doubleClickDropdown.connect('notify::selected-item', () => {
                this._devInfo.updateDevice('double-click', this._doubleClickDropdown.selected_item);
            });

            btnGroup.add(this._doubleClickDropdown);

            this._tripleClickDropdown = new DropDownRowWidget({
                title: _('Triple Tap'),
                options: clickOptions,
                values: clickValues,
                initialValue: this._devInfo.getValue('triple-click'),
            });

            this._tripleClickDropdown.connect('notify::selected-item', () => {
                this._devInfo.updateDevice('triple-click', this._tripleClickDropdown.selected_item);
            });

            btnGroup.add(this._tripleClickDropdown);
        }

        this._devInfoSignalId = this._devInfo.connect('update-ui', (info, feature) => {
            const value = info.getValue(feature);

            switch (feature) {
                case 'alias':
                    this.title = value;
                    break;

                case 'eq-preset':
                    if (this._eqDropdown)
                        this._eqDropdown.selected_item = value;
                    break;

                case 'ldac-mode':
                    if (this._ldacSwitch)
                        this._ldacSwitch.active = value;
                    break;

                case 'dual-device-mode':
                    if (this._dualDeviceSwitch)
                        this._dualDeviceSwitch.active = value;
                    break;

                case 'double-click':
                    if (this._doubleClickDropdown)
                        this._doubleClickDropdown.selected_item = value;
                    break;

                case 'triple-click':
                    if (this._tripleClickDropdown)
                        this._tripleClickDropdown.selected_item = value;
                    break;

                case 'ring-state':
                    if (this._ringBudsRow)
                        this._ringBudsRow.status = value;
                    break;

                case 'ring-state-left':
                    if (this._ringBudsRow)
                        this._ringBudsRow.statusLeft = value;
                    break;
            }
        });

        this.connect('close-request', () => {
            this._settings = null;

            return false;
        });
    }
});
