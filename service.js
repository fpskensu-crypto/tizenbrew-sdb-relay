/*
 * tizenbrew-sdb-relay — StandaloneService (NodeJS) component.
 *
 * Purpose: Tizen's Developer-mode "Host PC IP" is a single-source allowlist.
 * sdbd only accepts connections whose SOURCE IP matches that one value.
 * TizenBrew needs it set to 127.0.0.1 (it talks to sdbd over loopback), which
 * locks out the dev PC (a different source IP). This relay runs ON the TV, so
 * its outbound leg to sdbd originates from 127.0.0.1 and passes the allowlist.
 *
 *   PC  --LAN-->  TV:RELAY_PORT  --loopback-->  127.0.0.1:26101 (sdbd)
 *                 [this service]   source = 127.0.0.1  -> accepted
 *
 * Result: PC connects via `sdb connect <tv-ip>:RELAY_PORT` while TizenBrew
 * keeps using 127.0.0.1 directly. Both work at once, no IP flip, no reboot.
 *
 * Privilege note: this is a transparent TCP pipe at ordinary app privilege
 * (uid 5001). It does NOT widen what sdb can do — sdb shell stays Tizen's
 * whitelist. It only fixes concurrent connectivity (install/push/launch).
 *
 * ES5 only (no const/let/arrow/template-literals) for maximum Node compat
 * across the Tizen service runtime.
 */
var net = require('net');

var RELAY_PORT = 26666;      // port the dev PC will `sdb connect` to
var SDBD_HOST  = '127.0.0.1';
var SDBD_PORT  = 26101;      // on-TV sdb daemon
var BIND_ADDR  = '0.0.0.0';  // listen on the LAN; set to a fixed IP to pin an interface

function log(msg) {
  try { console.log('[sdb-relay] ' + msg); } catch (e) {}
}

function pipePair(client) {
  var cip = (client.remoteAddress || '?');
  log('client ' + cip + ' connected -> opening upstream ' + SDBD_HOST + ':' + SDBD_PORT);

  var up = net.connect(SDBD_PORT, SDBD_HOST);
  var closed = false;

  function closeBoth(why) {
    if (closed) { return; }
    closed = true;
    log('closing pair (' + cip + '): ' + why);
    try { client.destroy(); } catch (e) {}
    try { up.destroy(); } catch (e) {}
  }

  // transparent byte pipe both ways
  client.pipe(up);
  up.pipe(client);

  client.on('error', function (e) { closeBoth('client error: ' + e.message); });
  up.on('error',     function (e) { closeBoth('upstream error: ' + e.message); });
  client.on('close', function () { closeBoth('client closed'); });
  up.on('close',     function () { closeBoth('upstream closed'); });
}

// Startup health probe: open a throwaway connection to sdbd and report whether
// it answers. Distinguishes "relay up but sdbd down/unreachable" from "relay
// could not bind". Does not speak the protocol — just TCP connect + close.
function checkUpstream() {
  var probe = net.connect(SDBD_PORT, SDBD_HOST);
  var settled = false;
  var timer = setTimeout(function () {
    if (settled) { return; }
    settled = true;
    log('HEALTH: sdbd ' + SDBD_HOST + ':' + SDBD_PORT + ' did NOT answer within 3s (timeout)');
    try { probe.destroy(); } catch (e) {}
  }, 3000);
  probe.on('connect', function () {
    if (settled) { return; }
    settled = true;
    clearTimeout(timer);
    log('HEALTH: sdbd ' + SDBD_HOST + ':' + SDBD_PORT + ' reachable (TCP connect ok)');
    try { probe.end(); } catch (e) {}
  });
  probe.on('error', function (e) {
    if (settled) { return; }
    settled = true;
    clearTimeout(timer);
    log('HEALTH: sdbd ' + SDBD_HOST + ':' + SDBD_PORT + ' NOT reachable: ' + e.message +
        ' (code ' + (e.code || '?') + ') — is Dev mode on and Host PC IP = 127.0.0.1?');
  });
}

var server = net.createServer(pipePair);

server.on('error', function (e) {
  // EADDRINUSE here usually means a previous instance is still bound,
  // or the port is taken — pick another RELAY_PORT and re-add the module.
  log('SERVER ERROR: ' + e.message + ' (code ' + (e.code || '?') + ')');
});

server.listen(RELAY_PORT, BIND_ADDR, function () {
  log('listening on ' + BIND_ADDR + ':' + RELAY_PORT + ' -> ' + SDBD_HOST + ':' + SDBD_PORT);
  log('on the dev PC run:  sdb connect <this-tv-ip>:' + RELAY_PORT);
  checkUpstream();
});
