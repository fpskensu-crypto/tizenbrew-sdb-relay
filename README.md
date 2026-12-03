# tizenbrew-sdb-relay

A TizenBrew `app` module whose background NodeJS service forwards LAN `sdb`
connections to the TV's loopback sdb daemon.

## Why

Tizen Developer mode's **Host PC IP** is a single-source allowlist: sdbd only
accepts connections whose source IP matches that one value. TizenBrew needs it
set to `127.0.0.1` (it drives sdbd over loopback), which locks your dev PC out.
This relay runs *on the TV*, so its connection to sdbd comes from `127.0.0.1`
and passes the allowlist — letting the PC connect at the same time.

```
PC  --LAN-->  TV:26666  --loopback-->  127.0.0.1:26101 (sdbd)
              [service.js]  source = 127.0.0.1  -> accepted
```

## Use

1. Set the TV's Host PC IP to `127.0.0.1` (TizenBrew's normal running state).
2. Add this module in TizenBrew (by `user/repo` or npm name).
3. On the PC: `sdb connect <tv-ip>:26666`

Keep TizenBrew open — the service dies when the module is unloaded.

## Scope / limits

Transparent TCP pipe at ordinary app privilege (uid 5001). It fixes concurrent
connectivity only. It does **not** change what sdb can do — `sdb shell` remains
Tizen's whitelist. No escalation.

Change `RELAY_PORT` in `service.js` if `26666` is taken.
