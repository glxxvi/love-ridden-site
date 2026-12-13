#!/bin/sh
# Builds everything: school data, the main site, then PINES (pines.loveridden.com)
set -e
node scripts/sync-edits.mjs
node scripts/sync-articles.mjs
node scripts/pines-data.mjs
hugo
hugo -s pines --cleanDestinationDir
echo "Built loveridden.com and PINES."
