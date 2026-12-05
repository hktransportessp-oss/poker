#!/bin/bash
echo "Iniciando o Strategy Poker Club..."

if ! command -v node &> /dev/null; then
    echo "Node.js não está instalado. Instale o Node.js 22.5 ou superior e tente de novo."
    exit 1
fi

if [ ! -d "backend/node_modules" ]; then
    echo "Instalando dependências do servidor..."
    (cd backend && npm install)
fi

if [ ! -d "frontend/node_modules" ]; then
    echo "Instalando dependências do site..."
    (cd frontend && npm install)
fi

if command -v gnome-terminal &> /dev/null; then
    gnome-terminal -- bash -c "cd backend && npm start; exec bash"
    gnome-terminal -- bash -c "cd frontend && npm run dev; exec bash"
elif command -v xterm &> /dev/null; then
    xterm -e "cd backend && npm start; exec bash" &
    xterm -e "cd frontend && npm run dev; exec bash" &
elif command -v konsole &> /dev/null; then
    konsole --new-tab -e "cd backend && npm start" &
    konsole --new-tab -e "cd frontend && npm run dev" &
else
    echo "Nenhum terminal conhecido encontrado. Executando em segundo plano..."
    (cd backend && npm start) &
    (cd frontend && npm run dev) &
fi

echo "Servidores iniciados. Acesse o jogo em http://localhost:5173"
