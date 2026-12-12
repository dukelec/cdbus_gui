#!/usr/bin/env python3
#
# Software License Agreement (MIT License)
#
# Author: Duke Fong <d@d-l.io>

"""CDBUS GUI Tool

Args:
  --help    | -h        # this help message
  --verbose | -v        # debug level: verbose
  --debug   | -d        # debug level: debug
  --local-net LOCAL_NET # default: 0
  --local-mac LOCAL_MAC # default: 0
  --http-port HTTP_PORT # default: 8910
  --api-port API_PORT   # external api, default: 8911, 0: disable
  --api-no-iap          # refuse iap through the external api
"""

import os, sys, re
import time, datetime
import copy, json5
import asyncio, aiohttp
import websockets
from time import sleep
from cd_ws import CDWebSocket, CDWebSocketNS
from web_serve import ws_ns, start_web, get_asset_ver
import cd_watch
import cfg_edit

sys.path.append(os.path.join(os.path.dirname(__file__), 'pycdnet'))

from cdnet.utils.log import *
from cdnet.utils.cd_args import CdArgs
from cdnet.dev.cdbus_serial import CDBusSerial
from cdnet.utils.serial_get_port import get_ports
from cdnet.utils.crc import modbus_crc
from cdnet.dispatch import *
from cdnet.parser import *
import cd_pcap, cd_replay # after the path to pycdnet is set, both use its pcapng writer

csa = {
    'async_loop': None,
    'dev': None,    # serial device
    'net': 0x00,    # local net
    'mac': 0x00,    # local mac
    'proxy': None,  # cdbus frame proxy socket
    'rec': None,    # pcapng recorder (cd_pcap.Recorder)
    'replay': None, # pcapng replayer (cd_replay.Replayer)
    'cfgs': [],     # config list
    'palloc': {},   # ports alloc, url_path: []
    'dbg_nl': {},   # src addr: its last dbg msg ended a line
}

args = CdArgs()
if args.get("--help", "-h") != None:
    print(__doc__)
    exit()

csa['net'] = int(args.get("--local-net", dft="0x00"), 0)
csa['mac'] = int(args.get("--local-mac", dft="0x00"), 0)
http_port = int(args.get("--http-port", dft="8910"), 0)
api_port = int(args.get("--api-port", dft="8911"), 0)
api_iap = args.get("--api-no-iap") == None

if args.get("--verbose", "-v") != None:
    logger_init(logging.VERBOSE)
elif args.get("--debug", "-d") != None:
    logger_init(logging.DEBUG)
else:
    logger_init(logging.INFO)

logging.getLogger('websockets').setLevel(logging.WARNING)
logger = logging.getLogger(f'cdgui')


# the frame as it is on the wire: the driver strips the crc on the way in and adds it on the way
# out, the recording keeps it, so a capture is the bus itself
def with_crc(frame):
    return frame + modbus_crc(frame).to_bytes(2, byteorder='little')

# what was written to the port and when, from dev.recv() so that it stays in order with the replies
def dev_tx_rec(ts_ns, frame, err):
    if err:
        csa['rec'].mark(f'tx failed: {err}', ts_ns=ts_ns) # the frame above never reached the bus
    else:
        csa['rec'].frame(with_crc(frame), outbound=True, ts_ns=ts_ns)

def dev_str(): # goes into the recording's interface description
    port = f'{csa["dev"].portstr} @ {csa["dev"].baud}' if csa['dev'] else 'no port open'
    return f'{port}, local address 80:{csa["net"]:02x}:{csa["mac"]:02x}'


# proxy to html: ('/x0:00:dev_mac', host_port) <- ('server', 'proxy'): { 'src': src, 'dat': payloads }
# ts_ns: when the packet came in, as the serial thread stamped it, or its time in the recording
# when replayed; None: now
async def proxy_rx_rpt(rx, ts_ns=None):
    src, dst, dat = rx
    logger.debug(f'rx_rpt: src: {src}, dst: {dst}, dat: {dat}')
    if dst[1] == 0x9 or src[1] == 0x1:
        now = datetime.datetime.fromtimestamp(ts_ns / 1e9) if ts_ns else datetime.datetime.now()
        time_str = now.strftime("%H:%M:%S.%f")[:-3].encode()
        # a line may come in several msgs (e.g. esp wifi log), stamp line starts only
        line_start = src[1] == 0x1 or csa['dbg_nl'].get(src[0], True)
        if dst[1] == 0x9:
            csa['dbg_nl'][src[0]] = dat.endswith(b'\n')
        # dbg and dev_info msg also send to index.html
        dat4idx = re.sub(b'\n(?!$)', b'\n' + b' ' * 25, dat) # except the end '\n'
        if line_start:
            dat4idx = time_str + b' [' + src[0].encode() + b']' + b': ' + dat4idx
        if src[1] == 0x1:
            dat4idx += b'\n'
        await csa['proxy'].sendto({'src': src, 'dat': dat4idx}, (f'/', 0x9))
        if dst[1] == 0x9:
            dat = re.sub(b'\n(?!$)', b'\n' + b' ' * 14, dat)
            if line_start:
                dat = time_str + b': ' + dat
    ret = await csa['proxy'].sendto({'src': src, 'dat': dat}, (f'/{src[0]}', dst[1]))
    if ret:
        logger.warning(f'rx_rpt err: {ret}: /{src[0]}:{dst[1]}, {dat}')

