'use strict';
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import {gettext as _} from 'gettext';

import {IconSelectorWidget} from './../../widgets/iconSelectorWidget.js';

export const ConfigureWindow = GObject.registerClass({
    GTypeName: 'BudsLink_EdifierBudsConfigureWindow',
}, class ConfigureWindow extends Adw.Window {
    constructor(devInfo, modelData) {
        super({
            default_width: 650,
            default_height: 650,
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
            hasCase: this._modelData.batteryCase,
            initialCaseIcon: this._modelData.batteryCase ? this._devInfo.getValue('case') : '',
            mac: this._devInfo.mac,
            fw: this._devInfo.getValue('fw-version'),
        });

        iconSelector.connect('notify::selected-icon', () => {
            this._devInfo.updateDevice('icon', iconSelector.selected_icon);
        });

        if (this._devInfo.hasFeature('case')) {
            iconSelector.connect('notify::selected-case-icon', () => {
                this._devInfo.updateDevice('case', iconSelector.selected_case_icon);
            });
        }

        page.add(iconSelector);

        const settingsGroup = new Adw.PreferencesGroup({title: _('Settings')});
        page.add(settingsGroup);

        if (this._devInfo.hasFeature('game-mode')) {
            this._gameModeSwitch = new Adw.SwitchRow({
                title: _('Game Mode'),
                subtitle: _('Reduces latency and enhances in-game audio'),
            });
            this._gameModeSwitch.active = this._devInfo.getValue('game-mode');
            this._gameModeSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('game-mode', this._gameModeSwitch.active);
            });
            settingsGroup.add(this._gameModeSwitch);
        }

        if (this._devInfo.hasFeature('in-ear-setting')) {
            this._inEarSwitch = new Adw.SwitchRow({
                title: _('In-Ear Detection'),
                subtitle: _('Enable features based on wearing detection'),
            });
            this._inEarSwitch.active = this._devInfo.getValue('in-ear-setting');
            this._inEarSwitch.connect('notify::active', () => {
                this._devInfo.updateDevice('in-ear-setting', this._inEarSwitch.active);
            });
            settingsGroup.add(this._inEarSwitch);
        }

        this._devInfoSignalId = this._devInfo.connect('update-ui', (info, feature) => {
            const value = info.getValue(feature);

            switch (feature) {
                case 'alias':
                    this.title = value;
                    break;

                case 'game-mode':
                    if (this._gameModeSwitch)
                        this._gameModeSwitch.active = value;

                    break;

                case 'in-ear-setting':
                    if (this._inEarSwitch)
                        this._inEarSwitch.active = value;

                    break;

                case 'wear-detection-mode':
                    if (this._wearModeDropdown)
                        this._wearModeDropdown.selected_item = value;

                    break;
            }
        });

        this.connect('close-request', () => {
            if (this._devInfoSignalId)
                this._devInfo?.disconnect(this._devInfoSignalId);
            this._devInfoSignalId = null;
            this._devInfo = null;

            return false;
        });
    }
});
