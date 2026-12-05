'use strict';
import Gio from 'gi://Gio';

const BatteryInterface = `
<node>
  <interface name="org.bluez.Battery1">
    <property name="Percentage" type="y" access="read"/>
  </interface>
</node>`;
const BatteryProxy = Gio.DBusProxy.makeProxyWrapper(BatteryInterface);

export function getBluezBatteryDeviceProxy(path) {
    return  new BatteryProxy(Gio.DBus.system, 'org.bluez', path);
}
