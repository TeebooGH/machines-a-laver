# Machines a laver

Frontend React + backend proxy Flask pour consulter la dispo des machines.

## Lancer en local (1 commande)

Prerequis: Docker Desktop.

```bash
docker compose up --build
```

Ouvrir: http://localhost:8080

## Deploiement gratuit (GitHub Pages + Render)

### 1) Backend sur Render (gratuit)

- Cree un nouveau "Web Service" depuis ce repo.
- Root directory: `machines-a-laver-backend`
- Build command: `pip install -r requirements.txt`
- Start command: `python app.py`
- Environment:
  - `TNP_VERIFY_SSL=1`

Note l'URL Render (ex: `https://ton-backend.onrender.com`).

### 2) Frontend sur GitHub Pages

Dans `machines-a-laver-frontend`:

```bash
npm install
VITE_API_BASE=https://ton-backend.onrender.com/api npm run build:gh
```

Puis publier le dossier `machines-a-laver-frontend/dist` sur GitHub Pages.

Si tu preferes un workflow automatique, je peux te preparer un GitHub Action.
