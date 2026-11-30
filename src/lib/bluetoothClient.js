'use strict';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';

import {getBluezDeviceProxy} from '../lib/bluezDeviceProxy.js';
import {createLogger} from '../lib/devices/logger.js';

const BLUEZ = 'org.bluez';
const OBJ_MANAGER_IFACE = 'org.freedesktop.DBus.ObjectManager';
const FD_PROPS_IFACE = 'org.freedesktop.DBus.Properties';
const DEVICE_IFACE = 'org.bluez.Device1';

const DETECTION_PROPS = ['UUIDs', 'Modalias', 'Name', 'Alias'];

export const BluetoothClient = GObject.registerClass({
    Signals: {
        'devices-update': {
            param_types: [GObject.TYPE_STRING, GObject.TYPE_BOOLEAN],
        },
    },
}, class BluetoothClient extends GObject.Object {
    constructor() {
        super();

        this._log = createLogger('BluetoothClient');
        this._bus = Gio.DBus.system;
        this.devices = new Map();
    }

    async initClient() {
        try {
            const objManagerProxy = await Gio.DBusProxy.new_for_bus(
                Gio.BusType.SYSTEM,
                Gio.DBusProxyFlags.NONE,
                null,
                BLUEZ,
                '/',
                OBJ_MANAGER_IFACE,
                null
            );

            const rawManaged = await objManagerProxy.call(
                'GetManagedObjects',
                null,
                Gio.DBusCallFlags.NONE,
                -1,
                null
            );
            const managed = rawManaged.get_child_value(0).deepUnpack();

            for (const [path, ifaces] of Object.entries(managed)) {
                if (DEVICE_IFACE in ifaces) {
                    const props = ifaces[DEVICE_IFACE];
                    const paired = props?.Paired?.deepUnpack?.();

                    if (paired) {
                        this.devices.set(path, {
                            connected: props?.Connected?.deepUnpack?.(),
                            alias: props?.Alias?.deepUnpack?.(),
                            name: props?.Name?.deepUnpack?.(),
                            modalias: props?.Modalias?.deepUnpack?.(),
                            uuids: props?.UUIDs?.deepUnpack?.() ?? [],
                        });
                    }
                }
            }

            this._propsSignalId = this._bus.signal_subscribe(
                BLUEZ,
                FD_PROPS_IFACE,
                'PropertiesChanged',
                null,
                DEVICE_IFACE,
                Gio.DBusSignalFlags.NONE,
                this._onPropertiesChanged.bind(this)
            );

            this._ifaceRemovedSignalId = this._bus.signal_subscribe(
                BLUEZ,
                OBJ_MANAGER_IFACE,
                'InterfacesRemoved',
                null,
                null,
                Gio.DBusSignalFlags.NONE,
                this._onInterfacesRemoved.bind(this)
            );

            this.emit('devices-update', '', false);
        } catch (e) {
            this._log.error(e);
        }
    }

    _onInterfacesRemoved(conn, sender, path, iface, signal, params) {
        const [objPath, ifaces] = params.deepUnpack();

        if (!ifaces.includes(DEVICE_IFACE))
            return;

        this.devices.delete(objPath);
        this.emit('devices-update', objPath, false);
    }

    _onPropertiesChanged(conn, sender, path, iface, signal, params) {
        const [ifaceName, changed] = params.deepUnpack();

        if (ifaceName !== DEVICE_IFACE)
            return;

        const hasPath = this.devices.has(path);
        const bluezProxy = getBluezDeviceProxy(path);

        if (!bluezProxy)
            return;

        const paired = bluezProxy.Paired;

        if (!paired) {
            if (hasPath) {
                this.devices.delete(path);
                this.emit('devices-update', path, false);
            }
            return;
        }

        const detectionChanged = DETECTION_PROPS.some(prop => prop in changed);

        const relevantChanged = detectionChanged || 'Connected' in changed || 'Paired' in changed;

        if (!relevantChanged)
            return;

        const device = {
            connected: bluezProxy.Connected,
            alias: bluezProxy.Alias,
            name: bluezProxy.Name,
            modalias: bluezProxy.Modalias,
            uuids: bluezProxy.UUIDs ?? [],
        };

        this.devices.set(path, device);
        this.emit('devices-update', path, detectionChanged);
    }

    destroy() {
        if (this._bus) {
            if (this._propsSignalId) {
                this._bus.signal_unsubscribe(this._propsSignalId);
                this._propsSignalId = null;
            }

            if (this._ifaceRemovedSignalId) {
                this._bus.signal_unsubscribe(this._ifaceRemovedSignalId);
                this._ifaceRemovedSignalId = null;
            }
        }

        this.devices.clear();
        this._bus = null;
        this._log = null;
    }
});

