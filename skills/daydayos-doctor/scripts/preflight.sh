#!/bin/sh
# Offline inventory only. Never start a discovered tool or a version-manager shim.
set -eu
platform=unknown
arch=unknown
distro=unknown
wsl=false
if [ -x /usr/bin/uname ]; then sys=/usr/bin/uname; else sys=/bin/uname; fi
case "$("$sys" -s 2>/dev/null || :)" in
  Darwin) platform=darwin ;;
  Linux)
    platform=linux
    case "$("$sys" -r)" in *[Mm]icrosoft*|*WSL*) wsl=true ;; esac
    if [ -r /etc/os-release ]; then
      while IFS='=' read -r key value; do
        if [ "$key" = ID ]; then
          value=${value#\"}
          value=${value%\"}
          case "$value" in *[!A-Za-z0-9._-]*|'') ;; *) distro=$value ;; esac
          break
        fi
      done < /etc/os-release
    fi ;;
esac
case "$("$sys" -m 2>/dev/null || :)" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64) arch=x64 ;;
  i?86) arch=x86 ;;
  armv7*) arch=armv7 ;;
esac
developer_tools=unknown
if [ "$platform" = darwin ]; then
  if /usr/bin/xcode-select -p >/dev/null 2>&1; then developer_tools=selected
  else developer_tools=not_selected
  fi
fi
printf '{"platform":"%s","arch":"%s","distro":"%s","wsl":%s,"developerTools":"%s","tools":{' \
  "$platform" "$arch" "$distro" "$wsl" "$developer_tools"
sep=
for tool in bash curl git tar uv python3 python node npm hermes codesign brew apt-get dnf pacman apk zypper; do
  state=not_seen
  path=$(command -v "$tool" 2>/dev/null || :)
  case "$path" in
    /*) if [ -f "$path" ] && [ -x "$path" ]; then state=visible; fi ;;
  esac
  case "$developer_tools:$path" in
    not_selected:/usr/bin/git|not_selected:/usr/bin/python3) state=developer_stub ;;
  esac
  printf '%s"%s":{"state":"%s"}' "$sep" "$tool" "$state"
  sep=,
done
printf '},"hermesVerified":false}\n'
