'use strict';
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {IconSelectorWidget} from './../../widgets/iconSelectorWidget.js';
import {DropDownRowWidget} from './../../widgets/dropDownRowWidget.js';
import {EqualizerWidget} from './../../widgets/equalizerWidget.js';
import {ButtonAction} from '../../../lib/devices/jabraBuds/jabraBudsConfig.js';

export const ConfigureWindow = GObject.registerClass({
    GTypeName: 'BudsLink_JabraBudsConfigureWindow',
}, class ConfigureWindow extends Adw.Window {
    constructor(devInfo, modelData) {
        super({
            default_width: 650,
            default_height: 700,
            width_request: 320,
            height_request: 100,
        });

        this._devInfo = devInfo;
        this._modelData = modelData;

        this.title = this._devInfo.getValue('alias');

        const toolViewBar = new Adw.ToolbarView();
        const headerBar = new Adw.HeaderBar();
        const page = new Adw.PreferencesPage();

        toolViewBar.add_top_bar(headerBar);
        toolViewBar.set_content(page);
        this.set_content(toolViewBar);

        const iconSelector = new IconSelectorWidget({
            hasMultiple: this._modelData.batteryMultiple,
            initialIcon: this._devInfo.getValue('icon'),
            hasCase: false,
            initialCaseIcon: '',
            mac: this._devInfo.mac,
            fw: this._devInfo.getValue('fw-version'),
        });

        iconSelector.connect('notify::selected-icon', () => {
            this._devInfo.updateDevice('icon', iconSelector.selected_icon);
        });

        page.add(iconSelector);

        const soundGroup = new Adw.PreferencesGroup({title: _('Sound Settings')});
        page.add(soundGroup);

        if (this._modelData.eq) {
            this._eqPresetLabels = {
                neutral: _('Neutral'),
                speech: _('Speech'),
                bassBoost: _('Bass Boost'),
                trebleBoost: _('Treble Boost'),
                smooth: _('Smooth'),
                energize: _('Energize'),
                custom: _('Custom'),
            };

            let customEqButton = {};
            const values = [...Object.keys(this._modelData.eq.presets)];

            if (this._modelData.eq?.custom) {
                values.push('custom');

                customEqButton = {
                    hasButton: true,
                    buttonIcon: 'bbm-eq-symbolic',
                    buttonTooltip: _('Custom Equalizer'),
                    buttonVisibleFor: ['custom'],
                };
            }

            const options = values.map(v => this._eqPresetLabels[v]);
            this._eqDropdown = new DropDownRowWidget({
                title: _('Equalizer Preset'),
                subtitle: _('Change the sound signature'),
                options,
                values,
                initialValue: this._devInfo.getValue('eq-preset'),
                ...customEqButton,
            });

            soundGroup.add(this._eqDropdown);

            if (this._modelData.eq?.custom) {
                const freqLabels = {
                    60: _('60'),
                    250: _('250'),
                    1000: _('1k'),
                    4000: _('4k'),
                    7600: _('7.6k'),
                };

                const freqs = this._modelData.eq.freq.map(
                    freq => freqLabels[freq] ?? `${freq}`
                );

                const range = this._modelData.eq.range;

                const initialValues = this._devInfo.getValue('eq-custom');

                this._eq = new EqualizerWidget({
                    freqs,
                    initialValues,
                    range,
                    bandRanges: this._modelData.eq.bandRanges,
                    step: 0.1,
                    digits: 1,
                    topBarTitle: _('Frequency (Hz)'),
                    bottomBarTitle: _('Gain (dB)'),
                });

                this._eq.connect('eq-changed', (_w, arr) => {
                    this._eqDropdown.selected_item = 'custom';
                    this._devInfo.updateDevice('eq-preset', 'custom');
                    this._devInfo.updateDevice('eq-custom', arr);
                });

                this._eqDropdown.connect('button-clicked', () => {
                    this._eq.present(this);
                });
            }

            this._eqDropdown.connect('notify::selected-item', () => {
                this._devInfo.updateDevice('eq-preset', this._eqDropdown.selected_item);
            });
        }

        if (this._modelData.sidetone) {
            const callGroup = new Adw.PreferencesGroup({title: _('Calls')});
            page.add(callGroup);

            this._sidetoneRow = new Adw.SwitchRow({
                title: _('Sidetone'),
                subtitle: _('Hear your own voice during calls'),
                active: this._devInfo.getValue('sidetone'),
            });
            this._sidetoneRow.connect('notify::active', () => {
                this._devInfo.updateDevice('sidetone', this._sidetoneRow.active);
            });
            callGroup.add(this._sidetoneRow);
        }

        if (this._modelData.buttonAction) {
            const controlsGroup = new Adw.PreferencesGroup({title: _('Controls')});
            page.add(controlsGroup);

            this._buttonDropdown = new DropDownRowWidget({
                title: _('Assistant Button'),
                subtitle: _('Double press on the left earbud, needs a phone'),
                options: [_('Voice Assistant'), _('Spotify'), _('No Action')],
                values: [ButtonAction.VOICE_ASSISTANT, ButtonAction.SPOTIFY, ButtonAction.DISABLED],
                initialValue: this._devInfo.getValue('button-action'),
            });
            this._buttonDropdown.connect('notify::selected-item', () => {
                this._devInfo.updateDevice('button-action', this._buttonDropdown.selected_item);
            });
            controlsGroup.add(this._buttonDropdown);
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

                case 'eq-custom':
                    // Gains read back after a write may be older than the sliders
                    if (this._eq && !this._eq.isEditing)
                        this._eq.setValues(value);
                    break;

                case 'sidetone':
                    if (this._sidetoneRow)
                        this._sidetoneRow.active = value;
                    break;

                case 'button-action':
                    if (this._buttonDropdown)
                        this._buttonDropdown.selected_item = value;
                    break;
            }
        });

        this.connect('close-request', () => {
            if (this._devInfoSignalId)
                this._devInfo?.disconnect(this._devInfoSignalId);
            this._devInfoSignalId = null;

            this._eq?.destroy();
            this._eq = null;
            this._devInfo = null;

            return false;
        });
    }
});
