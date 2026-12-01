'use strict';
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

async function androidAction(data, execute = exec) {
  const adb = async args => {
    const { stdout } = await execute('adb', ['-H', 'localhost', '-P', '5037', ...args], {
      timeout: 15000, maxBuffer: 2 * 1024 * 1024, windowsHide: true,
    });
    return stdout.trim();
  };
  const list = await adb(['devices', '-l']);
  const devices = list.split(/\r?\n/).slice(1).map(line => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device' && !serial.includes(':') && !serial.includes('._tcp'))
    .map(([serial]) => serial);
  if (data.action === 'devices') return { devices };
  if (!devices.includes(data.device)) throw new Error('Select an authorized attached device from the devices action.');
  const args = ['-s', data.device];
  const xy = value => {
    if (!Number.isInteger(value) || value < 0 || value > 65535) throw new Error('Invalid screen coordinate.');
    return String(value);
  };
  switch (data.action) {
    case 'inspect': {
      const file = '/data/local/tmp/flow-ui-' + require('node:crypto').randomUUID() + '.xml';
      try {
        await adb([...args, 'shell', 'uiautomator', 'dump', file]);
        const output = await adb([...args, 'exec-out', 'cat', file]);
        if (!output.includes('<hierarchy')) throw new Error('Android returned no UI hierarchy.');
        return { action: 'inspect', device: data.device, output };
      } finally {
        await adb([...args, 'shell', 'rm', '-f', file]).catch(() => {});
      }
    }
    case 'launch':
      if (typeof data.package !== 'string' || !/^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(data.package)) throw new Error('Invalid Android package.');
      args.push('shell', 'monkey', '-p', data.package, '-c', 'android.intent.category.LAUNCHER', '1'); break;
    case 'tap': args.push('shell', 'input', 'tap', xy(data.x), xy(data.y)); break;
    case 'swipe': args.push('shell', 'input', 'swipe', xy(data.x), xy(data.y), xy(data.endX), xy(data.endY), '350'); break;
    case 'back': args.push('shell', 'input', 'keyevent', '4'); break;
    case 'text':
      if (typeof data.text !== 'string' || !/^[a-zA-Z0-9 @._+-]{1,256}$/.test(data.text)) throw new Error('Unsupported input characters.');
      args.push('shell', 'input', 'text', data.text.replace(/ /g, '%s')); break;
    default: throw new Error('Unknown Android action.');
  }
  return { device: data.device, action: data.action, output: await adb(args) };
}
module.exports = { androidAction };
