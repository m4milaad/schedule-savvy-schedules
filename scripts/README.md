# 📜 Production Scripts

This directory contains the essential scripts for the Acadex RAG system data pipeline.

---

## 🚀 Quick Start

NeMoX answers from `src/lib/chatbot/help.json` (`RAG_STORE=help`) and needs none of this.
To search your own documents instead, set `RAG_STORE=supabase` and run these in order. This needs a server with more than 512 MB of memory:

```bash
# 1. Put your .txt and .pdf files in data/

# 2. Process and chunk data
python scripts/ingest.py

# 3. Upload to Supabase
python scripts/sync_supabase.py
```

---

## 📋 Scripts Overview

### 1. Your documents
Put your own `.txt` and `.pdf` files in `data/`. No documents come with Acadex.

---

### 2. ingest.py
**Purpose:** Processes your documents into chunks and embeddings

**What it does:**
- Reads all `.txt` and `.pdf` files from `data/`
- Chunks text into 400-token pieces with 80-token overlap
- Creates unique IDs and content hashes
- Generates embeddings using `sentence-transformers/all-MiniLM-L6-v2`
- Saves processed data to `metadata.json` and FAISS index

**Usage:**
```bash
python scripts/ingest.py
```

**Input:**
- `data/*.txt` - Your text files
- `data/*.pdf` - Your PDFs

**Output:**
- `data/metadata.json` - Processed chunks with metadata
- `data/faiss_index.bin` - FAISS vector index

**Configuration:**
- `CHUNK_SIZE = 400` - Tokens per chunk
- `OVERLAP = 80` - Token overlap between chunks

---

### 3. sync_supabase.py
**Purpose:** Uploads processed data to Supabase

**What it does:**
- Reads `metadata.json`
- Re-embeds chunks for Supabase
- Uploads to `rag_documents` table
- Deduplicates by `content_hash`
- Batch uploads (100 rows at a time)

**Usage:**
```bash
python scripts/sync_supabase.py
```

**Input:**
- `data/metadata.json` - From ingest.py

**Output:**
- Supabase `rag_documents` table populated

**Requirements:**
- `SUPABASE_URL` in `backend/.env`
- `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env`

**Configuration:**
- `BATCH_SIZE = 100` - Rows per batch upload

---

### 4. keep_alive.py
**Purpose:** Server health check utility

**What it does:**
- Pings server to prevent sleep/timeout
- Used for deployment health monitoring

**Usage:**
```bash
python scripts/keep_alive.py
```

---

## 🔄 Complete Workflow

### Initial Setup
```bash
# 1. Install dependencies
pip install -r backend/requirements-documents.txt

# 2. Configure environment
cp backend/.env.example backend/.env
# Edit backend/.env with your Supabase credentials
```

### Data Pipeline
```bash
# Step 1: Put your .txt and .pdf files in data/

# Step 2: Process (2-3 minutes)
python scripts/ingest.py

# Step 3: Upload (1-2 minutes)
python scripts/sync_supabase.py
```

---

## 📊 Data Flow

```
Your files: data/*.txt, data/*.pdf
    ↓
ingest.py → data/metadata.json, data/faiss_index.bin
    ↓
sync_supabase.py → Supabase rag_documents table
    ↓
Backend API → User queries
```

---

## 🛠️ Troubleshooting

### Ingest Issues

**Problem:** No files found
```bash
# Solution: Check data/ directory has .txt or .pdf files
ls data/*.txt data/*.pdf
```

**Problem:** Memory error
```bash
# Solution: Process in smaller batches
# Or increase system memory
```

### Sync Issues

**Problem:** Supabase credentials missing
```bash
# Solution: Check backend/.env has:
# SUPABASE_URL=https://...
# SUPABASE_SERVICE_ROLE_KEY=...
```

**Problem:** Duplicate key errors
```bash
# Solution: Script handles deduplication automatically
# If persists, clear rag_documents table and re-sync
```

---

## 📝 Maintenance

### Weekly
- Check data/ folder size

### Monthly
- Re-run full pipeline to get latest data

### As Needed
- Adjust CHUNK_SIZE if retrieval quality changes
- Update Supabase schema if needed

---

## 🔐 Security Notes

- Never commit `.env` files
- Keep Supabase service role key secure
- Use environment variables for credentials
- Review your documents before uploading

---

## 📚 Dependencies

### Python Packages
```
beautifulsoup4 - HTML parsing
pypdf - PDF text extraction
sentence-transformers - Embeddings
faiss-cpu - Vector indexing
python-dotenv - Environment variables
```

### Install All
```bash
pip install httpx playwright beautifulsoup4 pypdf sentence-transformers faiss-cpu python-dotenv
```

---

## 💡 Tips

2. **Monitor logs** - Check for errors while the scripts run
3. **Verify data** - Check data/ folder before processing
4. **Test queries** - Verify quality after uploading
5. **Keep backups** - Save metadata.json before re-processing

---

## 📞 Support

For issues or questions:
1. Check logs in console output
2. Verify environment variables
3. Review this README
4. Check main project README.md

---

**Last Updated:** April 8, 2026  
**Scripts Version:** Production v1.0  
**Status:** ✅ Production Ready
