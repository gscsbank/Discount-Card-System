@echo off
title Galapitiyagama Sanasa Discount Card System
echo Starting local server at http://localhost:8085 ...
echo Keep this window open while using the system. Close it when finished.
start "" "http://localhost:8085/"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
