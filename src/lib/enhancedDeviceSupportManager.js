'use strict';
import GObject from 'gi://GObject';

import {createLogger, sanitizeDevPath} from './devices/logger.js';
import {Notifier} from './devices/notifier.js';
import {ProfileManager} from './devices/profileManager.js';
import {AirpodsDevice, isAirpods, DeviceTypeAirpods} from './devices/airpods/airpodsDevice.js';
import {
    SonyDevice, isSonyV1, isSonyV2, DeviceTypeSonyV1, DeviceTypeSonyV2
} from './devices/sony/sonyDevice.js';
import {
    GalaxyBudsDevice, isGalaxyLegacy, isGalaxyBuds, DeviceTypeGalaxyLegacy, DeviceTypeGalaxyBuds
} from './devices/galaxyBuds/galaxyBudsDevice.js';
import {
    NothingBudsDevice, isNothingBuds, DeviceTypeNothingBuds
} from './devices/nothingBuds/nothingBudsDevice.js';
import {
    GoogleBudsDevice, isGoogleBuds, DeviceTypeGoogleBuds
} from './devices/googleBuds/googleBudsDevice.js';
import {
    RedmiBudsDevice, isRedmiBuds, DeviceTypeRedmiBuds
} from './devices/redmiBuds/redmiBudsDevice.js';
import {
    SenhBudsDevice, isSenhBuds, DeviceTypeSenhBuds
} from './devices/senhBuds/senhBudsDevice.js';
import {
    BoseBudsDevice, isBoseBuds, DeviceTypeBoseBuds
} from './devices/boseBuds/boseBudsDevice.js';
import {
    EdifierBudsDevice, isEdifierBuds, DeviceTypeEdifierBuds
} from './devices/edifierBuds/edifierBudsDevice.js';
import {
    OneMoreBudsDevice, isOneMoreBuds, DeviceTypeOneMoreBuds
} from './devices/oneMoreBuds/oneMoreBudsDevice.js';
import {
    OpoBudsDevice, isOpoBuds, DeviceTypeOpoBuds
} from './devices/opoBuds/opoBudsDevice.js';
import {
    CambridgeBudsDevice, isCambridgeBuds, DeviceTypeCambridgeBuds
} from './devices/cambridgeBuds/cambridgeBudsDevice.js';
import {
    JabraBudsDevice, isJabraBuds, DeviceTypeJabraBuds
} from './devices/jabraBuds/jabraBudsDevice.js';
import {
    MontblancBudsDevice, isMontblancBuds, DeviceTypeMontblancBuds
} from './devices/montblancBuds/montblancBudsDevice.js';
import {
    SoundcoreDevice, isSoundcore, DeviceTypeSoundcore
} from './devices/soundcore/soundcoreDevice.js';
import {GfpsDevice, isGfps, DeviceTypeGfps} from './devices/gfps/gfpsDevice.js';

