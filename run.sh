#!/usr/bin/env bash
# EmCab: one command to set up (first run) and start the whole app.
#   ./run.sh
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

# ---------- dependencies ----------
[ -d backend/node_modules ] || (echo "Installing backend packages…" && npm --prefix backend install --silent)
[ -d frontend/node_modules ] || (echo "Installing frontend packages…" && npm --prefix frontend install --silent)
[ -f frontend/.env ] || cp frontend/.env.example frontend/.env

# ---------- MySQL running? ----------
if ! mysqladmin ping -h 127.0.0.1 --silent 2>/dev/null; then
  echo "Starting MySQL…"
  brew services start mysql >/dev/null
  for i in $(seq 1 20); do mysqladmin ping -h 127.0.0.1 --silent 2>/dev/null && break; sleep 1; done
fi

# ---------- backend/.env with a working DB password ----------
if [ ! -f backend/.env ]; then
  cp backend/.env.example backend/.env
fi
# Fresh JWT secret if still the placeholder
if grep -q '^JWT_SECRET=replace_with' backend/.env; then
  node -e "const f='backend/.env',fs=require('fs');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace(/^JWT_SECRET=.*$/m,'JWT_SECRET='+require('crypto').randomBytes(48).toString('hex')))"
fi

db_ok() { (cd backend && node -e "
  require('dotenv').config({quiet:true});
  require('mysql2/promise').createConnection({host:process.env.DB_HOST,port:+process.env.DB_PORT,user:process.env.DB_USER,password:process.env.DB_PASSWORD})
    .then(c=>c.end().then(()=>process.exit(0))).catch(()=>process.exit(1))" ) 2>/dev/null; }

# Use port 3306 / root unless you edited them
node -e "const f='backend/.env',fs=require('fs');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace(/^DB_PORT=.*$/m,'DB_PORT=3306'))"

until db_ok; do
  echo
  read -r -s -p "Enter your MySQL root password: " PW; echo
  PW="$PW" node -e "const f='backend/.env',fs=require('fs');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace(/^DB_PASSWORD=.*$/m,()=>'DB_PASSWORD='+process.env.PW))"
  db_ok || echo "✗ That password didn't work. Try again (Ctrl+C to quit)."
done
echo "✓ Connected to MySQL"

# ---------- database + admin ----------
npm --prefix backend run -s db:init

HAS_ADMIN=$(cd backend && node -e "
  require('dotenv').config({quiet:true});
  require('mysql2/promise').createConnection({host:process.env.DB_HOST,port:+process.env.DB_PORT,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME})
    .then(async c=>{const [r]=await c.query('SELECT COUNT(*) n FROM users WHERE is_admin=1');console.log(r[0].n);await c.end()})")
if [ "$HAS_ADMIN" = "0" ]; then
  echo
  echo "No admin account yet — let's create one."
  read -r -p "  Admin name: " A_NAME
  read -r -p "  Admin email: " A_EMAIL
  read -r -p "  Admin phone (10 digits): " A_PHONE
  read -r -s -p "  Admin password (min 8 chars): " A_PASS; echo
  (cd backend && ADMIN_NAME="$A_NAME" ADMIN_EMAIL="$A_EMAIL" ADMIN_PHONE="$A_PHONE" ADMIN_PASSWORD="$A_PASS" npm run -s create-admin)
fi

# ---------- start both servers ----------
for p in 4000 5173; do
  if lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $p is already in use (an older EmCab still running?). Stop it with Ctrl+C in its terminal, then re-run ./run.sh"
    exit 1
  fi
done

echo
echo "Starting EmCab…  API → http://localhost:4000   App → http://localhost:5173"
LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)
[ -n "$LAN_IP" ] && echo "Phone app address (same Wi-Fi) → $LAN_IP"
echo "Press Ctrl+C to stop both."
trap 'kill 0' INT TERM EXIT
npm --prefix backend run dev &   # auto-restarts when backend code changes
npm --prefix frontend run dev &
wait
