#!/usr/bin/env bash
# شاتي — نشر آمن وقابل لإعادة التشغيل على Ubuntu (Oracle Always Free ARM64 أو x86_64).
#
# الاستخدام:
#   ./scripts/oracle-deploy.sh                 # نشر/تحديث الإعداد والتشغيل
#   DOMAIN=chat.example.com ./scripts/oracle-deploy.sh
#   ./scripts/oracle-deploy.sh status          # حالة الخدمات وفحص الصحة
#   ./scripts/oracle-deploy.sh backup          # نسخة احتياطية في backups/
#   ./scripts/oracle-deploy.sh restore <file>  # استعادة نسخة احتياطية
#   ./scripts/oracle-deploy.sh update [zip]    # تحديث من git أو من ملف zip جديد
#
# كلمة سر المالك: تُقرأ من OWNER_PASSWORD في البيئة إن وُجدت، وإلا تُطلب
# بإدخال مخفي. لا تُطبع الأسرار أبدًا، وملف .env بصلاحيات 600.
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
ENV_FILE="$ROOT/.env"
BACKUP_DIR="$ROOT/backups"
COMPOSE_PROFILES=(--profile https --profile turn)

log()  { printf '\n==> %s\n' "$*"; }
warn() { printf 'تنبيه: %s\n' "$*" >&2; }
die()  { printf 'خطأ: %s\n' "$*" >&2; exit 1; }

SUDO=()
if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null 2>&1 || die "يحتاج السكربت sudo أو التشغيل كـ root."
  SUDO=(sudo)
fi

DOCKER=(docker)
docker_cmd() {
  if docker info >/dev/null 2>&1; then
    docker "$@"
  else
    "${SUDO[@]}" docker "$@"
  fi
}
compose() { docker_cmd compose "${COMPOSE_PROFILES[@]}" "$@"; }

# ---------- قراءة/كتابة .env بأمان (قيم بلا مسافات أو اقتباس) ----------
get_env() {
  [ -f "$ENV_FILE" ] || return 0
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1
}
set_env() {
  local key="$1" value="$2" tmp
  case "$value" in
    *[!A-Za-z0-9._:/@%+=,-]*)
      die "قيمة $key فيها رموز غير مدعومة في .env (مسافة/اقتباس/#/\$). اختر قيمة أبسط." ;;
  esac
  touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
  tmp="$(mktemp)"
  grep -v "^${key}=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
}
is_placeholder() {
  case "${1:-}" in
    ""|change-this*|chat.example.com|chat-owner-key) return 0 ;;
    *) return 1 ;;
  esac
}
rand_hex() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex "${1:-32}";
  else head -c "${1:-32}" /dev/urandom | od -An -tx1 | tr -d ' \n'; echo; fi
}

detect_public_ip() {
  if [ -n "${PUBLIC_IP:-}" ]; then printf '%s' "$PUBLIC_IP"; return; fi
  local ip=""
  # خدمة بيانات Oracle داخل السيرفر نفسه أولًا (بلا خدمة خارجية).
  ip="$(curl -fsS --max-time 3 -H 'Authorization: Bearer Oracle' \
        http://169.254.169.254/opc/v2/vnics/ 2>/dev/null \
        | sed -n 's/.*"publicIp"[[:space:]]*:[[:space:]]*"\([0-9.]*\)".*/\1/p' | head -n 1)" || true
  if [ -z "$ip" ]; then
    ip="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null)" || true
  fi
  case "$ip" in
    *[!0-9.]*|"") die "تعذّر معرفة IP العام. مرّره صراحة: PUBLIC_IP=1.2.3.4 ./scripts/oracle-deploy.sh" ;;
  esac
  printf '%s' "$ip"
}

valid_domain() {
  case "$1" in
    *[!a-zA-Z0-9.-]*|.*|*.|*..*|"") return 1 ;;
    *.*) return 0 ;;
    *) return 1 ;;
  esac
}

