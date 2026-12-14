// Double-click launcher for the Windows distribution. Never opens a firewall port.
const os = require('node:os');
const { spawn } = require('node:child_process');
const net = require('node:net');
const lan = process.argv.includes('--lan');
const noBrowser = process.argv.includes('--no-browser');
const privateIP = address => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(address);
const entry = Object.values(os.networkInterfaces()).flat().find(i =>
  i.family === 'IPv4' && !i.internal && privateIP(i.address));
if (lan && !entry) {
  console.error('Нет подключения к частной сети. Подключитесь к Wi-Fi или запустите PLAY.cmd.');
  process.exit(1);
}
const host = lan ? entry.address : '127.0.0.1';
const startPort = Number(process.env.PORT) || (lan ? 3055 : 3049);
function choose(port) {
  const test = net.createServer();
  test.once('error', err => {
    if (err.code === 'EADDRINUSE' && port < startPort + 10) return choose(port + 1);
    console.error(err.message); process.exitCode = 1;
  });
  test.listen(port, host, () => test.close(() => {
    process.env.PORT = String(port);
    process.env.PF_BIND = host;
    const url = 'http://' + host + ':' + port + '/';
    require('../server.js');
    console.log('Padel Fuego 6.1.14  |  '+url);
    if(lan) console.log('Для совместной игры откройте этот адрес на устройствах в той же сети.');
    console.log('Оставьте это окно открытым на время игры. Для остановки нажмите Ctrl+C.');
    if (!noBrowser && process.platform === 'win32') {
      fetch(url+'healthz').then(response=>{
        if (!response.ok) return;
        const browser = spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'});
        browser.on('error',()=>console.log('Откройте '+url));
        browser.unref();
      }).catch(()=>console.log('Откройте '+url));
    }
  }));
}
choose(startPort);