def proxy_rx():
    logger.info('start proxy_rx')
    while True:
        dev = csa['dev']    # closed and dropped by the dev service at any time
        if not dev:
            sleep(0.5)
            continue
        frame = None
        try:
            rx_ts = dev.recv(timeout=0.5, with_ts=True)
            if rx_ts:
                ts_ns, frame = rx_ts    # stamped by the serial thread as it read the frame in
                csa['rec'].frame(with_crc(frame), outbound=False, ts_ns=ts_ns) # before parsing: a frame the parser rejects is still on the bus
                if frame[3] & 0x80:
                    rx = cdnet_l1.from_frame(frame, csa['net'])
                    logger.log(logging.VERBOSE, f'proxy_rx l1: {frame}')
                else:
                    rx = cdnet_l0.from_frame(frame, csa['net'])
                    logger.log(logging.VERBOSE, f'proxy_rx l0: {frame}')
                asyncio.run_coroutine_threadsafe(proxy_rx_rpt(rx, ts_ns), csa['async_loop']).result()
        except Exception as err:
            logger.warning(f'proxy_rx: err: {err}, frame: {frame}')

def dev_check(): # called by watchdog every second
    if csa['dev'] and not csa['dev'].is_alive():
        cd_watch.report_fault('serial', f'device thread of {csa["dev"].port} is dead, please re-open the port')

# proxy to dev, ('/x0:00:dev_mac', host_port) -> ('server', 'proxy'): { 'dst': dst, 'dat': payloads }
async def cdbus_proxy_service():
    while True:
        try:
            wc_dat, wc_src = await asyncio.wait_for(csa['proxy'].recvfrom(), 0.2)
        except asyncio.TimeoutError:
            continue
        try:
            logger.debug(f'proxy_tx: {wc_dat}, src {wc_src}')
            if len(wc_src[0]) != 9:
                logger.warning(f'proxy_tx: wc_src err: {wc_src}')
                continue
            dst_mac = int(wc_dat['dst'][0].split(':')[2], 16)
            if wc_src[0][1:3] != '00':
                frame = cdnet_l1.to_frame((f'{wc_src[0][1:3]}:{csa["net"]:02x}:{csa["mac"]:02x}', wc_src[1]), \
                                           wc_dat['dst'], wc_dat['dat'], csa['mac'], dst_mac)
                logger.log(logging.VERBOSE, f'proxy_tx frame l1: {frame}')
            else:
                frame = cdnet_l0.to_frame((f'{wc_src[0][1:3]}:{csa["net"]:02x}:{csa["mac"]:02x}', wc_src[1]), \
                                           wc_dat['dst'], wc_dat['dat'])
                logger.log(logging.VERBOSE, f'proxy_tx frame l0: {frame}')
            dev = csa['dev']
            if dev:
                dev.send(frame) # recorded by dev_tx_rec()
        except Exception as err:
            logger.warning(f'proxy_tx: fmt err: {err}')


async def dev_handle(sock, dat, src):
    if dat['action'] == 'get':
        ports = get_ports()
        if csa['dev']:
            online_st = 1 if csa['dev'].online else 2
            if not csa['dev'].is_alive():
                online_st = 3 # device thread dead
            await sock.sendto({'ports': ports, 'port': csa['dev'].portstr, 'baud': csa['dev'].baud, 'online': online_st,
                               'net': csa['net'], 'mac': csa['mac']}, src)
        else:
            await sock.sendto({'ports': ports, 'port': None, 'baud': None, 'online': 0, 'net': csa['net'], 'mac': csa['mac']}, src)
    
    elif dat['action'] == 'open':
        if csa['dev']:
            await sock.sendto('err: dev: already opened, close it first to apply new settings', src)
        else:
            cd_watch.clear_fault('serial')
            csa['dev'] = CDBusSerial(dat['port'], baud=dat['baud'], on_tx=dev_tx_rec)
            await sock.sendto('successed', src)
    
    elif dat['action'] == 'close' and csa['dev']:
        logger.info('stop dev')
        # stop() joins the port thread, up to half a second while it is retrying an unplugged
        # port: not on the event loop, or every page would hang for that long
        dev, csa['dev'] = csa['dev'], None
        await asyncio.get_running_loop().run_in_executor(None, dev.stop)
        logger.info('stop finished')
        await sock.sendto('successed', src)
    
    else:
        await sock.sendto('err: dev: unknown cmd', src)

async def dev_service(): # cdbus tty setup
    sock = CDWebSocket(ws_ns, 'dev')
    while True:
        dat, src = await sock.recvfrom()
        logger.debug(f'dev ser: {dat}')
        try:
            await dev_handle(sock, dat, src)
        except Exception as err: # one bad request must not take the service down with it
            logger.warning(f'dev ser: {dat}: {err}')
            await sock.sendto(f'err: dev: {err}', src)


