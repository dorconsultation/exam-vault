#!/bin/bash

set -e

echo "========================================="
echo "  DOR Exam Vault - Setup Script"
echo "========================================="

# Check prerequisites
echo ""
echo "Checking prerequisites..."

command -v node >/dev/null 2>&1 || { echo "Error: Node.js is required"; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Error: Docker is required"; exit 1; }
command -v docker-compose >/dev/null 2>&1 || { echo "Error: Docker Compose is required"; exit 1; }

echo "  Node.js: $(node --version)"
echo "  Docker: $(docker --version)"
echo "  Docker Compose: $(docker-compose --version)"

# Setup environment files
echo ""
echo "Setting up environment files..."

if [ ! -f backend/.env ]; then
    cp backend/.env.example backend/.env
    echo "  Created backend/.env"
    echo "  WARNING: Edit backend/.env with your credentials before running"
else
    echo "  backend/.env already exists"
fi

if [ ! -f frontend/.env ]; then
    cp frontend/.env.example frontend/.env
    echo "  Created frontend/.env"
else
    echo "  frontend/.env already exists"
fi

if [ ! -f blockchain/.env ]; then
    cp blockchain/.env.example blockchain/.env
    echo "  Created blockchain/.env"
else
    echo "  blockchain/.env already exists"
fi

# Create log directory
echo ""
echo "Creating log directory..."
mkdir -p backend/logs

# Generate secure JWT secrets if not set
echo ""
echo "Checking JWT secrets..."
if grep -q "change-this-to-a-secure" backend/.env 2>/dev/null; then
    echo "  Generating secure JWT secrets..."
    JWT_SECRET=$(openssl rand -hex 32)
    JWT_REFRESH_SECRET=$(openssl rand -hex 32)
    sed -i.bak "s/change-this-to-a-secure-random-string-at-least-32-chars/$JWT_SECRET/" backend/.env
    sed -i.bak "s/change-this-too-make-it-different-and-long/$JWT_REFRESH_SECRET/" backend/.env
    rm -f backend/.env.bak
    echo "  JWT secrets generated"
fi

# Docker setup
echo ""
echo "Building Docker images..."
docker-compose -f docker/docker-compose.yml build

echo ""
echo "========================================="
echo "  Setup Complete!"
echo "========================================="
echo ""
echo "Next steps:"
echo "  1. Edit backend/.env with your credentials"
echo "  2. Edit blockchain/.env with your wallet key"
echo "  3. Deploy smart contract: cd blockchain && npm run deploy:amoy"
echo "  4. Update CONTRACT_ADDRESS in backend/.env"
echo "  5. Start services: docker-compose -f docker/docker-compose.yml up -d"
echo ""
echo "Access points:"
echo "  Frontend: http://localhost:3000"
echo "  Backend API: http://localhost:5000"
echo "  ML Engine: http://localhost:8000"
echo ""
