#!/bin/sh
# Builds the main site, then PINES (pines.loveridden.com) into public/pines
set -e
hugo
hugo -s pines --cleanDestinationDir
echo "Built loveridden.com and PINES."
