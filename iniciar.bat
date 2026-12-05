@echo off
chcp 65001 >nul
title Strategy Poker Club
echo Iniciando o Strategy Poker Club...

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo Node.js nao esta instalado. Instale o Node.js 22.5 ou superior e tente de novo.
    pause
    exit /b 1
)

if not exist "backend\node_modules" (
    echo Instalando dependencias do servidor...
    cd backend
    call npm install
    cd ..
)

if not exist "frontend\node_modules" (
    echo Instalando dependencias do site...
    cd frontend
    call npm install
    cd ..
)

echo Iniciando o servidor...
start "Strategy Poker Club - Servidor" cmd /k "cd backend && npm start"

timeout /t 2 /nobreak >nul

echo Iniciando o site...
start "Strategy Poker Club - Site" cmd /k "cd frontend && npm run dev"

echo Tudo iniciado. Aguarde alguns segundos e abra http://localhost:5173
pause
