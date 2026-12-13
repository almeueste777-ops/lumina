#!/bin/bash
# Randează iconițele și ecranele de pornire cu Edge headless (profil propriu, nu atinge Edge-ul deschis).
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
T="$(cygpath -w "$(pwd)")"
OUT="$(cygpath -w "$(pwd)/../icons")"
PROF="$TEMP/lumina-edge-icons"
shot() { # mod lățime înălțime fișier
  "$EDGE" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --user-data-dir="$PROF" \
    --window-size=$2,$3 --screenshot="$OUT\\$4" "file:///${T//\\//}/render.html?m=$1" >/dev/null 2>&1
}
shot icon 1024 1024 icon-1024.png
shot icon 512 512 icon-512.png
shot icon 192 192 icon-192.png
shot icon 180 180 apple-touch-icon.png
shot mask 512 512 maskable-512.png
for s in 1320x2868 1290x2796 1206x2622 1179x2556 1284x2778 1170x2532 1125x2436 828x1792 750x1334; do
  shot splash ${s%x*} ${s#*x} splash-$s.png
done
ls -la ../icons
