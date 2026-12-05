'use strict';
import Adw from 'gi://Adw';
import GObject from 'gi://GObject';

import {IconSelectorWidget} from './../../widgets/iconSelectorWidget.js';

export const ConfigureWindow = GObject.registerClass({
    GTypeName: 'BudsLink_GfpsConfigureWindow',
}, class ConfigureWindow extends Adw.Window {
    constructor(devInfo, hasMultipleBatteries) {
        super({
            default_width: 650,
            default_height: 650,
            width_request: 320,
            height_request: 100,
        });

        this.title = devInfo.getValue('alias');

        const toolViewBar = new Adw.ToolbarView();
        const headerBar = new Adw.HeaderBar();
        this._page = new Adw.PreferencesPage();

        toolViewBar.add_top_bar(headerBar);
        toolViewBar.set_content(this._page);
        this.set_content(toolViewBar);

        const iconSelector = new IconSelectorWidget({
            hasMultiple: hasMultipleBatteries,
            initialIcon: devInfo.getValue('icon'),
            hasCase: hasMultipleBatteries,
            initialCaseIcon: hasMultipleBatteries ? devInfo.getValue('case') : '',
            mac: devInfo.mac,
        });

        iconSelector.connect('notify::selected-icon', () => {
            devInfo.updateDevice('icon', iconSelector.selected_icon);
        });

        if (hasMultipleBatteries) {
            iconSelector.connect('notify::selected-case-icon', () => {
                devInfo.updateDevice('case', iconSelector.selected_case_icon);
            });
        }

        this._page.add(iconSelector);
    }
});