# ---------- تثبيت Docker عند الحاجة ----------
install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    log "Docker وCompose موجودان."
  else
    [ -r /etc/os-release ] || die "نظام غير مدعوم: يحتاج Ubuntu/Debian."
    # shellcheck disable=SC1091
    . /etc/os-release
    [ "${ID:-}" = "ubuntu" ] || [ "${ID:-}" = "debian" ] || die "نظام غير مدعوم: ${ID:-?}. استخدم Ubuntu."
    log "تثبيت Docker من مستودعه الرسمي (معمارية $(dpkg --print-architecture))..."
    "${SUDO[@]}" apt-get update -y
    "${SUDO[@]}" apt-get install -y ca-certificates curl gnupg
    "${SUDO[@]}" install -m 0755 -d /etc/apt/keyrings
    curl -fsSL "https://download.docker.com/linux/${ID}/gpg" \
      | "${SUDO[@]}" gpg --batch --yes --dearmor -o /etc/apt/keyrings/docker.gpg
    "${SUDO[@]}" chmod a+r /etc/apt/keyrings/docker.gpg
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
      | "${SUDO[@]}" tee /etc/apt/sources.list.d/docker.list >/dev/null
    "${SUDO[@]}" apt-get update -y
    "${SUDO[@]}" apt-get install -y docker-ce docker-ce-cli containerd.io \
      docker-buildx-plugin docker-compose-plugin
  fi
  "${SUDO[@]}" systemctl enable --now docker >/dev/null 2>&1 || true
  if [ "$(id -u)" -ne 0 ] && ! id -nG "$USER" | grep -qw docker; then
    "${SUDO[@]}" usermod -aG docker "$USER" || true
    warn "أُضفت إلى مجموعة docker؛ تسجيل خروج ودخول جديد يفعّلها بلا sudo."
  fi
}

# ---------- جدار نظام Ubuntu (قواعد Oracle في اللوحة أيضًا — انظر README) ----------
open_port() { # proto port-or-range
  local proto="$1" port="$2"
  if command -v ufw >/dev/null 2>&1 && "${SUDO[@]}" ufw status 2>/dev/null | grep -q "Status: active"; then
    "${SUDO[@]}" ufw allow "${port}/${proto}" >/dev/null
  fi
  if command -v iptables >/dev/null 2>&1; then
    "${SUDO[@]}" iptables -C INPUT -p "$proto" --dport "$port" -j ACCEPT 2>/dev/null \
      || "${SUDO[@]}" iptables -I INPUT 1 -p "$proto" --dport "$port" -j ACCEPT
  fi
}
open_firewall() {
  log "فتح منافذ جدار النظام اللازمة فقط..."
  open_port tcp 80
  open_port tcp 443
  open_port udp 443
  open_port tcp 7881
  open_port udp 7882
  open_port tcp 3478
  open_port udp 3478
  open_port udp 49152:49252
  # حفظ القواعد بعد إعادة التشغيل إن أمكن.
  if ! command -v netfilter-persistent >/dev/null 2>&1; then
    echo "iptables-persistent iptables-persistent/autosave_v4 boolean true" | "${SUDO[@]}" debconf-set-selections || true
    echo "iptables-persistent iptables-persistent/autosave_v6 boolean true" | "${SUDO[@]}" debconf-set-selections || true
    "${SUDO[@]}" apt-get install -y iptables-persistent >/dev/null 2>&1 || true
  fi
  "${SUDO[@]}" netfilter-persistent save >/dev/null 2>&1 || true
  # مخازن UDP أكبر لوسائط WebRTC (اختياري وآمن).
  printf 'net.core.rmem_max=16777216\nnet.core.wmem_max=16777216\n' \
    | "${SUDO[@]}" tee /etc/sysctl.d/99-shati.conf >/dev/null || true
  "${SUDO[@]}" sysctl --system >/dev/null 2>&1 || true
}