async def cfgs_service(): # read configs
    for cfg in os.listdir('configs'):
        if cfg.endswith(cfg_edit.EXTS):
            csa['cfgs'].append(cfg)
    
    sock = CDWebSocket(ws_ns, 'cfgs')
    while True:
        dat, src = await sock.recvfrom()
        logger.debug(f'cfgs ser: {dat}')
        
        if dat['action'] == 'get_cfgs':
            await sock.sendto(csa['cfgs'], src)
        
        elif dat['action'] == 'get_cfg':
            try:
                with open(cfg_edit.cfg_path('configs', dat['cfg'], write=False), encoding='utf-8') as c_file:
                    c = json5.load(c_file)
            except (OSError, ValueError) as err:
                logger.warning(f'cfgs: get_cfg {dat.get("cfg")}: {err}')
                c = f'err: {err}'
            await sock.sendto(c, src)
        
        elif dat['action'] == 'set_cfg':
            # write the values edited on the web page back into the json5 file
            try:
                done = cfg_edit.update_cfg('configs', dat['cfg'], dat['vals'])
                logger.info(f'cfgs: {dat["cfg"]}: updated {done}')
                await sock.sendto('successed', src)
            except Exception as err:
                logger.warning(f'cfgs: set_cfg {dat.get("cfg")}: {err}')
                await sock.sendto(f'err: {err}', src)
        
        else:
            await sock.sendto('err: cfgs: unknown cmd', src)


async def port_handle(sock, dat, src):
    path = src[0]
    if path not in csa['palloc']:
        csa['palloc'][path] = []
    
    if dat['action'] == 'clr_all':
        logger.debug(f'port clr_all')
        csa['palloc'][path] = []
        await sock.sendto('successed', src)
    
    elif dat['action'] == 'get_port':
        if dat['port']:
            if dat['port'] not in csa['palloc'][path]:
                csa['palloc'][path].append(dat['port'])
                logger.debug(f'port alloc {dat["port"]}')
                await sock.sendto(dat['port'], src)
            else:
                logger.error(f'port alloc error')
                await sock.sendto(-1, src)
        else:
            p = -1
            for i in range(0x40, 0x80):
                if i not in csa['palloc'][path]:
                    p = i
                    csa['palloc'][path].append(p)
                    break
            logger.debug(f'port alloc: {p}')
            await sock.sendto(p, src)
    
    else:
        await sock.sendto('err: port: unknown cmd', src)

async def port_service(): # alloc ports
    sock = CDWebSocket(ws_ns, 'port')
    while True:
        dat, src = await sock.recvfrom()
        logger.debug(f'port ser: {dat}, path: {src[0]}')
        try:
            await port_handle(sock, dat, src)
        except Exception as err: # one bad request must not take the service down with it
            logger.warning(f'port ser: {dat}: {err}')
            await sock.sendto(f'err: port: {err}', src)


async def open_brower():
    proc = await asyncio.create_subprocess_shell(f'/opt/google/chrome/chrome --app=http://localhost:{http_port}')
    await proc.communicate()
    #proc = await asyncio.create_subprocess_shell(f'chromium --app=http://localhost:{http_port}')
    #await proc.communicate()
    logger.info('open brower done.')


if __name__ == "__main__":
    csa['async_loop'] = asyncio.new_event_loop()
    asyncio.set_event_loop(csa['async_loop'])
    csa['proxy'] = CDWebSocket(ws_ns, 'proxy')
    csa['rec'] = cd_pcap.Recorder(app=f'cdbus_gui {get_asset_ver()}')
    csa['replay'] = cd_replay.Replayer(csa, ws_ns, proxy_rx_rpt)
    cd_watch.init(csa['async_loop'])
    cd_watch.start_thread(proxy_rx, 'proxy_rx')
    cd_watch.create_task(start_web(port=http_port), 'web_server', fatal=True)
    cd_watch.create_task(cfgs_service(), 'cfgs_service')
    cd_watch.create_task(dev_service(), 'dev_service')
    cd_watch.create_task(port_service(), 'port_service')
    cd_watch.create_task(cd_pcap.rec_service(csa['rec'], ws_ns, dev_str), 'rec_service')
    cd_watch.create_task(cd_replay.replay_service(csa['replay'], ws_ns), 'replay_service')
    cd_watch.create_task(cdbus_proxy_service(), 'proxy_tx')
    cd_watch.create_task(cd_watch.watch_service(dev_check), 'watch_service')
    
    from plugins.iap import iap_init
    iap_init(csa)
    
    if api_port:
        from api_serve import api_init
        api_init(csa, port=api_port, allow_iap=api_iap)
    
    #csa['async_loop'].create_task(open_brower())
    logger.info(f'Please open url: http://localhost:{http_port} , web {get_asset_ver()}')
    csa['async_loop'].run_forever()
    sys.exit(cd_watch.exit_code)

