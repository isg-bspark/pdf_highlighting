# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

PDF RAG (Retrieval-Augmented Generation) viewer that enables semantic search over PDF documents with visual evidence highlighting. Users upload PDFs, which are parsed and chunked by Docling, embedded and stored in ChromaDB, then queried via natural language. Search results display highlighted source regions directly on the PDF.

## Commands

### Backend (Python/FastAPI)
```bash
cd backend
source venv/bin/activate
uvicorn main:app --reload --host 0.0.0.0 --port 55555
```

### Frontend (React/Vite)
```bash
cd frontend
npm install
npm run dev -- --port 55556
npm run build    # Production build
npm run lint     # ESLint
```

### PM2 (both services)
```bash
pm2 start ecosystem.dev.config.js
pm2 logs
pm2 stop all
```

## Architecture

### Backend (`/backend`)
- **main.py**: FastAPI application with endpoints `/ingest`, `/query`, `/pdf/{doc_id}`, `/documents`, `/health`
- **models.py**: Pydantic models for API requests/responses and data structures

Key flow:
1. PDF uploaded → Docling `DocumentConverter` parses → `HybridChunker` creates structure-aware chunks
2. Chunks embedded via sentence-transformers (`all-MiniLM-L6-v2`) → stored in ChromaDB with provenance metadata
3. Query embeds question → ChromaDB similarity search → returns chunks with bounding box coordinates

### Frontend (`/frontend/src`)
- **App.tsx**: Main component handling document selection, queries, and highlight state
- **components/PdfViewer.tsx**: PDF.js-based renderer with highlight overlay layer
- **api.ts**: Backend API client functions
- **types.ts**: TypeScript interfaces mirroring backend models

### Data Flow
```
Upload PDF → Docling parse → Chunk with bbox provenance → Embed → ChromaDB
Query → Embed → ChromaDB search → Return chunks + page_spans → Render highlights on PDF
```

## Coordinate System

Bounding boxes use normalized coordinates (0.0-1.0) with **top-left origin**:
- `x`: left edge, `y`: top edge, `w`: width, `h`: height
- Backend converts from Docling's bottom-left PDF coordinates to top-left
- Frontend converts normalized coords to pixel coords based on rendered page dimensions

## Key Dependencies

**Backend**: FastAPI, Docling (PDF parsing + chunking), ChromaDB (vector DB), sentence-transformers
**Frontend**: React 19, pdfjs-dist (PDF rendering), Vite, TypeScript

## Ports

- Backend API: 55555
- Frontend dev server: 55556
- CORS configured for localhost ports 5173, 55556, 55557

## Data Storage

- `/data/pdfs/`: Uploaded PDF files (named by UUID doc_id)
- `/data/chroma/`: ChromaDB persistent storage
