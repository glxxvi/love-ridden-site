@echo off
rem Builds the main site, then PINES (pines.loveridden.com) into public\pines
hugo || exit /b 1
hugo -s pines --cleanDestinationDir || exit /b 1
echo.
echo Built loveridden.com and PINES. Now commit, push and deploy.
