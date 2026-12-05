'use strict';
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {IconSelectorWidget} from './../../widgets/iconSelectorWidget.js';
import {EqualizerWidget} from './../../widgets/equalizerWidget.js';
import {DropDownRowWidget} from './../../widgets/dropDownRowWidget.js';
import {
    EqPreset, EqPresetBands, eqPresetForBands
} from '../../../lib/devices/googleBuds/googleBudsConfig.js';

export const ConfigureWindow = GObject.registerClass({
    GTypeName: 'BudsLink_GoogleBudsConfigureWindow',
}, class ConfigureWindow extends Adw.Window {
    constructor(devInfo) {
        super({
            default_width: 650,
            default_height: 650,
            width_request: 320,
            height_request: 100,
        });
        log(`devInfo = ${devInfo}`);

        this._devInfo = devInfo;

        this.title = this._devInfo.getValue('alias');

        const toolViewBar = new Adw.ToolbarView();
        const headerBar = new Adw.HeaderBar();
        const page = new Adw.PreferencesPage();

        toolViewBar.add_top_bar(headerBar);
        toolViewBar.set_content(page);
        this.set_content(toolViewBar);

        const iconSelector = new IconSelectorWidget({
            hasMultiple: true,
            initialIcon: this._devInfo.getValue('icon'),
            hasCase: true,
            initialCaseIcon: this._devInfo.getValue('case'),
            mac: this._devInfo.mac,
            fw: this._devInfo.getValue('fw-version'),
        });

        iconSelector.connect('notify::selected-icon', () => {
            this._devInfo.updateDevice('icon', iconSelector.selected_icon);
        });

        iconSelector.connect('notify::selected-case-icon', () => {
            this._devInfo.updateDevice('case', iconSelector.selected_case_icon);
        });

        page.add(iconSelector);

        const eqGroup = new Adw.PreferencesGroup({title: _('Equalizer')});
        page.add(eqGroup);

        this._volumeEqSwitch = new Adw.SwitchRow({
            title: _('Volume EQ'),
        });
        this._volumeEqSwitch.active = this._devInfo.getValue('volume-eq');
        this._volumeEqSwitch.connect('notify::active', () => {
            this._devInfo.updateDevice('volume-eq', this._volumeEqSwitch.active);
        });
        eqGroup.add(this._volumeEqSwitch);

        const presetLabels = {
            [EqPreset.DEFAULT]: _('Default'),
            [EqPreset.HEAVY_BASS]: _('Bass Boost'),
            [EqPreset.LIGHT_BASS]: _('Bass Reducer'),
            [EqPreset.BALANCED]: _('Balanced'),
            [EqPreset.VOCAL_BOOST]: _('Vocal Boost'),
            [EqPreset.CLARITY]: _('Clarity'),
            [EqPreset.LAST_SAVED]: _('Last Saved'),
            [EqPreset.CUSTOM]: _('Custom'),
        };
        const presetValues = [
            EqPreset.DEFAULT,
            EqPreset.HEAVY_BASS,
            EqPreset.LIGHT_BASS,
            EqPreset.BALANCED,
            EqPreset.VOCAL_BOOST,
            EqPreset.CLARITY,
            EqPreset.LAST_SAVED,
            EqPreset.CUSTOM,
        ];
        const initialPreset = this._devInfo.getValue('eq-preset') ??
            this._eqPresetForCurrentEq();

        this._eqPresetDropdown = new DropDownRowWidget({
            title: _('Equalizer Preset'),
            options: presetValues.map(preset => presetLabels[preset]),
            values: presetValues,
            initialValue: initialPreset,
            hasButton: true,
            buttonIcon: 'bbm-eq-symbolic',
            buttonTooltip: _('Custom Equalizer'),
        });

        this._eqPresetDropdown.connect('notify::selected-item', () => {
            const preset = this._eqPresetDropdown.selected_item;
            this._devInfo.updateDevice('eq-preset', preset);

            if (preset === EqPreset.CUSTOM)
                return;

            const bands = preset === EqPreset.LAST_SAVED
                ? this._devInfo.getValue('eq-last-saved') : EqPresetBands[preset];
            this._eq?.setValues(bands);
            this._devInfo.updateDevice('eq-custom', bands);
        });

        eqGroup.add(this._eqPresetDropdown);

        const eqFreqs = [
            _('Low Bass'),
            _('Bass'),
            _('Mid'),
            _('Treble'),
            _('Upper Treble'),
        ];

        this._eq = new EqualizerWidget({
            freqs: eqFreqs,
            initialValues: this._devInfo.getValue('eq-custom'),
            range: 6,
            topBarTitle: _('Band'),
            bottomBarTitle: _('Gain (dB)'),
        });

        this._eq.connect('eq-changed', (_widget, values) => {
            this._eqPresetDropdown.selected_item = EqPreset.CUSTOM;
            this._devInfo.updateDevice('eq-preset', EqPreset.CUSTOM);
            this._devInfo.updateDevice('eq-custom', values);
        });

        this._eqPresetDropdown.connect('button-clicked', () => this._eq.present(this));

        this._devInfoSignalId = this._devInfo.connect('update-ui', (info, feature) => {
            const value = info.getValue(feature);

            switch (feature) {
                case 'alias':
                    this.title = value;
                    break;

                case 'volume-eq':
                    if (this._volumeEqSwitch)
                        this._volumeEqSwitch.active = value;
                    break;

                case 'eq-preset':
                    if (this._eqPresetDropdown)
                        this._eqPresetDropdown.selected_item = value;
                    break;

                case 'eq-custom':
                    if (this._eq)
                        this._eq.setValues(value);
                    break;
            }
        });

        this.connect('close-request', () => {
            this._eq?.destroy();
            this._eq = null;

            return false;
        });
    }

    _eqPresetForCurrentEq() {
        const staticPreset = eqPresetForBands(this._devInfo.getValue('eq-custom'));
        if (staticPreset !== EqPreset.CUSTOM)
            return staticPreset;

        if (JSON.stringify(this._devInfo.getValue('eq-custom')) ===
                JSON.stringify(this._devInfo.getValue('eq-last-saved')))
            return EqPreset.LAST_SAVED;


        return EqPreset.CUSTOM;
    }
});
