# PDF RAG Viewer with Evidence Highlights

A full-stack application for PDF document ingestion, semantic search (RAG), and evidence highlighting. Uses Docling for PDF parsing, ChromaDB for vector storage, and a React frontend with PDF.js for rendering with highlight overlays.

## Architecture

```
/backend          FastAPI backend with Docling + ChromaDB
/frontend         React + Vite + TypeScript PDF viewer
/data
  /pdfs           Uploaded PDF files
  /chroma         ChromaDB persistent storage
```

## Features

- **PDF Ingestion**: Upload PDFs, parse with Docling, chunk with structure-aware chunker
- **Semantic Search**: Query documents using natural language, retrieve relevant chunks
- **Evidence Highlights**: Visualize source chunks with colored overlays on PDF pages
- **Provenance Preservation**: Bounding boxes preserved from Docling chunking
- **Normalized Coordinates**: All rectangles in 0..1 coordinates (top-left origin)

## Backend Setup

### Requirements
- Python 3.11+
- Docling, FastAPI, ChromaDB, sentence-transformers

### Installation

```bash
cd backend
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
```

### Running

```bash
cd backend
uvicorn main:app --reload --host 0.0.0.0 --port 55555
```

Backend runs at http://localhost:55555

## Frontend Setup

### Requirements
- Node.js 18+
- npm or yarn

### Installation

```bash
cd frontend
npm install
```

### Running

```bash
cd frontend
npm run dev -- --port 55556
```

Frontend runs at http://localhost:55556

## Running with PM2

For development with PM2, use the ecosystem config:

```bash
pm2 start ecosystem.dev.config.js
pm2 logs
pm2 stop all
```

This starts both backend (port 55555) and frontend (port 55556).

## API Endpoints

### POST /ingest
Upload and ingest a PDF file.

**Request**: multipart/form-data with `file` field (PDF)

**Response**:
```json
{
  "doc_id": "550e8400-e29b-41d4-a716-446655440000",
  "filename": "sample.pdf",
  "chunk_count": 42,
  "page_count": 10
}
```

### POST /query
Query a document with a question.

**Request**:
```json
{
  "doc_id": "550e8400-e29b-41d4-a716-446655440000",
  "question": "What is the main topic?",
  "top_k": 5
}
```

**Response**:
```json
{
  "doc_id": "550e8400-e29b-41d4-a716-446655440000",
  "question": "What is the main topic?",
  "answer_stub": "The document discusses...",
  "sources": [
    {
      "chunk_id": "550e8400-e29b-41d4-a716-446655440000_chunk_5",
      "text": "This section covers the main topic...",
      "score": 0.85,
      "page_spans": [
        {
          "page_number": 1,
          "rects": [
            {"x": 0.1, "y": 0.2, "w": 0.8, "h": 0.05}
          ],
          "confidence": null
        }
      ]
    }
  ]
}
```

### GET /pdf/{doc_id}
Retrieve PDF file bytes.

### GET /documents
List all ingested documents.

### GET /health
Health check endpoint.

## Coordinate System

All bounding boxes use normalized coordinates:
- Origin: **top-left** of page
- Range: `0.0` to `1.0` for both x and y
- Format: `{x, y, w, h}` where:
  - `x`: left edge (0 = left side of page)
  - `y`: top edge (0 = top of page)
  - `w`: width as fraction of page width
  - `h`: height as fraction of page height

The frontend converts these to pixel coordinates based on the rendered page viewport.

## Testing

1. Start the backend:
```bash
cd backend && uvicorn main:app --reload --port 55555
```

2. Start the frontend:
```bash
cd frontend && npm run dev -- --port 55556
```

3. Open http://localhost:55556

4. Upload any PDF using the "Choose PDF" button

5. Enter a question and click "Search"

6. View highlighted sources on the PDF viewer

## Technical Details

### Docling Integration
- Uses `DocumentConverter` for PDF parsing
- Uses `HybridChunker` for structure-aware chunking
- Preserves provenance (page numbers, bounding boxes) from Docling metadata

### Embeddings
- Uses `sentence-transformers/all-MiniLM-L6-v2` for local embeddings
- ChromaDB handles vector storage and similarity search

### Frontend PDF Rendering
- Uses `pdfjs-dist` for PDF rendering
- Highlight overlays are absolutely-positioned divs
- Pointer-events disabled on overlay layer

## Example Request/Response

### Ingest Request
```bash
curl -X POST http://localhost:55555/ingest \
  -F "file=@sample.pdf"
```

### Query Request
```bash
curl -X POST http://localhost:55555/query \
  -H "Content-Type: application/json" \
  -d '{
    "doc_id": "YOUR_DOC_ID",
    "question": "What are the key findings?",
    "top_k": 5
  }'
```

## Troubleshooting

### Backend Issues
- Ensure Python 3.11+ is installed
- If Docling fails, ensure all dependencies are installed: `pip install docling[all]`
- Check that the `/data` directory is writable

### Frontend Issues
- Ensure Node.js 18+ is installed
- If PDF.js worker fails, check the worker path in `PdfViewer.tsx`
- CORS errors: Ensure backend is running on port 55555

### Performance
- First PDF ingestion may be slow (downloads sentence-transformers model)
- Large PDFs may take time to process
