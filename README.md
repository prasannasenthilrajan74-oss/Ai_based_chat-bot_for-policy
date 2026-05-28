# 🤖 Policy Assistant — Enterprise AI Chatbot

An internal AI-powered chatbot that answers employee questions using **only your company's policy PDFs**. Runs entirely on your office server — no cloud, no data leaks.

---

## ✨ Features

| Feature | Details |
|---|---|
| **Reads multiple PDFs** | Upload any number of policy documents; AI reads them all |
| **No source leakage** | AI never mentions document names, pages, or sections |
| **Yearly version control** | Hard-purge old policies when yearly updates are uploaded |
| **200–250 concurrent users** | Async FastAPI + Nginx handles high load |
| **Real-time streaming** | Responses stream token-by-token like ChatGPT |
| **Chat history** | Employees can revisit previous conversations |
| **Admin panel** | Upload PDFs, monitor ingestion, activate versions |
| **Role-based access** | Employee and Admin roles |
| **100% self-hosted** | Runs entirely on your office server |

---

## 🏗️ Architecture

```
Employee Browser
      │
      ▼
  Nginx (port 80)
  ├─ /api/*  → FastAPI Backend (4 workers)
  │            ├─ RAG Pipeline
  │            │  ├─ ChromaDB (vector store)
  │            │  └─ Ollama (local LLM)
  │            ├─ PostgreSQL (users, history)
  │            └─ Redis + Celery (background ingestion)
  └─ /*      → React Frontend (static)
```

---

## 🚀 Quick Start (First Deployment)

### Prerequisites (install on server)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) or Docker Engine + Compose
- 8GB+ RAM recommended (16GB ideal with 7B LLM)
- ~20GB disk space for models + data

### Step 1: Clone and configure

```powershell
# Clone the project
git clone <your-repo-url> chatbot
cd chatbot

# Run the automated setup
powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
```

The setup script will:
1. Create `.env` from template (prompts you to fill it in)
2. Start all Docker services
3. Pull the Ollama LLM and embedding models
4. Create the first admin account

### Step 2: Upload your policy PDFs

1. Open `http://your-server-ip` in a browser
2. Log in with admin credentials (set in `.env`)
3. Click **Admin Panel** in the sidebar
4. Fill in version name (e.g., "2025 Policy Pack") and year
5. Drag & drop your PDF files
6. Click **Upload & Ingest**
7. Wait for ingestion to complete (see progress bar)
8. Click **Activate** on the new version
9. ✅ Done! Employees can now use the chatbot.

---

## 📋 Environment Variables

Copy `.env.example` to `.env` and set these values:

| Variable | Description |
|---|---|
| `SECRET_KEY` | 64-char random hex (run `python -c "import secrets; print(secrets.token_hex(64))"`) |
| `POSTGRES_PASSWORD` | Strong database password |
| `CHROMA_AUTH_TOKEN` | ChromaDB auth token |
| `FIRST_ADMIN_EMAIL` | Admin account email |
| `FIRST_ADMIN_PASSWORD` | Admin account password |
| `LLM_MODEL` | Ollama model (default: `llama3.1:8b`) |
| `EMBED_MODEL` | Embedding model (default: `nomic-embed-text`) |
| `COMPANY_NAME` | Shown in AI system prompt |

---

## 🔄 Yearly Policy Updates

When new policy PDFs are ready:

1. Go to **Admin Panel** → **Policy Versions**
2. Upload new PDFs as a new version (e.g., "2026 Policy Pack")
3. Wait for ingestion to complete
4. Click **Activate** on the new version (old version becomes "Archived")
5. Click **Purge** on the old archived version

> ⚠️ **Purging is permanent.** Once purged, the AI will never access old policy data again.

---

## 👥 User Management

Admins can create employee accounts in the Admin Panel → **Users** tab.

- `employee` role: Chat only
- `admin` role: Chat + Admin panel access

---

## 🛠️ Docker Management

```powershell
# Start all services
docker compose up -d

# Stop all services
docker compose down

# View logs
docker compose logs -f backend
docker compose logs -f worker
docker compose logs -f ollama

# Restart a service
docker compose restart backend

# Update after code changes
docker compose build backend frontend
docker compose up -d
```

---

## ⚡ Performance Tuning

For 200–250 concurrent users, ensure:
- **RAM**: 16GB+ (LLM uses ~5GB, system needs the rest)
- **CPU**: 8+ cores (Ollama runs on CPU if no GPU)
- **Storage**: SSD preferred (vector search I/O)

**With NVIDIA GPU** (recommended for best performance):
1. Install [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/install-guide.html)
2. Uncomment the GPU section in `docker-compose.yml` under the `ollama` service
3. Use a larger model: set `LLM_MODEL=llama3.1:70b` in `.env`

**Changing the LLM model:**
```powershell
# In .env:
LLM_MODEL=mistral:7b          # Faster, less accurate
LLM_MODEL=llama3.1:8b         # Good balance (default)
LLM_MODEL=gemma2:9b           # Strong at instruction following
LLM_MODEL=llama3.1:70b        # Best quality (needs GPU + 40GB RAM)

# Restart backend after changing:
docker compose restart backend worker
```

---

## 📁 Project Structure

```
chatbot/
├── backend/                  # Python FastAPI
│   ├── api/                  # HTTP routes
│   │   ├── auth.py           # Login, users
│   │   ├── chat.py           # SSE streaming chat
│   │   └── admin.py          # PDF management
│   ├── rag/                  # AI pipeline
│   │   ├── ingestor.py       # PDF → chunks → embeddings
│   │   ├── retriever.py      # Vector search
│   │   ├── llm_client.py     # Ollama streaming client
│   │   └── pipeline.py       # End-to-end RAG
│   ├── models/               # Database models
│   ├── worker/               # Celery background tasks
│   ├── main.py               # FastAPI app
│   └── requirements.txt
├── frontend/                 # React + TypeScript
│   └── src/
│       ├── pages/            # ChatPage, AdminPage, LoginPage
│       ├── components/       # ChatBubble, Sidebar
│       ├── hooks/            # useChat, useAuth
│       └── api/              # API client
├── nginx/                    # Reverse proxy config
├── scripts/                  # Setup & update scripts
├── docker-compose.yml
└── .env.example
```

---

## 🔒 Security Notes

- All data stays on-premises — zero cloud calls
- Passwords hashed with bcrypt
- JWT tokens expire after 8 hours (configurable)
- PDF filenames are never exposed to the LLM
- Rate limiting: 20 req/s per IP (API), 5 req/s (chat)
- Add HTTPS via a reverse proxy or Let's Encrypt for production

---

*Built for internal office use. Keep this system behind your office network/VPN.*
