#!/usr/bin/env bash
# Instala LifeBot en la laptop servidor (Linux Mint). Se corre EN EL SERVIDOR con tu usuario:
#   bash ~/LifeBot/servidor/instalar.sh
# Pide tu contraseña de Linux una vez. Se puede correr varias veces sin problema.
set -euo pipefail

USUARIO="$(id -un)"
cd "$HOME/LifeBot"

echo "→ Paquetes (python3, tmux, ufw, rsync)"
sudo apt-get update -qq
sudo apt-get install -y -qq python3 tmux ufw rsync >/dev/null

echo "→ LifeBot corre aunque nadie inicie sesión"
sudo loginctl enable-linger "$USUARIO"

echo "→ Que la laptop nunca se duerma (ni al cerrar la tapa)"
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null
sudo mkdir -p /etc/systemd/logind.conf.d
printf '[Login]\nHandleLidSwitch=ignore\nHandleLidSwitchExternalPower=ignore\nHandleLidSwitchDocked=ignore\n' \
  | sudo tee /etc/systemd/logind.conf.d/lifebot.conf >/dev/null

echo "→ Batería: cargar solo hasta 80%"
sudo cp servidor/lifebot-bateria.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now lifebot-bateria.service

echo "→ Actualizaciones automáticas de Linux Mint"
sudo mintupdate-automation upgrade enable 2>/dev/null || echo "   (no disponible, se omite)"

echo "→ Firewall: solo se entra por Tailscale"
sudo ufw allow in on tailscale0 >/dev/null
sudo ufw allow 41641/udp >/dev/null   # conexiones directas de Tailscale (más rápidas)
sudo ufw --force enable >/dev/null

echo "→ Servicio de LifeBot + respaldo diario"
mkdir -p ~/.config/systemd/user
cp servidor/lifebot.service servidor/lifebot-respaldo.service servidor/lifebot-respaldo.timer ~/.config/systemd/user/
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
systemctl --user daemon-reload
systemctl --user enable --now lifebot.service lifebot-respaldo.timer
systemctl --user restart lifebot.service

echo "→ HTTPS privado con Tailscale"
sudo tailscale set --operator="$USUARIO"   # así LifeBot se maneja sin sudo
tailscale serve --bg 8000 || echo "   ⚠️ Abre el enlace de arriba para activar HTTPS y vuelve a correr este script"

echo
echo "✅ LifeBot instalado"
systemctl --user --no-pager --lines=0 status lifebot.service | head -3
tailscale serve status 2>/dev/null | head -3 || true