# ---------- إعداد .env ----------
configure_env() {
  local public_ip domain owner_user owner_pass
  public_ip="$(detect_public_ip)"
  log "IP العام: $public_ip"

  domain="${DOMAIN:-$(get_env DOMAIN)}"
  if is_placeholder "$domain"; then
    domain="$(printf '%s' "$public_ip" | tr '.' '-').sslip.io"
    warn "لا دومين مضبوط: سيُستخدم $domain مؤقتًا لشهادة HTTPS."
    warn "هذا يعتمد على خدمة DNS خارجية؛ أضف دومينك لاحقًا: DOMAIN=chat.example.com ./scripts/oracle-deploy.sh"
  fi
  valid_domain "$domain" || die "اسم نطاق غير صالح: $domain"

  owner_user="${OWNER_USERNAME:-$(get_env OWNER_USERNAME)}"
  [ -n "$owner_user" ] || owner_user="Yons"

  owner_pass="${OWNER_PASSWORD:-$(get_env OWNER_PASSWORD)}"
  if is_placeholder "$owner_pass"; then
    if [ -t 0 ]; then
      printf 'اختر كلمة سر مالك المنصة (12 حرفًا على الأقل، بلا مسافات): '
      read -r -s owner_pass; echo
      printf 'أعد كتابتها للتأكيد: '
      local confirm; read -r -s confirm; echo
      [ "$owner_pass" = "$confirm" ] || die "كلمتا السر غير متطابقتين."
    else
      die "اضبط OWNER_PASSWORD في البيئة أو شغّل السكربت تفاعليًا لإدخالها مخفية."
    fi
  fi
  [ "${#owner_pass}" -ge 12 ] || die "كلمة سر المالك قصيرة: 12 حرفًا على الأقل."

  touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
  set_env OWNER_USERNAME "$owner_user"
  set_env OWNER_PASSWORD "$owner_pass"
  set_env DOMAIN "$domain"
  set_env PUBLIC_BASE_URL "https://$domain"
  set_env LIVEKIT_NODE_IP "$public_ip"
  [ -n "$(get_env ALLOW_REGISTRATION)" ] || set_env ALLOW_REGISTRATION 1
  [ -n "$(get_env ALLOW_GUESTS)" ] || set_env ALLOW_GUESTS 1
  [ -n "$(get_env LIVEKIT_MAX_PARTICIPANTS)" ] || set_env LIVEKIT_MAX_PARTICIPANTS 200
  if is_placeholder "$(get_env LIVEKIT_API_KEY)"; then
    set_env LIVEKIT_API_KEY "shati-$(rand_hex 8)"
  fi
  local lk_secret; lk_secret="$(get_env LIVEKIT_API_SECRET)"
  if is_placeholder "$lk_secret" || [ "${#lk_secret}" -lt 32 ]; then
    set_env LIVEKIT_API_SECRET "$(rand_hex 32)"
  fi
  [ -n "$(get_env TURN_USERNAME)" ] || set_env TURN_USERNAME chatuser
  if is_placeholder "$(get_env TURN_CREDENTIAL)"; then
    set_env TURN_CREDENTIAL "$(rand_hex 24)"
  fi
  chmod 600 "$ENV_FILE"
  mkdir -p "$ROOT/data" "$BACKUP_DIR"
  chmod 700 "$ROOT/data" "$BACKUP_DIR" 2>/dev/null || true
  log "الإعدادات جاهزة في .env (صلاحيات 600، الأسرار لا تُطبع)."
  printf 'الدومين: %s\nاسم مالك المنصة: %s\n' "$domain" "$owner_user"
}

health_check() {
  local domain; domain="$(get_env DOMAIN)"
  log "فحص الصحة المحلي..."
  local i
  for i in $(seq 1 30); do
    if curl -fsS --max-time 3 http://127.0.0.1:3000/healthz >/dev/null 2>&1; then
      echo "التطبيق يرد محليًا على /healthz"
      break
    fi
    [ "$i" = 30 ] && { compose ps || true; die "التطبيق لا يرد محليًا. راجع: docker compose logs app"; }
    sleep 2
  done
  if [ -n "$domain" ]; then
    log "فحص HTTPS على https://$domain/healthz (قد تنتظر الشهادة دقيقة)..."
    for i in $(seq 1 30); do
      if curl -fsS --max-time 5 "https://$domain/healthz" >/dev/null 2>&1; then
        echo "HTTPS يعمل: https://$domain"
        return 0
      fi
      sleep 4
    done
    warn "HTTPS لم يرد بعد. تأكد أن DNS يشير إلى IP السيرفر وأن منفذي 80/443 مفتوحان في Oracle، ثم راجع: docker compose logs caddy"
  fi
}