export const EnhancedDeviceSupportManager = GObject.registerClass({
    GTypeName: 'BudsLink_EnhancedDeviceSupportManager',
}, class EnhancedDeviceSupportManager extends GObject.Object {
    constructor(toggle) {
        super();
        this._toggle = toggle;
        this._settings = toggle.settings;
        this._extPath = toggle.extPath;
        this._deviceMap = new Map();
        this._log = createLogger('EnhancedDeviceSupportManager');
        this._notifier = new Notifier(toggle);
        this._profileManager = new ProfileManager(this._notifyCb.bind(this));
    }

    _notifyCb(type) {
        this._notifier.notifyProfileRegisteredError(type);
    }

    updateDeviceMapCb(path, dataHandler) {
        if (this._deviceMap.has(path)) {
            const deviceProps = this._deviceMap.get(path);
            deviceProps.dataHandler = dataHandler;
            this._deviceMap.set(path, deviceProps);
            this._toggle.sync();
        }
    }

    onDeviceSync(path, dev, detectionChanged = false) {
        let deviceProps = this._deviceMap.get(path);
        if (!deviceProps) {
            deviceProps = {
                connected: dev.connected,
                alias: dev.alias,
                type: null,
                dataHandler: null,
                enhancedDevice: null,
            };
            this._deviceMap.set(path, deviceProps);
        } else {
            if (deviceProps.connected && !dev.connected)
                this._destroyEnhancedDevice(path);

            deviceProps.connected = dev.connected;
            deviceProps.alias = dev.alias;
        }

        const resetType = deviceProps.type === 'incompatible' || deviceProps.type === 'gfps';

        if (detectionChanged && resetType) {
            if (deviceProps.type === DeviceTypeGfps)
                this._destroyEnhancedDevice(path);

            deviceProps.type = null;
        }

        if (!deviceProps.type) {
            /* ----- Add device variant here _______ */
            const deviceModes = [
                {
                    enabled: this._toggle.airpodsEnabled,
                    check: isAirpods,
                    type: DeviceTypeAirpods,
                },
                {
                    enabled: this._toggle.sonyEnabled,
                    check: isSonyV1,
                    type: DeviceTypeSonyV1,
                },
                {
                    enabled: this._toggle.sonyEnabled,
                    check: isSonyV2,
                    type: DeviceTypeSonyV2,
                },
                {
                    enabled: this._toggle.galaxyBudsEnabled,
                    check: isGalaxyLegacy,
                    type: DeviceTypeGalaxyLegacy,
                },
                {
                    enabled: this._toggle.galaxyBudsEnabled,
                    check: isGalaxyBuds,
                    type: DeviceTypeGalaxyBuds,
                },
                {
                    enabled: this._toggle.nothingBudsEnabled,
                    check: isNothingBuds,
                    type: DeviceTypeNothingBuds,
                },
                {
                    enabled: this._toggle.googleBudsEnabled,
                    check: isGoogleBuds,
                    type: DeviceTypeGoogleBuds,
                },
                {
                    enabled: this._toggle.redmiBudsEnabled,
                    check: isRedmiBuds,
                    type: DeviceTypeRedmiBuds,
                },
                {
                    enabled: this._toggle.senhBudsEnabled,
                    check: isSenhBuds,
                    type: DeviceTypeSenhBuds,
                },
                {
                    enabled: this._toggle.boseBudsEnabled,
                    check: isBoseBuds,
                    type: DeviceTypeBoseBuds,
                },
                {
                    enabled: this._toggle.edifierBudsEnabled,
                    check: isEdifierBuds,
                    type: DeviceTypeEdifierBuds,
                },
                {
                    enabled: this._toggle.oneMoreBudsEnabled,
                    check: isOneMoreBuds,
                    type: DeviceTypeOneMoreBuds,
                },
                {
                    enabled: this._toggle.opoBudsEnabled,
                    check: isOpoBuds,
                    type: DeviceTypeOpoBuds,
                },
                {
                    enabled: this._toggle.cambridgeBudsEnabled,
                    check: isCambridgeBuds,
                    type: DeviceTypeCambridgeBuds,
                },
                {
                    enabled: this._toggle.jabraBudsEnabled,
                    check: isJabraBuds,
                    type: DeviceTypeJabraBuds,
                },
                {
                    enabled: this._toggle.soundcoreEnabled,
                    check: isSoundcore,
                    type: DeviceTypeSoundcore,
                },
                {
                    enabled: this._toggle.montblancBudsEnabled,
                    check: isMontblancBuds,
                    type: DeviceTypeMontblancBuds,
                },
                {
                    enabled: this._toggle.gfpsEnabled,
                    check: isGfps,
                    type: DeviceTypeGfps,
                },
            ];
            /* ------------------------------------- */

            for (const mode of deviceModes) {
                if (!mode.enabled)
                    continue;

                if (mode.check(dev)) {
                    deviceProps.type = mode.type;
                    break;
                }
            }

            if (!deviceProps.type)
                deviceProps.type = 'incompatible';
        }
        return {type: deviceProps.type, dataHandler: deviceProps.dataHandler};
    }

    updateEnhancedDevicesInstance() {
        for (const [path, deviceProps] of this._deviceMap.entries()) {
            if (deviceProps.type && deviceProps.type !== 'incompatible' && deviceProps.connected &&
                    !deviceProps.enhancedDevice) {
                this._log.info(
                    `Creating enhanced device path=${sanitizeDevPath(path)} ` +
                    `type=${deviceProps.type}`
                );

                /* ----- Add device variant here _______ */
                if (deviceProps.type === DeviceTypeAirpods) {
                    deviceProps.enhancedDevice =
                        new AirpodsDevice(this._settings, path, deviceProps.alias, this._extPath,
                            this._profileManager, this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeSonyV1 ||
                        deviceProps.type === DeviceTypeSonyV2) {
                    deviceProps.enhancedDevice =
                        new SonyDevice(this._settings, path, deviceProps.alias, this._extPath,
                            this._profileManager, this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeGalaxyBuds ||
                        deviceProps.type === DeviceTypeGalaxyLegacy) {
                    deviceProps.enhancedDevice =
                        new GalaxyBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeNothingBuds) {
                    deviceProps.enhancedDevice =
                        new NothingBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeGoogleBuds) {
                    deviceProps.enhancedDevice =
                        new GoogleBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeRedmiBuds) {
                    deviceProps.enhancedDevice =
                        new RedmiBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeSenhBuds) {
                    deviceProps.enhancedDevice =
                        new SenhBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeBoseBuds) {
                    deviceProps.enhancedDevice =
                        new BoseBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeEdifierBuds) {
                    deviceProps.enhancedDevice =
                        new EdifierBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeOpoBuds) {
                    deviceProps.enhancedDevice =
                        new OpoBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeOneMoreBuds) {
                    deviceProps.enhancedDevice =
                        new OneMoreBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeCambridgeBuds) {
                    deviceProps.enhancedDevice =
                        new CambridgeBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeJabraBuds) {
                    deviceProps.enhancedDevice =
                        new JabraBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeMontblancBuds) {
                    deviceProps.enhancedDevice =
                        new MontblancBudsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeSoundcore) {
                    deviceProps.enhancedDevice =
                        new SoundcoreDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                } else if (deviceProps.type === DeviceTypeGfps) {
                    deviceProps.enhancedDevice =
                        new GfpsDevice(this._settings, path, deviceProps.alias,
                            this._extPath, this._profileManager,
                            this.updateDeviceMapCb.bind(this));
                }
                /* ------------------------------------- */
            } else if (!deviceProps.connected && deviceProps.enhancedDevice) {
                this._destroyEnhancedDevice(path);
            }
        }
    }

    _destroyEnhancedDevice(path) {
        if (!this._deviceMap.has(path))
            return;

        const deviceProps = this._deviceMap.get(path);
        deviceProps.dataHandler = null;
        deviceProps.enhancedDevice?.destroy();
        deviceProps.enhancedDevice = null;
    }

    _removedEnhancedDevice(path) {
        if (!this._deviceMap.has(path))
            return;

        this._destroyEnhancedDevice(path);
        this._deviceMap.delete(path);
    }

    destroy() {
        const paths = Array.from(this._deviceMap.keys());
        for (const path of paths)
            this._removedEnhancedDevice(path);

        this._profileManager = null;
        this._notifier?.destroy();
        this._notifier = null;
    }
});
