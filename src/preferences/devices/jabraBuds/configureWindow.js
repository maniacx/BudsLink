'use strict';
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {IconSelectorWidget} from './../../widgets/iconSelectorWidget.js';
import {DropDownRowWidget} from './../../widgets/dropDownRowWidget.js';
import {EqualizerWidget} from './../../widgets/equalizerWidget.js';
import {
    JabraBudsModelList, ButtonAction
} from '../../../lib/devices/jabraBuds/jabraBudsConfig.js';

const SettingsKey = 'jabra-buds-list';

export const ConfigureWindow = GObject.registerClass({
    GTypeName: 'BudsLink_JabraBudsConfigureWindow',
}, class ConfigureWindow extends Adw.Window {
    constructor(settings, mac, devicePath, parentWindow, modal = false) {
        super({
            default_width: 650,
            default_height: 700,
            width_request: 320,
            height_request: 100,
            modal,
            transient_for: parentWindow ?? null,
        });

        this._settings = settings;
        this._devicePath = devicePath;

        this._settingsItems = this._readSettingsItems();
        if (!this._settingsItems)
            return;

        this._modelData = JabraBudsModelList.find(m =>
            m.name === this._settingsItems.modelId) ?? null;

        if (!this._modelData)
            return;

        this.title = this._settingsItems.alias;

        const toolViewBar = new Adw.ToolbarView();
        const headerBar = new Adw.HeaderBar();
        const page = new Adw.PreferencesPage();

        toolViewBar.add_top_bar(headerBar);
        toolViewBar.set_content(page);
        this.set_content(toolViewBar);

        const iconSelector = new IconSelectorWidget({
            hasMultiple: this._modelData.batteryMultiple,
            initialIcon: this._settingsItems['icon'] || 'earbuds',
            hasCase: false,
            initialCaseIcon: '',
            mac,
            fw: this._settingsItems['fw-version'] || '',
        });

        iconSelector.connect('notify::selected-icon', () => {
            this._updateGsettings('icon', iconSelector.selected_icon);
        });

        page.add(iconSelector);

        const soundGroup = new Adw.PreferencesGroup({title: _('Sound Settings')});
        page.add(soundGroup);

        if ('eq-preset' in this._settingsItems) {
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
                initialValue: this._settingsItems['eq-preset'],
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

                const initialValues = this._settingsItems['eq-custom'];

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
                    this._updateGsettings('eq-custom', arr);
                });

                this._eqDropdown.connect('button-clicked', () => {
                    this._eq.present(this);
                });
            }

            this._eqDropdown.connect('notify::selected-item', () => {
                const preset = this._eqDropdown.selected_item;
                if (preset === undefined || preset === this._settingsItems['eq-preset'])
                    return;

                this._updateGsettings('eq-preset', preset);

                if (preset === 'custom')
                    return;

                const eqValues = this._modelData.eq?.presets?.[preset];
                if (eqValues && this._eq) {
                    this._updateGsettings('eq-custom', eqValues);
                    this._eq.setValues(eqValues);
                }
            });
        }

        if ('sidetone' in this._settingsItems) {
            const callGroup = new Adw.PreferencesGroup({title: _('Calls')});
            page.add(callGroup);

            this._sidetoneRow = new Adw.SwitchRow({
                title: _('Sidetone'),
                subtitle: _('Hear your own voice during calls'),
                active: this._settingsItems['sidetone'],
            });
            this._sidetoneRow.connect('notify::active', () => {
                if (this._sidetoneRow.active !== this._settingsItems['sidetone'])
                    this._updateGsettings('sidetone', this._sidetoneRow.active);
            });
            callGroup.add(this._sidetoneRow);
        }

        if ('button-action' in this._settingsItems) {
            const controlsGroup = new Adw.PreferencesGroup({title: _('Controls')});
            page.add(controlsGroup);

            this._buttonDropdown = new DropDownRowWidget({
                title: _('Assistant Button'),
                subtitle: _('Double press on the left earbud, needs a phone'),
                options: [_('Voice Assistant'), _('Spotify'), _('No Action')],
                values: [ButtonAction.VOICE_ASSISTANT, ButtonAction.SPOTIFY, ButtonAction.DISABLED],
                initialValue: this._settingsItems['button-action'],
            });
            this._buttonDropdown.connect('notify::selected-item', () => {
                const action = this._buttonDropdown.selected_item;
                if (action !== undefined && action !== this._settingsItems['button-action'])
                    this._updateGsettings('button-action', action);
            });
            controlsGroup.add(this._buttonDropdown);
        }

        const settingSignalId = this._settings.connect(`changed::${SettingsKey}`, () => {
            this._settingsItems = this._readSettingsItems();
            if (!this._settingsItems)
                return;

            this.title = this._settingsItems.alias;

            if (this._eqDropdown)
                this._eqDropdown.selected_item = this._settingsItems['eq-preset'];

            if (this._sidetoneRow)
                this._sidetoneRow.active = this._settingsItems['sidetone'];

            if (this._buttonDropdown)
                this._buttonDropdown.selected_item = this._settingsItems['button-action'];

            if (this._eq && this._settingsItems['eq-custom'])
                this._eq.setValues(this._settingsItems['eq-custom']);
        });

        this.connect('close-request', () => {
            this._eq?.destroy();
            this._eq = null;

            if (settingSignalId && this._settings)
                this._settings.disconnect(settingSignalId);

            this._settings = null;

            return false;
        });
    }

    _readSettingsItems() {
        const list = this._settings.get_strv(SettingsKey).map(JSON.parse);
        return list.find(info => info.path === this._devicePath);
    }

    _updateGsettings(key, value) {
        const pairedDevice = this._settings.get_strv(SettingsKey);
        const existingPathIndex =
                pairedDevice.findIndex(item => JSON.parse(item).path === this._devicePath);
        if (existingPathIndex !== -1) {
            const existingItem = JSON.parse(pairedDevice[existingPathIndex]);
            existingItem[key] = value;
            pairedDevice[existingPathIndex] = JSON.stringify(existingItem);
            this._settings.set_strv(SettingsKey, pairedDevice);
        }
    }
});
