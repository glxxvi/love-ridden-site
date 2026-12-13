@echo off
rem Builds everything: school data, the main site, then PINES (pines.loveridden.com)
node scripts\pines-data.mjs || exit /b 1
hugo || exit /b 1
hugo -s pines --cleanDestinationDir || exit /b 1
echo.
echo Built loveridden.com and PINES. Now commit, push and deploy.
