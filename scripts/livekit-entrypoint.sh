#!/bin/sh
# يولّد إعدادات LiveKit من متغيرات البيئة فقط — لا أسرار في ملفات الحزمة.
set -eu
: "${LIVEKIT_API_KEY:?اضبط LIVEKIT_API_KEY في ملف .env}"
: "${LIVEKIT_API_SECRET:?اضبط LIVEKIT_API_SECRET في ملف .env}"
if [ "${#LIVEKIT_API_SECRET}" -lt 32 ]; then
  echo "LIVEKIT_API_SECRET قصير: لازم 32 حرفًا على الأقل (openssl rand -hex 32)" >&2
  exit 1
fi

CONFIG=/tmp/livekit.yaml
{
  echo "port: 7880"
  echo "bind_addresses:"
  echo "  - \"0.0.0.0\""
  echo "rtc:"
  echo "  tcp_port: 7881"
  echo "  udp_port: 7882"
  if [ -n "${LIVEKIT_NODE_IP:-}" ]; then
    # الأفضل إنتاجيًا: IP السيرفر العام صراحة، بلا اكتشاف خارجي.
    echo "  use_external_ip: false"
    echo "  node_ip: \"${LIVEKIT_NODE_IP}\""
  elif [ -n "${DOMAIN:-}" ]; then
    echo "  use_external_ip: true"
  else
    echo "  use_external_ip: false"
  fi
  if [ -n "${DOMAIN:-}" ] && [ -n "${TURN_CREDENTIAL:-}" ]; then
    # TURN/STUN على سيرفرك نفسه (coturn المرفق)، لا خدمات خارجية.
    echo "  stun_servers:"
    echo "    - \"${DOMAIN}:3478\""
    echo "  turn_servers:"
    echo "    - host: \"${DOMAIN}\""
    echo "      port: 3478"
    echo "      protocol: udp"
    echo "      username: \"${TURN_USERNAME:-chatuser}\""
    echo "      credential: \"${TURN_CREDENTIAL}\""
    echo "    - host: \"${DOMAIN}\""
    echo "      port: 3478"
    echo "      protocol: tcp"
    echo "      username: \"${TURN_USERNAME:-chatuser}\""
    echo "      credential: \"${TURN_CREDENTIAL}\""
  else
    echo "  stun_servers: []"
  fi
  echo "room:"
  echo "  empty_timeout: 300"
  echo "  departure_timeout: 20"
  echo "  max_participants: ${LIVEKIT_MAX_PARTICIPANTS:-200}"
  echo "  enable_remote_unmute: true"
  echo "keys:"
  echo "  \"${LIVEKIT_API_KEY}\": \"${LIVEKIT_API_SECRET}\""
  echo "logging:"
  echo "  level: info"
} > "$CONFIG"
chmod 600 "$CONFIG"
exec /livekit-server --config "$CONFIG"
