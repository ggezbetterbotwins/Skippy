#!/bin/sh
set -eu
exec unshare -Urn sh -ec '
  ip link set lo up
  ip address add 11.0.0.1/32 dev lo
  exec node tests/direct-isolated.cjs
'
