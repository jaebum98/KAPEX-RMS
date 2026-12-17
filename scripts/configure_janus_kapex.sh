#!/usr/bin/env bash
set -euo pipefail

# 기존 Janus 설정을 백업하고 WSS와 RTP 입력을 구성합니다.
LAN_ACL_PREFIX="${1:-161.122.113.}"
STAMP="$(date +%Y%m%d_%H%M%S)"

RMS_CERT="/home/jaebum/Humanoid/Humanoid_RMS/mySSL2/server.crt"
RMS_KEY="/home/jaebum/Humanoid/Humanoid_RMS/mySSL2/server.key"

JANUS_CERT="/etc/janus/rms_server.crt"
JANUS_KEY="/etc/janus/rms_server.key"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run with sudo:"
  echo "  sudo bash $0 ${LAN_ACL_PREFIX}"
  exit 1
fi

if [[ ! -f /etc/janus/janus.transport.websockets.jcfg ]]; then
  echo "Missing /etc/janus/janus.transport.websockets.jcfg"
  exit 1
fi

if [[ ! -f /etc/janus/janus.plugin.streaming.jcfg ]]; then
  echo "Missing /etc/janus/janus.plugin.streaming.jcfg"
  exit 1
fi

if [[ ! -f "${RMS_CERT}" || ! -f "${RMS_KEY}" ]]; then
  echo "Missing RMS SSL certificate or key:"
  echo "  ${RMS_CERT}"
  echo "  ${RMS_KEY}"
  exit 1
fi

cp -a /etc/janus/janus.transport.websockets.jcfg "/etc/janus/janus.transport.websockets.jcfg.bak.${STAMP}"
cp -a /etc/janus/janus.plugin.streaming.jcfg "/etc/janus/janus.plugin.streaming.jcfg.bak.${STAMP}"

cp -a "${RMS_CERT}" "${JANUS_CERT}"
cp -a "${RMS_KEY}" "${JANUS_KEY}"
chmod 0644 "${JANUS_CERT}"
chmod 0644 "${JANUS_KEY}"

python3 - "${LAN_ACL_PREFIX}" "${JANUS_CERT}" "${JANUS_KEY}" <<'PY'
from pathlib import Path
import re
import sys

lan_acl_prefix = sys.argv[1]
janus_cert = sys.argv[2]
janus_key = sys.argv[3]

ws_path = Path("/etc/janus/janus.transport.websockets.jcfg")
ws = ws_path.read_text()

ws = re.sub(r"(^\s*)ws\s*=\s*true", r"\1ws = false", ws, flags=re.MULTILINE)

ws = re.sub(r"(^\s*)wss\s*=\s*false", r"\1wss = true", ws, flags=re.MULTILINE)
ws = re.sub(r"(^\s*)#\s*wss_port\s*=\s*8989", r"\1wss_port = 8989", ws, flags=re.MULTILINE)

ws = re.sub(r'(^\s*)cert_pem\s*=\s*".*"', rf'\1cert_pem = "{janus_cert}"', ws, flags=re.MULTILINE)
ws = re.sub(r'(^\s*)cert_key\s*=\s*".*"', rf'\1cert_key = "{janus_key}"', ws, flags=re.MULTILINE)

acl_line = f'\tws_acl = "127.,172.17.,172.31.,{lan_acl_prefix}"'
if re.search(r"^\s*#?\s*ws_acl\s*=", ws, flags=re.MULTILINE):
    ws = re.sub(r"^\s*#?\s*ws_acl\s*=.*$", acl_line, ws, flags=re.MULTILINE)
else:
    ws = ws.replace("\t#ws_logging = ", f"{acl_line}\n\t#ws_logging = ", 1)

ws_path.write_text(ws)

stream_path = Path("/etc/janus/janus.plugin.streaming.jcfg")
stream = stream_path.read_text()

kapex_block = '''kapex-camera: {
\ttype = "rtp"
\tid = 1
\tdescription = "KAPEX H.264 camera stream"
\taudio = false
\tvideo = true
\tvideoport = 5004
\tvideopt = 96
\tvideortpmap = "H264/90000"
\tsecret = "adminpwd"
}
'''

# ID 1을 사용하는 기존 mountpoint를 교체합니다.
mountpoint = re.compile(
    r"^(?P<name>[\w-]+)[ \t]*:[ \t]*\{[^\n]*\n.*?^\}[ \t]*(?:\n|$)",
    re.MULTILINE | re.DOTALL,
)
camera_id = re.compile(r"^[ \t]*id[ \t]*=[ \t]*1[ \t]*(?:;[ \t]*)?(?:[#/].*)?$", re.MULTILINE)
for block in reversed(list(mountpoint.finditer(stream))):
    if block["name"] == "kapex-camera" or camera_id.search(block[0]):
        stream = stream[:block.start()] + stream[block.end():]

stream_path.write_text(stream.rstrip() + "\n\n" + kapex_block)
PY

if command -v systemctl >/dev/null 2>&1; then
  systemctl restart janus || service janus restart
else
  service janus restart
fi

echo "Janus KAPEX configuration complete."
echo "Allowed WebSocket clients: 127.*, 172.17.* and ${LAN_ACL_PREFIX}*"
echo "Janus WSS URL: wss://<control-pc-ip>:8989"
echo "Streaming mountpoint: id=1, H264 RTP input on UDP 5004"
echo "WSS certificate copied from RMS HTTPS certificate."
