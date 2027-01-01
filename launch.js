const { spawn } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');

async function main() {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
  const origin = 'http://127.0.0.1:' + port;
  async function ready() {
    let response;
    try {
      response = await fetch(origin+'/health', { redirect:'manual', signal:AbortSignal.timeout(1200) });
    } catch (error) {
      if (error.cause?.code === 'ECONNREFUSED') return false;
      throw Error('Cannot check the room server on port '+port);
    }
    const data = await response.json().catch(()=>null);
    if (data?.app !== 'CyberKTV' || !data.ready) throw Error('Port '+port+' is occupied. Close the other app or set PORT.');
    return true;
  }
  let started;
  if (!await ready()) {
    console.log('Starting CyberKTV. Keep this window open. Press Ctrl+C to stop.');
    const server = started = spawn(process.execPath,[require.resolve('./server')],{stdio:'inherit',windowsHide:true});
    for (let i=0; i<75; i++) {
      await wait(200);
      if (server.exitCode !== null || server.signalCode) throw Error('Server stopped. Check the message above.');
      if (await ready()) break;
      if (i===74) {
        server.kill();
        throw Error('Server did not become ready.');
      }
    }
  } else console.log('CyberKTV is already running.');
  const url = 'http://localhost:'+port+'/tv.html';
  console.log(url);
  if (process.env.CYBERKTV_NO_BROWSER !== '1') {
    const browser = spawn('explorer.exe',[url],{stdio:'ignore',windowsHide:true});
    browser.on('error',()=>console.error('Open the address above in your browser.'));
    browser.unref();
  }
  return started;
}
module.exports = {main};
if (require.main === module) main().catch(err=>{console.error(err.message);process.exitCode=1;});