deploy() {
  install_docker
  configure_env
  open_firewall
  log "بناء وتشغيل الخدمات (شات + LiveKit + TURN + HTTPS)..."
  compose pull --ignore-buildable || true
  compose up -d --build
  compose ps
  health_check
  local domain; domain="$(get_env DOMAIN)"
  log "تم. افتح https://$domain وسجّل دخولك كمالك المنصة."
  echo "لا تنسَ فتح المنافذ نفسها في قواعد شبكة Oracle (Security List/NSG) كما في README."
}

backup() {
  mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
  local stamp file
  stamp="$(date +%Y%m%d-%H%M%S)"
  file="$BACKUP_DIR/shati-backup-$stamp.tar.gz"
  log "إنشاء نسخة احتياطية (فيها .env والبيانات — احفظها بمكان آمن)..."
  tar -czf "$file" .env data 2>/dev/null || tar -czf "$file" data
  chmod 600 "$file"
  # الاحتفاظ بآخر 14 نسخة فقط.
  ls -1t "$BACKUP_DIR"/shati-backup-*.tar.gz 2>/dev/null | tail -n +15 | while read -r old; do rm -f "$old"; done
  echo "النسخة: $file"
}

restore() {
  local file="${1:-}"
  [ -n "$file" ] && [ -f "$file" ] || die "الاستخدام: ./scripts/oracle-deploy.sh restore backups/shati-backup-....tar.gz"
  tar -tzf "$file" | grep -q '^data/' || die "ملف النسخة لا يحتوي مجلد data/."
  warn "الاستعادة تستبدل البيانات الحالية. ستُحفظ نسخة أمان أولًا."
  backup || true
  compose down || true
  local staging; staging="$(mktemp -d)"
  tar -xzf "$file" -C "$staging"
  rm -rf "$ROOT/data"
  cp -a "$staging/data" "$ROOT/data"
  if [ -f "$staging/.env" ]; then cp -a "$staging/.env" "$ENV_FILE"; chmod 600 "$ENV_FILE"; fi
  rm -rf "$staging"
  chmod 700 "$ROOT/data" 2>/dev/null || true
  log "استُعيدت البيانات. إعادة التشغيل..."
  deploy
}

update() {
  local zip="${1:-}"
  backup || true
  if [ -n "$zip" ]; then
    [ -f "$zip" ] || die "ملف zip غير موجود: $zip"
    command -v unzip >/dev/null 2>&1 || { "${SUDO[@]}" apt-get update -y; "${SUDO[@]}" apt-get install -y unzip; }
    local staging; staging="$(mktemp -d)"
    unzip -q "$zip" -d "$staging"
    # إن احتوى zip مجلدًا واحدًا في الجذر، ادخل إليه.
    if [ ! -f "$staging/server.js" ] && [ "$(find "$staging" -mindepth 1 -maxdepth 1 -type d | wc -l)" = 1 ]; then
      staging="$(find "$staging" -mindepth 1 -maxdepth 1 -type d)"
    fi
    [ -f "$staging/server.js" ] || die "الحزمة الجديدة لا تحتوي server.js في الجذر."
    # استبدال ملفات التطبيق مع إبقاء .env وdata وbackups.
    (cd "$staging" && tar cf - --exclude=.env --exclude=data --exclude=backups .) | (cd "$ROOT" && tar xf -)
    chmod +x "$ROOT/scripts/oracle-deploy.sh" || true
  elif [ -d "$ROOT/.git" ]; then
    git -C "$ROOT" pull --ff-only
  else
    warn "لا git ولا zip: استبدل ملفات الحزمة يدويًا مع إبقاء .env وdata/ ثم أعد التشغيل."
  fi
  deploy
}

status() {
  compose ps || true
  health_check
}

case "${1:-deploy}" in
  deploy)  deploy ;;
  help|-h|--help)
    sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' ;;
  status)  status ;;
  backup)  backup ;;
  restore) restore "${2:-}" ;;
  update)  update "${2:-}" ;;
  *) die "أمر غير معروف: $1 (deploy|status|backup|restore|update)" ;;
esac
