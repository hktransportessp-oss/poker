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

if exist "backend\.env" goto temenv
echo Primeira vez: vamos criar a conta do administrador.
set /p ADMIN_USER=Nome de usuario do administrador (3 a 15 letras ou numeros): 
set /p ADMIN_PASS=Senha do administrador (minimo 8 caracteres, use so letras e numeros): 
> "backend\.env" echo ADMIN_USERNAME=%ADMIN_USER%
>> "backend\.env" echo ADMIN_PASSWORD=%ADMIN_PASS%
echo Conta salva em backend\.env
:temenv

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
